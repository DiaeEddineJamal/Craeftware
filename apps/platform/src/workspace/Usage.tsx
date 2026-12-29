/*
 * Under the Atelier's message box (DECISIONS.md D116), as in Claude's desktop app: how much of the
 * model's context the conversation uses, Compact to summarize it, and each provider's usage limits
 * as the CLIs last reported them (Claude Code in its stream, Codex in its session files). Nothing is
 * invented: a limit the CLI never reported says so.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@craeftware/ui/button';
import { Spinner } from '@craeftware/ui/loader';
import { cn } from '@craeftware/ui/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@craeftware/ui/popover';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { CliName, ModelChoice } from './Choices';
import { ProviderIcon } from './ProviderIcons';

type Limits = { at: number; windows: { name: string; used: number; resetsAt: number | null }[] };
type Usage = { input: number; output: number; cost?: number; model?: string; window?: number; context?: number };

export const useLimits = () =>
  useQuery({
    queryKey: ['ai-limits'],
    queryFn: () => api<Partial<Record<CliName, Limits>>>('/api/ai/limits'),
    refetchInterval: 60_000,
  });

/** Past its reset, a figure is of the window before (D187): what is used of this one was not said yet. */
export const restarted = (w: { resetsAt: number | null }, now: number) => w.resetsAt !== null && w.resetsAt <= now;
/** Older than this, a figure says when it was read. */
const OLD = 60 * 60_000;

function Bar({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-300',
          v > 0.85 ? 'bg-destructive' : 'bg-primary',
          className,
        )}
        style={{ width: `${v * 100}%` }}
      />
    </div>
  );
}

/** One provider's limits, as rows. */
export function LimitRows({ cli }: { cli: CliName }) {
  const { t, locale } = useI18n();
  const limits = useLimits();
  const l = limits.data?.[cli];
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  // read again every minute
  const now = limits.dataUpdatedAt;
  if (!l?.windows.length) return <p className="text-xs text-muted-foreground">{t('ai_limits_unknown')}</p>;
  const when = (ms: number | null) =>
    ms
      ? new Intl.DateTimeFormat(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms))
      : '';
  return (
    // each limit on its own lines (D119): the label and the share, the bar, then when it resets, so
    // nothing wraps in the picker's narrow column ("Wee / k", "Session (5 h)" on two lines)
    <div className="grid gap-3.5">
      {l.windows.map((w) => (
        <div key={w.name} data-limit={w.name} className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="shrink-0 whitespace-nowrap">
              {t(
                w.name === 'five_hour'
                  ? 'ai_limit_session'
                  : w.name === 'seven_day'
                    ? 'ai_limit_week'
                    : 'ai_limit_other',
              )}
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-muted-foreground">
              {restarted(w, now) ? '—' : percent.format(w.used)}
            </span>
          </div>
          <Bar value={restarted(w, now) ? 0 : w.used} />
          {w.resetsAt ? (
            <span
              className={cn(
                'text-[11px] text-foreground-subtle',
                restarted(w, now) ? 'text-pretty' : 'truncate whitespace-nowrap',
              )}
            >
              {t(restarted(w, now) ? 'ai_limit_restarted' : 'ai_limit_resets', { when: when(w.resetsAt) })}
            </span>
          ) : null}
        </div>
      ))}
      {now - l.at > OLD && !l.windows.every((w) => restarted(w, now)) ? (
        <span className="text-[11px] text-foreground-subtle">{t('ai_limit_as_of', { when: when(l.at) })}</span>
      ) : null}
    </div>
  );
}

/** The meter under the message box: context used by the selected model, Compact, limits. */
export function ContextMeter({
  projectId,
  cid,
  cli,
  last,
  models,
  compacted,
  compacting = false,
}: {
  projectId: string;
  cid?: string;
  cli: CliName;
  /** The latest turn's usage for this CLI. */
  last?: Usage;
  models: ModelChoice[];
  compacted?: string;
  /** It is being compacted, asked here or before this page was opened. */
  compacting?: boolean;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const window =
    last?.window ?? models.find((m) => m.contextWindow)?.contextWindow ?? (cli === 'claude' ? 200_000 : undefined);
  // the latest call's context, not the turn's total (D116); Codex's total adds every call up, so without
  // what its session file says of the last one, nothing is shown rather than a wrong figure (D141)
  const inContext = last?.context ?? (cli === 'claude' ? last?.input : undefined);
  const known = inContext !== undefined && !!window;
  const used = known ? inContext / window : 0;
  const share = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(used);
  const words = known ? t('ai_context_used', { share }) : `${t('ai_context')}: ${t('ai_context_none')}`;
  const n = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const compact = useMutation({
    mutationFn: () => api(`/api/projects/${projectId}/conversations/${cid}/compact`, { body: { cli } }),
    onSuccess: () => {
      toast.success(t('ai_compacted'));
      void qc.invalidateQueries({ queryKey: ['conversation', projectId, cid] });
    },
    onError: (e) => {
      // the person stopped it: no fault
      if (e instanceof PlatformError && e.code === 'ai_stopped') toast(t('ai_compact_stopped'));
      else toast.error(t(errorKey(e)));
    },
  });
  const stop = useMutation({
    mutationFn: () => api(`/api/projects/${projectId}/conversations/${cid}/stop`, { body: {} }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['conversation', projectId, cid] }),
  });
  const atWork = compact.isPending || compacting;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={words}
          className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-foreground-subtle transition-colors hover:bg-accent hover:text-foreground"
        >
          <ProviderIcon cli={cli} className="size-3.5" />
          {/* where there is no room, still told */}
          <span className="@max-xl:sr-only">{t('ai_context')}</span>
          <span className="w-10">
            <Bar value={used} />
          </span>
          <span className="font-mono">{known ? share : '—'}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="center" className="w-80 p-0">
        <div className="grid gap-2 p-3">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-medium">{t('ai_context')}</span>
            <span className="font-mono text-xs text-muted-foreground">
              {known ? `${n.format(inContext)} / ${n.format(window)}` : t('ai_context_none')}
            </span>
          </div>
          <Bar value={used} />
          <p className="text-xs text-muted-foreground">{t('ai_context_lead')}</p>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-foreground-subtle">
              {compacted
                ? t('ai_compacted_at', {
                    when: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
                      new Date(compacted),
                    ),
                  })
                : ''}
            </span>
            {atWork ? (
              <Button size="sm" variant="outline" disabled={stop.isPending} onClick={() => stop.mutate()}>
                <Spinner size={14} className="text-current" />
                {t('ai_compact_stop')}
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={!cid} onClick={() => compact.mutate()}>
                {t('ai_compact')}
              </Button>
            )}
          </div>
        </div>
        <div className="grid gap-2 border-t p-3">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <ProviderIcon cli={cli} className="size-3.5" />
            {t('ai_limits')}
          </span>
          <LimitRows cli={cli} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

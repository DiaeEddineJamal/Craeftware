/*
 * The AI's changes read by another AI (DECISIONS.md D189): asked for with a button in the review, never by itself.
 * What it finds shows in a list and at its lines of the diff; each can be handed to the AI that made the changes,
 * or put aside. Changes made since make it old, and it says so.
 */
import {
  CheckCircle,
  ListMagnifyingGlass,
  Stop,
  Warning,
  WarningCircle,
  Wrench,
  X,
  ArrowUUpLeft,
} from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@craeftware/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@craeftware/ui/dropdown-menu';
import { cn } from '@craeftware/ui/lib/utils';
import { Spinner } from '@craeftware/ui/loader';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { useJob } from '@/jobs';
import type { CliName } from './Choices';
import { ProviderIcon } from './ProviderIcons';
import { CLI_LABEL, readActivity } from './Thread';

export type Finding = {
  id: string;
  file: string;
  line: number | null;
  severity: 'high' | 'medium' | 'low';
  title: string;
  why: string;
  state?: 'dismissed' | 'sent';
};
export type Audit = {
  cli: CliName;
  at: string;
  findings: Finding[];
  /** The changes are not those it read any more. */
  old: boolean;
  long?: string[];
};

export const whereOf = (f: Pick<Finding, 'file' | 'line'>) => (f.line ? `${f.file}:${f.line}` : f.file);
const openOnes = (a: Audit) => (a.old ? [] : a.findings.filter((f) => !f.state));

/** The findings as a request to the AI that made the changes: what the bubble shows, and what only the AI reads. */
export function fixRequest(findings: Finding[], by: CliName, intro: string): { text: string; note: string } {
  return {
    text: [intro, ...findings.map((f) => `${whereOf(f)}\n${f.title}`)].join('\n\n'),
    note: `${CLI_LABEL[by]} reviewed the changes and found what follows. It can be wrong: look at each in the code, fix what is right, and say which you leave as it is and why.\n\n${findings
      .map((f) => `${whereOf(f)} (${f.severity})\n${f.title}\n${f.why}`)
      .join('\n\n')}`,
  };
}

/** The review at work, and its orders. It goes on while the person looks elsewhere in the conversation. */
export function useAudit({
  projectId,
  cid,
  elsewhere,
  choiceOf,
  onFix,
}: {
  projectId: string;
  cid?: string;
  /** At work, seen on the server: started in another tab, or before a reload. */
  elsewhere: boolean;
  choiceOf(cli: CliName): { model?: string; effort?: string };
  /** Hands them to the AI that made the changes; it throws when it could not. */
  onFix(text: string, note: string): Promise<void>;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const url = `/api/projects/${projectId}/conversations/${cid}/audit`;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['conversation', projectId, cid] });
  const failed = (e: unknown) => {
    // stopped by the person, or given way to a new request
    if (e instanceof PlatformError && e.code === 'ai_stopped') return;
    toast.error(t(errorKey(e)));
  };
  const job = useJob((e) => {
    refresh();
    if (e.type === 'failed') failed(new PlatformError(0, e.error));
  });
  const mark = (findings: Finding[], state: Finding['state'] | null) =>
    api(url, { method: 'PATCH', body: { ids: findings.map((f) => f.id), state } }).then(refresh);
  return {
    running: job.running || elsewhere,
    lines: job.lines,
    start: (cli: CliName) =>
      void api<{ job: string }>(url, { body: { cli, ...choiceOf(cli) } })
        .then((r) => job.follow(r.job))
        .catch(failed),
    stop: () => void api(url, { method: 'DELETE' }).then(refresh, failed),
    dismiss: (f: Finding) => void mark([f], 'dismissed').catch(failed),
    reopen: (f: Finding) => void mark([f], null).catch(failed),
    fix: async (findings: Finding[], by: CliName) => {
      const { text, note } = fixRequest(findings, by, t('audit_fix_ask', { n: findings.length }));
      try {
        await onFix(text, note);
        await mark(findings, 'sent');
      } catch {
        // said by the sender; they stay open
      }
    },
  };
}
export type AuditOrders = ReturnType<typeof useAudit>;

/** Asks for the review: by the other AI first; by the one that made the changes when it is alone. */
export function AuditButton({
  orders,
  clis,
  author,
  disabled,
}: {
  orders: AuditOrders;
  clis: CliName[];
  author?: CliName;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const [first, ...rest] = [...clis].sort((a, b) => Number(a === author) - Number(b === author));
  if (!first) return null;
  if (orders.running)
    return (
      <Button variant="outline" onClick={orders.stop}>
        <Stop />
        {t('audit_stop')}
      </Button>
    );
  const button = (
    <Button variant="outline" disabled={disabled} onClick={rest.length ? undefined : () => orders.start(first)}>
      <ListMagnifyingGlass />
      {t('audit_start')}
    </Button>
  );
  if (!rest.length) return button;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={disabled}>{button}</DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {[first, ...rest].map((c) => (
          <DropdownMenuItem key={c} onSelect={() => orders.start(c)}>
            <ProviderIcon cli={c} className="size-4" aria-hidden />
            {t(c === author ? 'audit_by_same' : 'audit_by', { name: CLI_LABEL[c] })}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const LOOK = {
  high: { icon: WarningCircle, tone: 'text-destructive' },
  medium: { icon: Warning, tone: 'text-warning' },
  low: { icon: Warning, tone: 'text-muted-foreground' },
} as const;
export function SeverityMark({ severity }: { severity: Finding['severity'] }) {
  const { t } = useI18n();
  const { icon: Icon, tone } = LOOK[severity];
  return (
    <Icon role="img" aria-label={t(`audit_${severity}`)} weight="fill" className={cn('mt-0.5 size-4 shrink-0', tone)} />
  );
}

/** An AI's words, with the code it puts between backquotes shown as code. */
function Words({ text }: { text: string }) {
  return text.split(/`([^`\n]+)`/).map((part, i) =>
    i % 2 ? (
      <code key={i} dir="ltr" className="font-mono text-[0.92em] text-foreground">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

/** Over the review: the AI at work on it, or what it found. */
export function AuditCard({
  audit,
  orders,
  onShow,
}: {
  audit?: Audit | null;
  orders: AuditOrders;
  /** Brings a finding's file into view. */
  onShow(f: Finding): void;
}) {
  const { t, locale } = useI18n();
  if (orders.running) {
    const now = readActivity(orders.lines);
    return (
      <div role="status" className="flex items-center gap-2.5 border-b px-6 py-3 text-sm text-muted-foreground">
        <Spinner size={14} />
        <span className="shrink-0">{t('audit_running')}</span>
        {now.detail ? (
          <span dir="ltr" className="min-w-0 truncate font-mono text-xs text-foreground-subtle">
            {now.detail}
          </span>
        ) : null}
      </div>
    );
  }
  if (!audit) return null;
  const open = openOnes(audit);
  const name = CLI_LABEL[audit.cli];
  const when = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(audit.at));
  return (
    <section aria-label={t('audit_title')} className="grid gap-2 border-b px-6 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {audit.findings.length ? (
          <ProviderIcon cli={audit.cli} className="size-4 shrink-0" aria-hidden />
        ) : (
          <CheckCircle
            aria-hidden
            weight="fill"
            className={cn('size-4 shrink-0', audit.old ? 'text-muted-foreground' : 'text-success')}
          />
        )}
        <p className="min-w-0 flex-[1_1_14rem] text-sm">
          {audit.findings.length
            ? t('audit_found', { name, n: audit.findings.length })
            : t('audit_found_none', { name })}
          <span className="block text-xs text-pretty text-muted-foreground">
            {audit.old ? t('audit_old', { when }) : t('audit_at', { when })}
            {audit.long?.length ? ` · ${t('audit_long', { files: audit.long.join(', ') })}` : ''}
          </span>
        </p>
        {open.length > 1 ? (
          <Button size="sm" variant="outline" onClick={() => void orders.fix(open, audit.cli)}>
            <Wrench />
            {t('audit_fix_all', { n: open.length })}
          </Button>
        ) : null}
      </div>
      {audit.findings.length && !audit.old ? (
        <ul className="-mx-2 max-h-48 overflow-y-auto">
          {audit.findings.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => onShow(f)}
                className={cn(
                  'flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                  f.state && 'text-muted-foreground',
                )}
              >
                <SeverityMark severity={f.severity} />
                <span dir="auto" className={cn('min-w-0 flex-1', f.state === 'dismissed' && 'line-through')}>
                  <Words text={f.title} />
                </span>
                <span dir="ltr" className="max-w-[45%] shrink-0 truncate font-mono text-xs text-muted-foreground">
                  {whereOf(f)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** A finding at its line. */
export function FindingCard({
  finding: f,
  by,
  orders,
  place = false,
}: {
  finding: Finding;
  by: CliName;
  orders: AuditOrders;
  /** Its line is not in what is shown: it says where it is. */
  place?: boolean;
}) {
  const { t } = useI18n();
  if (f.state)
    return (
      <div className="flex items-center gap-2 rounded-lg border bg-popover py-1 ps-3 pe-1 text-xs text-muted-foreground">
        <p dir="auto" className="min-w-0 flex-1 truncate">
          {t(f.state === 'sent' ? 'audit_sent' : 'audit_dismissed')} · {f.title}
        </p>
        {f.state === 'dismissed' ? (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t('audit_reopen')}
            title={t('audit_reopen')}
            onClick={() => orders.reopen(f)}
          >
            <ArrowUUpLeft className="rtl:-scale-x-100" />
          </Button>
        ) : null}
      </div>
    );
  return (
    <div
      role="group"
      aria-label={f.title}
      id={`finding-${f.id}`}
      className="flex items-start gap-2 rounded-lg border bg-popover p-2 ps-3"
    >
      <SeverityMark severity={f.severity} />
      <div className="grid min-w-0 flex-1 gap-1">
        <p dir="auto" className="font-medium break-words">
          <Words text={f.title} />
        </p>
        <p dir="auto" className="text-xs break-words whitespace-pre-wrap text-muted-foreground">
          <Words text={f.why} />
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Button type="button" size="xs" variant="outline" onClick={() => void orders.fix([f], by)}>
            <Wrench />
            {t('audit_fix')}
          </Button>
          <Button type="button" size="xs" variant="ghost" onClick={() => orders.dismiss(f)}>
            <X />
            {t('audit_dismiss')}
          </Button>
          <span className="ms-auto flex items-center gap-1.5 text-xs text-foreground-subtle">
            <ProviderIcon cli={by} className="size-3.5" aria-hidden />
            {CLI_LABEL[by]}
            {place ? (
              <bdi dir="ltr" className="font-mono">
                {whereOf(f)}
              </bdi>
            ) : null}
          </span>
        </div>
      </div>
    </div>
  );
}

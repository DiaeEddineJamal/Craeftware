/*
 * A usage limit reached (DECISIONS.md D154): which AI's, which limit and when it resets, over the request it
 * stopped. The person goes on with the other AI, or asks for the request to go on by itself at the reset,
 * which shows here and can be called off. Nothing goes on without a click.
 */
import { Hourglass, WarningCircle } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@craeftware/ui/button';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { CliName } from './Choices';

export type Limited = { turn: string; cli: CliName; name: string; resetsAt: number | null; at: number | null };

/** Why a request failed (D205); `said`: its CLI's own words. */
export type Why = { code: string; said?: string };
/** In plain words; for a cause we have no word for, the CLI's own beside them. */
export function useWhy() {
  const { t } = useI18n();
  return (why: Why) => ({
    text: t(errorKey(new PlatformError(0, why.code))),
    said: why.code === 'ai_failed' ? why.said : undefined,
  });
}

/** A request that failed (D205): why, and Try again, with the same AI or the other. Nothing starts without a click. */
export function FailedCard({
  projectId,
  cid,
  cli,
  why,
  clis,
  choice,
  signIn,
  onStarted,
  onChanged,
  busy: elsewhere = false,
}: {
  projectId: string;
  cid: string;
  cli: CliName;
  why: Why;
  clis: { name: CliName; label: string }[];
  /** The model picked now, for one that was not available. */
  choice?: object;
  /** For an AI no longer signed in: the way back in. */
  signIn?: ReactNode;
  onStarted(job: string, cli: CliName): void;
  onChanged(): void;
  busy?: boolean;
}) {
  const { t } = useI18n();
  const [acting, setActing] = useState(false);
  const busy = acting || elsewhere;
  const { text, said } = useWhy()(why);
  const other = clis.find((x) => x.name !== cli);
  const go = async (by: CliName) => {
    setActing(true);
    try {
      onStarted(
        (
          await api<{ job: string }>(`/api/projects/${projectId}/conversations/${cid}/continue`, {
            body: { cli: by, ...(choice && by === cli ? { choice } : {}) },
          })
        ).job,
        by,
      );
    } catch (e) {
      toast.error(t(errorKey(e)));
      onChanged();
    } finally {
      setActing(false);
    }
  };
  return (
    <div role="status" data-failed className="grid gap-3 rounded-xl border bg-card px-4 py-3">
      <div className="flex items-start gap-2.5">
        <WarningCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
        <p className="min-w-0 flex-1 text-pretty text-sm">
          {text}
          {said ? (
            <span dir="auto" className="block text-xs [overflow-wrap:anywhere] text-muted-foreground">
              {said}
            </span>
          ) : null}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {signIn}
        {other ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void go(other.name)}>
            {t('ai_limit_continue_now', { cli: other.label })}
          </Button>
        ) : null}
        <Button size="sm" variant={signIn ? 'outline' : 'default'} disabled={busy} onClick={() => void go(cli)}>
          {t(why.code === 'ai_cut' ? 'ai_continue' : 'retry')}
        </Button>
      </div>
    </div>
  );
}

/** A time today as hours, another day's with its name. */
export const clock = (ms: number, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    ...(new Date(ms).toDateString() === new Date().toDateString() ? {} : { weekday: 'long' }),
    hour: '2-digit',
    minute: '2-digit',
  }).format(ms);

export function LimitCard({
  projectId,
  cid,
  limited,
  clis,
  onStarted,
  onChanged,
  busy: elsewhere = false,
}: {
  projectId: string;
  cid: string;
  limited: Limited;
  clis: { name: CliName; label: string }[];
  /** The request went on: its job. */
  onStarted(job: string, cli: CliName): void;
  onChanged(): void;
  /** Another request is about to leave. */
  busy?: boolean;
}) {
  const { t, locale } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const [acting, setBusy] = useState(false);
  const busy = acting || elsewhere;
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, []);
  const url = `/api/projects/${projectId}/conversations/${cid}/continue`;
  const label = (cli: CliName) =>
    clis.find((x) => x.name === cli)?.label ?? (cli === 'claude' ? 'Claude Code' : 'Codex');
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.error(t(errorKey(e)));
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  const go = (cli: CliName) =>
    run(async () => onStarted((await api<{ job: string }>(url, { body: { cli } })).job, cli));
  const wait = () => run(async () => (await api(url, { body: { wait: true } }), onChanged()));
  const cancel = () => run(async () => (await api(url, { method: 'DELETE' }), onChanged()));

  const { cli, name, resetsAt } = limited;
  const other = clis.find((x) => x.name !== cli);
  const ahead = resetsAt !== null && resetsAt > now;
  // a wait whose time has just come starts within moments; one that was missed asks again
  const waiting = limited.at !== null && limited.at > now - 20_000;
  const hit = t(
    name === 'five_hour' ? 'ai_limit_hit_session' : name.startsWith('seven_day') ? 'ai_limit_hit_week' : 'ai_limit_hit',
    { cli: label(cli) },
  );
  return (
    <div role="status" data-limited className="grid gap-3 rounded-xl border bg-card px-4 py-3">
      <div className="flex items-start gap-2.5">
        <Hourglass aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-pretty text-sm">
          {hit}
          <span className="block text-xs text-muted-foreground">
            {waiting
              ? t('ai_limit_waiting', { when: clock(limited.at!, locale) })
              : ahead
                ? t('ai_limit_kept_until', { when: clock(resetsAt, locale) })
                : resetsAt
                  ? t('ai_limit_kept_reset')
                  : t('ai_limit_kept')}
          </span>
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {waiting ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={cancel}>
            {t('ai_limit_cancel')}
          </Button>
        ) : ahead ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={wait}>
            {t('ai_limit_continue_at', { when: clock(resetsAt, locale) })}
          </Button>
        ) : (
          <Button
            size="sm"
            variant={other && !resetsAt ? 'outline' : 'default'}
            disabled={busy}
            onClick={() => go(cli)}
          >
            {t('ai_limit_continue_now', { cli: label(cli) })}
          </Button>
        )}
        {other ? (
          <Button
            size="sm"
            variant={waiting || (!ahead && resetsAt) ? 'outline' : 'default'}
            disabled={busy}
            onClick={() => go(other.name)}
          >
            {t('ai_limit_continue_now', { cli: other.label })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

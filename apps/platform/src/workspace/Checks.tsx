/*
 * The project's checks in the review (DECISIONS.md D135): its check command (Settings → Forge) run in the
 * conversation's working copy before Apply, as a job that can be stopped. It shows whether they passed and
 * their last lines; when they failed for want of the copy's dependencies and the project has no setup
 * command, it says so.
 */
import { CheckCircle, ListChecks, Play, Stop, WarningCircle } from '@phosphor-icons/react';
import { useState } from 'react';
import { Button } from '@craeftware/ui/button';
import { Spinner } from '@craeftware/ui/loader';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { useJob } from '@/jobs';

export type CheckResult = {
  command: string;
  passed: boolean;
  /** null: stopped, or out of time. */
  exit: number | null;
  timedOut: boolean;
  stopped: boolean;
  /** The output's last lines. */
  lines: string[];
  /** Whether the project has a setup command. */
  setup: boolean;
  /** The failure looks like a copy without its dependencies. */
  missing: boolean;
};

const SHOWN = 12;

export function ChecksBar({ projectId, cid, command }: { projectId: string; cid: string; command: string }) {
  const { t } = useI18n();
  const [result, setResult] = useState<CheckResult | null>(null);
  const job = useJob((e) => {
    if (e.type === 'done') setResult(e.result as CheckResult);
    else toast.error(t(errorKey(new PlatformError(0, e.error))));
  });
  const run = () =>
    void api<{ job: string }>(`/api/projects/${projectId}/conversations/${cid}/checks`, { body: {} })
      .then((r) => {
        setResult(null);
        job.follow(r.job);
      })
      .catch((e) => toast.error(t(errorKey(e))));
  const stop = () =>
    void api(`/api/projects/${projectId}/conversations/${cid}/checks`, { method: 'DELETE' }).catch((e) =>
      toast.error(t(errorKey(e))),
    );
  // the output while they run (the command line first), then the result's last lines
  const lines = job.running ? job.lines.slice(1).slice(-SHOWN) : (result?.lines.slice(-SHOWN) ?? []);
  const state = job.running
    ? 'running'
    : !result
      ? 'idle'
      : result.passed
        ? 'passed'
        : result.stopped
          ? 'stopped'
          : result.timedOut
            ? 'timeout'
            : 'failed';
  return (
    <section aria-label={t('ai_checks')} className="grid gap-2 border-b px-6 py-3" data-checks={state}>
      <div className="flex flex-wrap items-center gap-3">
        <ListChecks aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-medium">{t('ai_checks')}</span>{' '}
          <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
            {command}
          </bdi>
        </p>
        <span role="status" className="flex items-center gap-1.5 text-sm">
          {state === 'running' ? (
            <>
              <Spinner size={14} />
              {t('ai_checks_running')}
            </>
          ) : state === 'passed' ? (
            <>
              <CheckCircle aria-hidden weight="fill" className="size-4 text-success" />
              {t('ai_checks_passed')}
            </>
          ) : state === 'failed' ? (
            <>
              <WarningCircle aria-hidden weight="fill" className="size-4 text-destructive" />
              {result?.exit !== null && result?.exit !== undefined
                ? t('ai_checks_failed_exit', { code: result.exit })
                : t('ai_checks_failed')}
            </>
          ) : state === 'timeout' ? (
            <>
              <WarningCircle aria-hidden weight="fill" className="size-4 text-destructive" />
              {t('ai_checks_timeout')}
            </>
          ) : state === 'stopped' ? (
            <span className="text-muted-foreground">{t('ai_checks_stopped')}</span>
          ) : null}
        </span>
        {job.running ? (
          <Button size="sm" variant="outline" onClick={stop}>
            <Stop />
            {t('ai_checks_stop')}
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={run}>
            <Play />
            {t(result ? 'ai_checks_again' : 'ai_checks_run')}
          </Button>
        )}
      </div>
      {result?.missing ? (
        <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-pretty">
          {t('ai_checks_missing')}
        </p>
      ) : null}
      {lines.length ? (
        <pre
          dir="ltr"
          aria-label={t('ai_checks_output')}
          className="max-h-48 overflow-auto rounded-lg border bg-muted/40 px-3 py-2 text-start font-mono text-xs whitespace-pre-wrap"
        >
          {lines.join('\n')}
        </pre>
      ) : null}
    </section>
  );
}

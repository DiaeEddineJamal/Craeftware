/*
 * A project being created and installed (D169): how long it has taken, when that is longer than usual, Stop, and
 * Try again after a stop, a failure or a restart. The server keeps the state, so the wizard and the
 * project's page show the same one, also after the page was left or the platform was closed.
 */
import { ArrowClockwise, StopCircle } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@craeftware/ui/button';
import { Spinner } from '@craeftware/ui/loader';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, type InstallState } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { JobLog } from '@/jobs';

export type InstallStatus = { state: InstallState; name: string; startedAt: number; lines: string[] };

/** From here on the page says that it takes longer than usual. */
export const LONG = 3 * 60_000;

export const working = (state: InstallState | null | undefined) => state === 'creating' || state === 'running';

/** A project's install as the server knows it; null when there is nothing to say. `follow`: one may start any time. */
export const useInstall = (id: string | null, follow = false) =>
  useQuery({
    queryKey: ['install', id],
    queryFn: () => api<InstallStatus | null>(`/api/installs/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (follow || working(q.state.data?.state) ? 1000 : false),
  });

export function InstallPanel({
  id,
  status: s,
  onDone,
  takeFocus,
  children,
}: {
  id: string;
  status: InstallStatus;
  /** It ended well while this was open. */
  onDone?: () => void;
  /** It takes the place of what was pressed: the keyboard goes to it. */
  takeFocus?: boolean;
  /** More ways on, beside Try again. */
  children?: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const busy = working(s.state);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  // the lists and the project's page show its state too
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: ['projects'] });
    void qc.invalidateQueries({ queryKey: ['project', id] });
    if (s.state === 'done') done.current?.();
  }, [qc, id, s.state]);

  // the button pressed (Generate, Stop, Try again) goes with its state: the keyboard stays here, not at the page's top
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef(!takeFocus);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const at = document.activeElement;
    if (!at || at === document.body || at.matches(':disabled')) panel.current?.focus();
  }, [s.state]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['install', id] });
  const stop = useMutation({
    mutationFn: () => api(`/api/projects/${id}/install`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const again = useMutation({
    mutationFn: () => api<InstallStatus | null>(`/api/projects/${id}/install`, { body: {} }),
    onSuccess: refresh,
    onError: (e) => toast.error(t(errorKey(e))),
  });

  if (s.state === 'done') return null;
  const passed = Math.max(0, now - s.startedAt);
  const seconds = Math.floor(passed / 1000);
  const unit = (n: number, u: 'second' | 'minute') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(n);
  const time =
    seconds < 60
      ? unit(seconds, 'second')
      : `${unit(Math.floor(seconds / 60), 'minute')} ${unit(seconds % 60, 'second')}`;
  const long = s.state === 'running' && passed >= LONG;
  const title = {
    creating: 'generating_title',
    running: 'install_running',
    stopped: 'install_stopped',
    failed: 'install_failed',
    interrupted: 'install_interrupted',
    not_created: 'generate_failed',
  } as const;
  const lead = {
    creating: 'generating_lead',
    running: long ? 'install_long' : 'generating_lead',
    stopped: 'install_again_lead',
    failed: 'install_failed_lead',
    interrupted: 'install_again_lead',
    not_created: 'install_not_created_lead',
  } as const;
  return (
    <div ref={panel} tabIndex={-1} className="grid gap-4 outline-none">
      <div className="flex items-start gap-3 rounded-lg border bg-background-subtle p-4">
        {busy ? <Spinner size={20} className="mt-0.5 text-primary" /> : null}
        <div className="grid min-w-0 flex-1 gap-1">
          {/* read out when it changes, not every second: the time is left out */}
          <div role="status" aria-atomic className="grid gap-1">
            <div className="flex items-baseline justify-between gap-3 font-medium">
              <span className="min-w-0 truncate">{t(title[s.state], { name: s.name })}</span>
              {busy ? (
                <span aria-hidden className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">
                  {time}
                </span>
              ) : null}
            </div>
            <p className={long ? 'text-sm text-warning' : 'text-sm text-muted-foreground'}>{t(lead[s.state])}</p>
          </div>
          {s.state === 'creating' ? null : (
            <div className="mt-2 flex flex-wrap gap-2">
              {s.state === 'running' ? (
                <Button variant="outline" size="sm" disabled={stop.isPending} onClick={() => stop.mutate()}>
                  <StopCircle />
                  {t(stop.isPending ? 'install_stopping' : 'install_stop')}
                </Button>
              ) : s.state === 'not_created' ? null : (
                <Button size="sm" disabled={again.isPending} onClick={() => again.mutate()}>
                  <ArrowClockwise />
                  {t('install_again')}
                </Button>
              )}
              {children}
            </div>
          )}
        </div>
      </div>
      <JobLog lines={s.lines} />
    </div>
  );
}

/**
 * On a project's page: its install, while it is under way or has not ended well. `known`: the page thinks there
 * is one. A run that starts may install too, so it is watched.
 */
export function ProjectInstall({ id, known }: { id: string; known: boolean }) {
  // read by the back office button, beside
  const run = useQuery<{ state: string }>({ queryKey: ['run', id], enabled: false });
  const { data } = useInstall(id, run.data?.state === 'starting');
  if (!data || data.state === 'not_created' || (data.state === 'done' && !known)) return null;
  return (
    // kept for the moment it ends well: the panel then has the page read the project again
    <div className={data.state === 'done' ? 'hidden' : 'border-b px-4 py-4 md:px-6'}>
      <InstallPanel id={id} status={data} />
    </div>
  );
}

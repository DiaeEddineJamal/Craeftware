/*
 * The upgrades view (BRIEF §2.3, §4.1): before an upgrade, what this FrescoKit would change in the
 * project's core (the files, a diff, each package's upgrade notes); applying it after a
 * confirmation, as a job (upgrade, npm install, build, core check); and the project's history.
 */
import { ArrowCircleUp, CheckCircle } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@frescokit/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@frescokit/ui/dialog';
import { Loader } from '@frescokit/ui/loader';
import { Checkbox } from '@frescokit/ui/motion/checkbox';
import { Badge } from '@frescokit/ui/reui/badge';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { relativeTime, shortName } from '@/format';
import { useI18n } from '@/i18n/i18n';
import { JobLog, useJob } from '@/jobs';
import { DiffView } from '@/workspace/DiffView';
import { OrbitList } from '@frescokit/ui/rare/orbit-list';
import { ProximitySidebar } from '@frescokit/ui/rare/proximity-sidebar';

type Plan = {
  from: string;
  to: string;
  changes: { file: string; kind: 'added' | 'removed' | 'changed' }[];
  notes: { package: string; from: string | null; to: string; text: string }[];
  diff: string;
  scaffold: string[];
};
type HistoryEntry = {
  commit: string;
  date: string;
  subject: string;
  frescokit: string | null;
  packages: Record<string, string>;
};

export default function UpgradesTab({ projectId, name }: { projectId: string; name: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const plan = useQuery({
    queryKey: ['upgrade', projectId],
    queryFn: () => api<Plan>(`/api/projects/${projectId}/upgrade`),
    retry: false,
  });
  const history = useQuery({
    queryKey: ['history', projectId],
    queryFn: () => api<HistoryEntry[]>(`/api/projects/${projectId}/history`),
  });
  const [confirming, setConfirming] = useState(false);
  const [turned, setTurned] = useState(0);
  const [install, setInstall] = useState(true);
  const job = useJob((e) => {
    void qc.invalidateQueries({ queryKey: ['upgrade', projectId] });
    void qc.invalidateQueries({ queryKey: ['project', projectId] });
    void qc.invalidateQueries({ queryKey: ['projects'] });
    if (e.type === 'done') toast.success(t('upgrade_done'));
    else toast.error(t('upgrade_failed'));
  });
  const apply = () =>
    void api<{ job: string }>(`/api/projects/${projectId}/upgrade`, { method: 'POST', body: { install } })
      .then(({ job: id }) => job.follow(id))
      .catch((e) => toast.error(t(errorKey(e))));

  const kind = { added: t('kind_added'), removed: t('kind_removed'), changed: t('kind_changed') };
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      {plan.isPending ? (
        <Loader className="py-16" />
      ) : plan.error ? (
        <p className="rounded-lg border border-warning/40 bg-warning/5 p-4 text-sm">{t(errorKey(plan.error))}</p>
      ) : !plan.data.changes.length && !plan.data.scaffold.length ? (
        <p className="flex items-center gap-2 rounded-lg border p-4 text-sm">
          <CheckCircle className="size-5 text-success" weight="fill" />
          {t('upgrade_none', { version: plan.data.to })}
        </p>
      ) : (
        <>
          <header className="flex flex-wrap items-center gap-3">
            <h2 className="flex items-center gap-2 text-lg font-medium" dir="ltr">
              <ArrowCircleUp className="size-5 text-primary-ink" />
              {t('upgrade_title', { from: plan.data.from, to: plan.data.to })}
            </h2>
            <Button className="ms-auto" disabled={job.running} onClick={() => setConfirming(true)}>
              {job.running ? t('upgrading') : t('upgrade_apply')}
            </Button>
          </header>
          <JobLog lines={job.lines} />
          <section id="upgrade-files" className="grid scroll-mt-28 gap-2">
            <h3 className="text-sm font-medium">{t('upgrade_files')}</h3>
            <ul className="grid gap-1 text-sm" dir="ltr">
              {plan.data.changes.map((c) => (
                <li key={c.file} className="flex items-center gap-2">
                  <Badge
                    variant={
                      c.kind === 'removed' ? 'destructive-light' : c.kind === 'added' ? 'success-light' : 'outline'
                    }
                  >
                    {kind[c.kind]}
                  </Badge>
                  <code className="text-xs">{c.file}</code>
                </li>
              ))}
            </ul>
          </section>
          {plan.data.scaffold.length ? (
            <section id="upgrade-scaffold" className="grid scroll-mt-28 gap-2">
              <h3 className="text-sm font-medium">{t('upgrade_scaffold')}</h3>
              <ul className="grid gap-1 text-sm" dir="ltr">
                {plan.data.scaffold.map((f) => (
                  <li key={f}>
                    <code className="text-xs">{f}</code>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {plan.data.notes.length ? (
            <section id="upgrade-notes" className="grid scroll-mt-28 gap-3">
              <h3 className="text-sm font-medium">{t('upgrade_notes')}</h3>
              {plan.data.notes.map((n) => (
                <article key={n.package} className="rounded-lg border p-4">
                  <h4 className="mb-2 text-sm font-medium" dir="ltr">
                    {shortName(n.package)} {n.from ?? '–'} → {n.to}
                  </h4>
                  <p className="text-sm whitespace-pre-wrap text-muted-foreground" dir="ltr">
                    {n.text || t('upgrade_no_notes')}
                  </p>
                </article>
              ))}
            </section>
          ) : null}
          {plan.data.diff ? (
            <section id="upgrade-diff" className="grid scroll-mt-28 gap-2">
              <h3 className="text-sm font-medium">{t('upgrade_diff')}</h3>
              <DiffView diff={plan.data.diff} />
            </section>
          ) : null}
        </>
      )}

      <section id="upgrade-history" className="grid scroll-mt-28 gap-3">
        <h3 className="text-sm font-medium">{t('history_title')}</h3>
        {!history.data?.length ? (
          <p className="text-sm text-muted-foreground">{t('history_none')}</p>
        ) : history.data.length < 3 ? (
          // a dial needs a few steps to turn through: a short history is a plain list
          <ul className="divide-y rounded-xl border bg-card">
            {history.data.map((h) => (
              <li key={h.commit} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm">
                <span className="font-medium">{h.subject}</span>
                <span className="text-xs text-foreground-subtle">{relativeTime(h.date, locale)}</span>
                <span className="ms-auto font-mono text-xs text-muted-foreground" dir="ltr">
                  {Object.entries(h.packages)
                    .map(([n, v]) => `${shortName(n)} ${v}`)
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          // Rare UI's orbit list (D100): turn through the project's history, one commit at a time
          <div className="grid items-center gap-4 rounded-xl border bg-card p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <OrbitList
              aria-label={t('history_title')}
              className="h-72 text-base"
              items={history.data.map((h) => ({ id: h.commit, label: h.subject }))}
              value={Math.min(turned, history.data.length - 1)}
              onValueChange={setTurned}
            />
            {(() => {
              const h = history.data[Math.min(turned, history.data.length - 1)]!;
              return (
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-foreground-subtle">{t('history_when')}</dt>
                  <dd>{relativeTime(h.date, locale)}</dd>
                  <dt className="text-foreground-subtle">FrescoKit</dt>
                  <dd className="font-mono text-xs" dir="ltr">
                    {h.frescokit ?? '?'}
                  </dd>
                  <dt className="text-foreground-subtle">{t('versions')}</dt>
                  <dd className="font-mono text-xs leading-5" dir="ltr">
                    {Object.entries(h.packages)
                      .map(([n, v]) => `${shortName(n)} ${v}`)
                      .join(' · ')}
                  </dd>
                  <dt className="text-foreground-subtle">{t('history_commit')}</dt>
                  <dd className="truncate font-mono text-xs" dir="ltr">
                    {h.commit.slice(0, 12)}
                  </dd>
                </dl>
              );
            })()}
          </div>
        )}
      </section>

      {/* Rare UI's proximity sidebar (D100): the page's sections as a minimap on its end edge */}
      <div className="pointer-events-none fixed inset-y-0 end-0 z-10 hidden xl:flex">
        <div className="pointer-events-auto flex">
          <ProximitySidebar
            side="end"
            label={t('upgrade_sections')}
            goTo={(label) => t('go_to', { label })}
            sections={[
              ...(plan.data?.changes.length
                ? [{ id: 'upgrade-files', label: t('upgrade_files'), kind: 'section' as const }]
                : []),
              ...(plan.data?.scaffold.length
                ? [{ id: 'upgrade-scaffold', label: t('upgrade_scaffold'), kind: 'section' as const }]
                : []),
              ...(plan.data?.notes.length
                ? [{ id: 'upgrade-notes', label: t('upgrade_notes'), kind: 'section' as const }]
                : []),
              ...(plan.data?.diff ? [{ id: 'upgrade-diff', label: t('upgrade_diff'), kind: 'section' as const }] : []),
              { id: 'upgrade-history', label: t('history_title'), kind: 'subtitle' as const },
            ]}
          />
        </div>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('upgrade_confirm_title', { name })}</AlertDialogTitle>
            <AlertDialogDescription>{t('upgrade_confirm_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <Checkbox checked={install} onCheckedChange={setInstall} label={t('upgrade_install')} />
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={apply}>{t('upgrade_apply')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

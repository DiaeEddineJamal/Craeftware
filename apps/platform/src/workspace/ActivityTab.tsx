/*
 * A project's Activity tab (D108): Rare UI's GitHub activity drawn from the project's own git history
 * (its commits over the last year, and who made the most), then its latest commits.
 */
import { GitCommit } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, Skeleton } from '@frescokit/ui/empty-state';
import { GitHubActivity } from '@frescokit/ui/rare/github-activity';
import { api, errorKey } from '@/api';
import { relativeTime } from '@/format';
import { useI18n } from '@/i18n/i18n';

type Day = { date: string; count: number; level: 0 | 1 | 2 | 3 | 4 };
type Activity = {
  git: boolean;
  days: Day[];
  people: { name: string; count: number }[];
  recent: { hash: string; date: string; author: string; subject: string }[];
};

export default function ActivityTab({ projectId }: { projectId: string }) {
  const { t, locale } = useI18n();
  const activity = useQuery({
    queryKey: ['activity', projectId],
    queryFn: () => api<Activity>(`/api/projects/${projectId}/activity`),
  });

  if (activity.isPending)
    return (
      <div className="mx-auto grid w-full max-w-4xl gap-4 p-6">
        <Skeleton className="h-48 rounded-2xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  if (activity.error) return <p className="p-6 text-destructive">{t(errorKey(activity.error))}</p>;
  const a = activity.data;
  if (!a.git)
    return (
      <div className="mx-auto w-full max-w-4xl p-6">
        <EmptyState icon={<GitCommit />} title={t('activity_no_git')} description={t('activity_no_git_lead')} />
      </div>
    );

  return (
    <div className="mx-auto grid w-full max-w-4xl content-start gap-6 overflow-y-auto p-6">
      <GitHubActivity
        // as wide as the list under it (it sizes itself to its weeks otherwise)
        style={{ width: '100%' }}
        locale={locale}
        contributions={a.days}
        repos={a.people.map((p) => ({ name: p.name, count: p.count }))}
        showMonths
        labels={{
          heading: (total, year) => t('activity_heading', { n: total, year: year ?? '' }),
          day: (n, date) => t('activity_day', { n, date }),
          top: t('activity_top'),
          show: t('activity_show_people'),
          hide: t('activity_hide_people'),
        }}
      />
      <section className="grid gap-2">
        <h2 className="text-sm font-medium">{t('activity_recent')}</h2>
        {a.recent.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {a.recent.map((c) => (
              <li key={c.hash} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <code dir="ltr" className="shrink-0 font-mono text-xs text-foreground-subtle">
                  {c.hash}
                </code>
                <span className="min-w-0 flex-1 truncate">{c.subject}</span>
                <span className="shrink-0 truncate text-xs text-muted-foreground">{c.author}</span>
                <time dateTime={c.date} className="shrink-0 whitespace-nowrap text-xs text-foreground-subtle">
                  {relativeTime(c.date, locale)}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('activity_none')}</p>
        )}
      </section>
    </div>
  );
}

/* The activity log (superadmin only): who did what, when, filterable, exportable. */
import { DownloadSimple, MagnifyingGlass, WarningCircle } from '@phosphor-icons/react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError } from '@/api/client';
import { download } from '@/api/download';
import { useCrumbs } from '@/app/crumbs';
import { formatDate } from '@/app/format';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { Button } from '@/ui/base/button';
import { Input } from '@/ui/base/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/base/select';
import { Loader } from '@/ui/loader';
import { cn } from 'cn';

type Log = {
  id: number;
  created_at: string;
  user_email: string | null;
  user_name: string | null;
  action: string;
  section: string | null;
  target_label: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
};
type Facets = {
  users: { email: string; name: string | null; n: number }[];
  total: number;
  today: number;
  failedToday: number;
};

/** Kinds of action, by the prefix of their code (`auth.`, `entry.`…), as the API filters them. */
const ACTIONS: [string, MessageKey][] = [
  ['auth.', 'act_auth'],
  ['auth.login_failed', 'act_failed'],
  ['page.', 'act_content'],
  ['settings.', 'act_content'],
  ['entry.', 'act_entries'],
  ['media.', 'act_media'],
  ['submission.', 'act_submissions'],
  ['user.', 'act_team'],
  ['role.', 'act_team'],
  ['privacy.', 'act_privacy'],
];
const ALL = '__all__';
const FAILED = /failed|blocked|locked|rejected/;

export function Activity() {
  const { t, locale } = useI18n();
  useCrumbs([{ label: t('nav_activity') }]);
  const [user, setUser] = useState('');
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filters = new URLSearchParams(
    Object.entries({ user, action, q, from, to }).filter(([, v]) => v) as [string, string][],
  ).toString();
  const facets = useQuery({ queryKey: ['log-facets'], queryFn: () => api<Facets>('/api/admin/logs-facets') });
  const logs = useInfiniteQuery({
    queryKey: ['logs', filters],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api<{ items: Log[]; hasMore: boolean }>(`/api/admin/logs?${filters}${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (last) => (last.hasMore ? last.items.at(-1)?.id : undefined),
  });
  const items = logs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="me-auto">
          <h1 className="text-xl font-semibold tracking-tight">{t('nav_activity')}</h1>
          <p className="mt-1 text-muted-foreground">
            {t('activity_lead')}
            {facets.data ? ` ${t('today_count', { n: facets.data.today, failed: facets.data.failedToday })}` : ''}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() =>
            void download(`/api/admin/logs.csv?${filters}`, 'activity.csv').catch((e) =>
              toast.error(e instanceof ApiError && e.message ? e.message : t('error_network')),
            )
          }
        >
          <DownloadSimple data-icon="inline-start" />
          {t('export_csv')}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={user || ALL} onValueChange={(v) => setUser(v === ALL ? '' : v)}>
          <SelectTrigger className="w-52" aria-label={t('everyone')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('everyone')}</SelectItem>
            {(facets.data?.users ?? []).map((u) => (
              <SelectItem key={u.email} value={u.email}>
                {u.name || u.email} ({u.n})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={action || ALL} onValueChange={(v) => setAction(v === ALL ? '' : v)}>
          <SelectTrigger className="w-52" aria-label={t('every_action')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('every_action')}</SelectItem>
            {ACTIONS.map(([v, k]) => (
              <SelectItem key={v} value={v}>
                {t(k)} <span className="text-muted-foreground">({v.replace(/\.$/, '')})</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative w-full sm:w-52">
          <MagnifyingGlass className="pointer-events-none absolute inset-y-0 start-2.5 my-auto text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('filter')}
            aria-label={t('filter')}
            className="ps-8"
          />
        </div>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {t('from_date')}
          <Input type="date" dir="ltr" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {t('to_date')}
          <Input type="date" dir="ltr" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {logs.isPending ? (
        <Loader />
      ) : !items.length ? (
        <p className="rounded-xl border px-4 py-10 text-center text-muted-foreground">{t('no_activity')}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {items.map((l) => (
            <li key={l.id} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[11rem_1fr]">
              <time className="text-xs text-muted-foreground" dateTime={l.created_at}>
                {formatDate(l.created_at, locale)}
              </time>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2">
                  {FAILED.test(l.action) ? <WarningCircle className="text-destructive" /> : null}
                  <span className="font-medium">{l.user_name || l.user_email || '—'}</span>
                  <code className={cn('rounded bg-muted px-1 text-xs', FAILED.test(l.action) && 'text-destructive')}>
                    {l.action}
                  </code>
                  {l.target_label ? (
                    <span className="truncate" dir="auto">
                      {l.target_label}
                    </span>
                  ) : null}
                </p>
                {l.details && Object.keys(l.details).length ? (
                  <p className="truncate text-xs text-muted-foreground" dir="auto">
                    {Object.entries(l.details)
                      .map(
                        ([k, v]) =>
                          `${k}: ${Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v)}`,
                      )
                      .join(' · ')}
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {logs.hasNextPage ? (
        <Button
          variant="outline"
          className="self-center"
          disabled={logs.isFetchingNextPage}
          onClick={() => void logs.fetchNextPage()}
        >
          {t('load_more')}
        </Button>
      ) : null}
    </div>
  );
}

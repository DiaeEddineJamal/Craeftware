/* The activity log (superadmin only): who did what, day by day, in sentences; filterable, exportable. */
import { ClockCounterClockwise, DownloadSimple, MagnifyingGlass, WarningCircle } from '@phosphor-icons/react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from '@craeftware/ui/toast';
import { api, ApiError } from '@/api/client';
import { download } from '@/api/download';
import { useSchema } from '@/api/schema';
import { detailsOf, KINDS, REFUSED, Sentence, type Log } from '@/app/activity';
import { PageActions, useCrumbs } from '@/app/crumbs';
import { ListSkeleton, LoadError } from '@/editor/skeletons';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@craeftware/ui/select';
import { DatePicker } from '@craeftware/ui/date-picker';
import { EmptyState } from '@craeftware/ui/empty-state';

type Facets = {
  users: { email: string; name: string | null; n: number }[];
  total: number;
  today: number;
  failedToday: number;
};

const ALL = '__all__';

export function Activity() {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { data: schema } = useSchema();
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
  const dates = { previous: t('date_previous'), next: t('date_next'), placeholder: t('date_placeholder') };
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const dayOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const days: [string, Log[]][] = [];
  for (const l of items) {
    const day = dayOf(new Date(l.created_at));
    if (days.at(-1)?.[0] === day) days.at(-1)![1].push(l);
    else days.push([day, [l]]);
  }
  const dayName = (day: string) => {
    const now = new Date();
    if (day === dayOf(now)) return t('today');
    if (day === dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return t('yesterday');
    const [y, m, d] = day.split('-').map(Number);
    return new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(new Date(y!, m, d));
  };
  const clear = () => [setUser, setAction, setQ, setFrom, setTo].forEach((set) => set(''));

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="me-auto">
          <p className="text-sm text-muted-foreground">
            {t('activity_lead')}
            {facets.data ? ` ${t('today_count', { n: facets.data.today, failed: facets.data.failedToday })}` : ''}
          </p>
        </div>
        <PageActions>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void download(`/api/admin/logs.csv?${filters}`, 'activity.csv').catch((e) =>
                toast.error(e instanceof ApiError && e.message ? e.message : t('error_network')),
              )
            }
          >
            <DownloadSimple data-icon="inline-start" />
            {t('export_csv')}
          </Button>
        </PageActions>
      </div>
      <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
        <Select value={user || ALL} onValueChange={(v) => setUser(v === ALL ? '' : v)}>
          <SelectTrigger className="w-full sm:w-44" aria-label={t('everyone')}>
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
          <SelectTrigger className="w-full sm:w-44" aria-label={t('every_action')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('every_action')}</SelectItem>
            {KINDS.map(([v, k]) => (
              <SelectItem key={k} value={v}>
                {t(k)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          icon={<MagnifyingGlass />}
          className="col-span-2 w-full sm:w-44"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('filter')}
          aria-label={t('filter')}
        />
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <label htmlFor="log-from">{t('from_date')}</label>
          <DatePicker
            id="log-from"
            className="w-full min-w-0 sm:w-40"
            value={from}
            onChange={setFrom}
            locale={locale}
            labels={dates}
          />
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <label htmlFor="log-to">{t('to_date')}</label>
          <DatePicker
            id="log-to"
            className="w-full min-w-0 sm:w-40"
            value={to}
            onChange={setTo}
            locale={locale}
            labels={dates}
          />
        </span>
        {filters ? (
          <Button variant="ghost" size="sm" onClick={clear}>
            {t('activity_clear')}
          </Button>
        ) : null}
      </div>
      {logs.isPending ? (
        <ListSkeleton />
      ) : logs.isError ? (
        <LoadError error={logs.error} retry={() => void logs.refetch()} />
      ) : !items.length ? (
        <EmptyState icon={<ClockCounterClockwise />} title={t('no_activity')} />
      ) : (
        days.map(([day, lines]) => (
          <section key={day}>
            <h2 className="mb-2 text-xs font-medium text-muted-foreground first-letter:uppercase">{dayName(day)}</h2>
            <ol className="divide-y rounded-xl border bg-card">
              {lines.map((l) => {
                const details = detailsOf(l, schema, i18n);
                const refused = REFUSED.test(l.action);
                return (
                  <li key={l.id} className="flex gap-4 px-4 py-2.5 text-sm">
                    <time
                      className="w-12 shrink-0 pt-px text-xs leading-5 tabular-nums text-foreground-subtle"
                      dateTime={l.created_at}
                    >
                      {clock.format(new Date(l.created_at))}
                    </time>
                    <div className="min-w-0 flex-1">
                      <p className="text-pretty wrap-anywhere">
                        {refused ? (
                          <WarningCircle aria-hidden className="me-1.5 inline size-4 align-[-3px] text-destructive" />
                        ) : null}
                        <Sentence log={l} schema={schema} />
                      </p>
                      {details.length ? (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground" dir="auto">
                          {details.join(' · ')}
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))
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

/*
 * The home screen: the date, the counts this user may see, the latest submissions and page edits.
 * No greeting (D95): the title names the place. The counts sit in one quiet row; the one that asks
 * for action (unread submissions) takes the accent when there is something to read.
 */
import { Link } from 'react-router';
import { useSchema } from '@/api/schema';
import { useCrumbs } from '@/app/crumbs';
import { timeAgo } from '@/app/format';
import { can, useSession } from '@/app/session';
import { useStats } from '@/app/Shell';
import { useI18n } from '@/i18n/i18n';
import { Loader } from '@frescokit/ui/loader';
import { AnimatedCounter } from '@frescokit/ui/rare/animated-counter';

/** A readable name for a submission: the person's name, else their e-mail. */
export function submitterOf(data: Record<string, any>): string {
  const name = [data.firstName ?? data.prenom, data.lastName ?? data.nom].filter(Boolean).join(' ');
  return String(name || data.name || data.email || '');
}

export function Dashboard() {
  const { t, label, locale } = useI18n();
  const { data: me } = useSession();
  const { data: schema } = useSchema();
  const stats = useStats();
  useCrumbs([{ label: t('nav_dashboard') }]);
  if (!me || !schema) return null;
  if (stats.isPending) return <Loader className="flex-1" />;
  const s = stats.data;
  const items = s?.entries.reduce((n, e) => n + e.n, 0) ?? 0;
  const unread = s?.submissions.reduce((n, x) => n + x.unread, 0) ?? 0;
  const formLabel = (type: string) => {
    const f = schema.forms.find((x) => x.type === type);
    return f ? label(f.label) : type === 'form' ? t('nav_custom_pages') : type;
  };
  const pageLabel = (slug: string) => label(schema.pages.find((p) => p.slug === slug)?.label ?? slug);
  // the counts roll to a new value (Rare UI, D99); the thousands mark follows the interface language
  const group = new Intl.NumberFormat(locale).formatToParts(10000).find((p) => p.type === 'group')?.value ?? ',';
  const today = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  const counts: { value: number; text: string; to: string; show: boolean; urgent?: boolean }[] = [
    { value: unread, text: t('stat_unread'), to: '/submissions', show: can(me, 'submissions'), urgent: unread > 0 },
    { value: schema.pages.length, text: t('stat_pages'), to: '/pages', show: can(me, 'pages') },
    {
      value: items,
      text: t('stat_items'),
      to: s?.entries[0] ? `/collections/${s.entries[0].collection}` : '/',
      show: (s?.entries.length ?? 0) > 0,
    },
    { value: s?.media.n ?? 0, text: t('stat_media'), to: '/media', show: can(me, 'media') },
  ];
  const shown = counts.filter((c) => c.show);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      <div>
        <p className="mt-1 text-muted-foreground first-letter:uppercase">{today}</p>
      </div>
      {shown.length ? (
        <ul className="grid grid-cols-2 overflow-hidden rounded-xl border bg-card sm:flex">
          {shown.map((c) => (
            <li key={c.text} className="min-w-0 flex-1 sm:border-s sm:first:border-s-0">
              <Link to={c.to} className="flex h-full flex-col gap-1 px-4 py-3.5 transition-colors hover:bg-accent">
                <span className="truncate text-xs text-foreground-subtle">{c.text}</span>
                <span className={`text-2xl font-medium tabular-nums ${c.urgent ? 'text-primary-ink' : ''}`}>
                  <AnimatedCounter value={c.value} separator={group} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        {can(me, 'submissions') ? (
          <section>
            <h2 className="mb-2 text-sm font-medium">{t('recent_submissions')}</h2>
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {s?.recentSubmissions.length ? (
                s.recentSubmissions.map((x) => (
                  <li key={x.id}>
                    <Link
                      to={`/submissions?open=${x.id}`}
                      className="flex h-14 items-center gap-3 px-4 transition-colors hover:bg-accent"
                    >
                      <span
                        aria-hidden
                        className={`size-1.5 shrink-0 rounded-full ${x.status === 'new' ? 'bg-primary' : 'bg-transparent'}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{submitterOf(x.data) || '—'}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {formLabel(x.type)}
                          {x.status === 'new' ? <span className="sr-only"> · {t('status_new')}</span> : null}
                        </span>
                      </span>
                      <time className="shrink-0 text-xs text-foreground-subtle">{timeAgo(x.created_at, locale)}</time>
                    </Link>
                  </li>
                ))
              ) : (
                <li className="px-4 py-8 text-center">
                  <p className="text-sm font-medium">{t('none_yet')}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t('dash_subs_empty')}</p>
                </li>
              )}
            </ul>
          </section>
        ) : null}
        {can(me, 'pages') ? (
          <section>
            <h2 className="mb-2 text-sm font-medium">{t('recent_pages')}</h2>
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {s?.recentPages.length ? (
                s.recentPages.map((p) => (
                  <li key={p.slug}>
                    <Link
                      to={`/pages/${p.slug}`}
                      className="flex h-14 items-center gap-3 px-4 transition-colors hover:bg-accent"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{pageLabel(p.slug)}</span>
                        {p.updated_by ? (
                          <span className="block truncate text-xs text-muted-foreground">{p.updated_by}</span>
                        ) : null}
                      </span>
                      <time className="shrink-0 text-xs text-foreground-subtle">{timeAgo(p.updated_at, locale)}</time>
                    </Link>
                  </li>
                ))
              ) : (
                <li className="px-4 py-8 text-center">
                  <p className="text-sm font-medium">{t('none_yet')}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t('dash_pages_empty')}</p>
                </li>
              )}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

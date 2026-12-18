/* The home screen: a greeting, the counts this user may see, the latest submissions and page edits. */
import { Files, Images, Stack, Tray, type Icon } from '@phosphor-icons/react';
import { Link } from 'react-router';
import { useSchema } from '@/api/schema';
import { useCrumbs } from '@/app/crumbs';
import { formatNumber, timeAgo } from '@/app/format';
import { can, useSession } from '@/app/session';
import { useStats } from '@/app/Shell';
import { useI18n } from '@/i18n/i18n';
import { Badge } from '@frescokit/ui/reui/badge';
import { Loader } from '@frescokit/ui/loader';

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

  const cards: { icon: Icon; value: number; text: string; to: string; show: boolean }[] = [
    { icon: Files, value: schema.pages.length, text: t('stat_pages'), to: '/pages', show: can(me, 'pages') },
    {
      icon: Stack,
      value: items,
      text: t('stat_items', { count: s?.entries.length ?? 0 }),
      to: s?.entries[0] ? `/collections/${s.entries[0].collection}` : '/',
      show: (s?.entries.length ?? 0) > 0,
    },
    { icon: Images, value: s?.media.n ?? 0, text: t('stat_media'), to: '/media', show: can(me, 'media') },
    { icon: Tray, value: unread, text: t('stat_unread'), to: '/submissions', show: can(me, 'submissions') },
  ];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{t('hello', { name: me.name || me.email })}</h1>
        <p className="mt-1 text-muted-foreground">{t('dashboard_lead')}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards
          .filter((c) => c.show)
          .map((c) => (
            <Link
              key={c.text}
              to={c.to}
              className="group rounded-xl border bg-card p-4 transition-colors hover:border-border-strong"
            >
              <c.icon className="size-5 text-muted-foreground group-hover:text-foreground" />
              <div className="mt-3 text-2xl font-semibold tabular-nums">{formatNumber(c.value, locale)}</div>
              <div className="text-muted-foreground">{c.text}</div>
            </Link>
          ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {can(me, 'submissions') ? (
          <section>
            <h2 className="mb-2 font-medium">{t('recent_submissions')}</h2>
            <ul className="divide-y rounded-xl border">
              {s?.recentSubmissions.length ? (
                s.recentSubmissions.map((x) => (
                  <li key={x.id}>
                    <Link
                      to={`/submissions?open=${x.id}`}
                      className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{submitterOf(x.data) || '—'}</span>
                        <span className="block truncate text-muted-foreground">{formLabel(x.type)}</span>
                      </span>
                      {x.status === 'new' ? <Badge>{t('status_new')}</Badge> : null}
                      <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(x.created_at, locale)}</span>
                    </Link>
                  </li>
                ))
              ) : (
                <li className="px-4 py-6 text-center text-muted-foreground">{t('none_yet')}</li>
              )}
            </ul>
          </section>
        ) : null}
        {can(me, 'pages') ? (
          <section>
            <h2 className="mb-2 font-medium">{t('recent_pages')}</h2>
            <ul className="divide-y rounded-xl border">
              {s?.recentPages.length ? (
                s.recentPages.map((p) => (
                  <li key={p.slug}>
                    <Link to={`/pages/${p.slug}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent">
                      <span className="min-w-0 flex-1 truncate font-medium">{pageLabel(p.slug)}</span>
                      <span className="shrink-0 truncate text-xs text-muted-foreground">
                        {p.updated_by ? `${p.updated_by} · ` : ''}
                        {timeAgo(p.updated_at, locale)}
                      </span>
                    </Link>
                  </li>
                ))
              ) : (
                <li className="px-4 py-6 text-center text-muted-foreground">{t('none_yet')}</li>
              )}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

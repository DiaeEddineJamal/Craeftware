/*
 * The home screen: what waits for someone (work not published, new submissions, data requests to
 * answer in time, texts to translate), what changed last, and the way to what this person does most.
 * No greeting (D95), and no figure the project doesn't really have.
 */
import { EnvelopeSimple, FilePlus, Images, Plus, ShieldCheck } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { api } from '@/api/client';
import { useSchema } from '@/api/schema';
import { useCrumbs } from '@/app/crumbs';
import { timeAgo } from '@/app/format';
import { can, SUPERADMIN, useSession } from '@/app/session';
import { useStats } from '@/app/Shell';
import { ListSkeleton } from '@/editor/skeletons';
import { editorOf, useTranslationWords, type TranslationKind } from '@/editor/translations';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { cn } from '@craeftware/ui/lib/utils';
import { AnimatedCounter } from '@craeftware/ui/rare/animated-counter';

type Item = {
  kind: TranslationKind;
  ref: string;
  title: string;
  collection?: string;
  collectionLabel?: string;
  locale?: string;
  at: string;
  by: string | null;
};
type Board = {
  drafts: { total: number; items: Item[] };
  recent: Item[];
  /** Null: not for this person. */
  requests: { open: number; late: number; due: string | null } | null;
};
type ToTranslate = {
  locale: string;
  missing: number;
  outdated: number;
  items: (Omit<Item, 'at' | 'by'> & { id?: number; missing: number; outdated: number })[];
};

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
  const words = useTranslationWords();
  const board = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<Board>('/api/admin/dashboard'),
    // whoever comes back from an editor sees what they just did
    refetchOnMount: 'always',
  });
  const translate = useQuery({
    queryKey: ['translations', 'summary'],
    queryFn: () => api<ToTranslate[]>('/api/admin/translations/summary'),
    enabled: (schema?.locales.length ?? 0) > 1,
    refetchOnMount: 'always',
  });
  useCrumbs([{ label: t('nav_dashboard') }]);
  if (!me || !schema) return null;
  if (stats.isPending || board.isPending) return <ListSkeleton />;
  const s = stats.data;
  const b = board.data;
  const unread = s?.submissions.reduce((n, x) => n + x.unread, 0) ?? 0;
  const formLabel = (type: string) => {
    const f = schema.forms.find((x) => x.type === type);
    return f ? label(f.label) : type === 'form' ? t('nav_custom_pages') : type;
  };
  // the counts roll to a new value (Rare UI, D99); the thousands mark follows the interface language
  const group = new Intl.NumberFormat(locale).formatToParts(10000).find((p) => p.type === 'group')?.value ?? ',';
  const today = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const languageOf = (code?: string) => schema.locales.find((l) => l.code === code)?.label ?? code ?? '';
  /** What kind of thing it is, under its title. */
  const kindOf = (x: Pick<Item, 'kind' | 'collectionLabel' | 'locale'>) =>
    x.kind === 'entry'
      ? (x.collectionLabel ?? '')
      : x.kind === 'settings'
        ? t('nav_appearance')
        : x.kind === 'page' || schema.locales.length < 2 || !x.locale
          ? t('dash_page')
          : `${t('dash_page')} · ${languageOf(x.locale)}`;
  const edits = can(me, 'pages') || schema.collections.some((c) => can(me, `collection:${c.name}`));
  const languages = (translate.data ?? []).filter((l) => l.missing + l.outdated);

  const counts: { value: number; text: string; to: string; show: boolean; urgent?: boolean }[] = [
    { value: b?.drafts.total ?? 0, text: t('dash_drafts'), to: '#drafts', show: edits },
    { value: unread, text: t('stat_unread'), to: '/submissions', show: can(me, 'submissions'), urgent: unread > 0 },
    {
      value: b?.requests?.open ?? 0,
      text: t('dash_requests'),
      to: '/privacy',
      show: !!b?.requests,
      urgent: !!b?.requests?.late,
    },
    {
      value: languages.reduce((n, l) => n + l.missing + l.outdated, 0),
      text: t('dash_translate'),
      to: '#translate',
      show: edits && schema.locales.length > 1,
    },
  ];
  const shown = counts.filter((c) => c.show);

  const shortcuts: { to: string; text: string; icon: ReactNode }[] = [
    ...schema.collections
      .filter((c) => can(me, `collection:${c.name}`))
      .slice(0, 3)
      .map((c) => ({ to: `/collections/${c.name}/new`, text: label(c.singular), icon: <Plus /> })),
    ...(can(me, 'pages') ? [{ to: '/pages?new', text: t('new_page'), icon: <FilePlus /> }] : []),
    ...(can(me, 'media') ? [{ to: '/media', text: t('nav_media'), icon: <Images /> }] : []),
    ...(me.role === SUPERADMIN ? [{ to: '/team?invite', text: t('dash_invite'), icon: <EnvelopeSimple /> }] : []),
  ];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <p className="me-auto text-muted-foreground first-letter:uppercase">{today}</p>
        {shortcuts.length ? (
          <nav aria-label={t('dash_shortcuts')} className="flex flex-wrap gap-2">
            {shortcuts.map((x) => (
              <Button key={x.to} variant="outline" size="sm" asChild>
                <Link to={x.to}>
                  {x.icon}
                  {x.text}
                </Link>
              </Button>
            ))}
          </nav>
        ) : null}
      </div>
      {shown.length ? (
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:flex">
          {shown.map((c) => {
            const inside = (
              <>
                <span className="text-xs text-pretty text-muted-foreground">{c.text}</span>
                <span className={cn('mt-auto text-2xl font-medium tabular-nums', c.urgent && 'text-primary-ink')}>
                  <AnimatedCounter value={c.value} separator={group} />
                </span>
              </>
            );
            const look = 'flex h-full flex-col gap-1 bg-card px-4 py-3.5 transition-colors hover:bg-accent';
            return (
              <li key={c.text} className="min-w-0 flex-1 bg-card">
                {c.to.startsWith('#') ? (
                  c.value ? (
                    <a href={c.to} className={look}>
                      {inside}
                    </a>
                  ) : (
                    <div className={cn(look, 'hover:bg-card')}>{inside}</div>
                  )
                ) : (
                  <Link to={c.to} className={look}>
                    {inside}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {b?.requests?.open ? (
        <Link
          to="/privacy"
          className={cn(
            'flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm transition-colors hover:bg-accent',
            b.requests.late && 'border-destructive/40',
          )}
        >
          <ShieldCheck
            aria-hidden
            className={cn('size-5 shrink-0', b.requests.late ? 'text-destructive' : 'text-muted-foreground')}
          />
          <span>
            {b.requests.late
              ? t('dash_requests_late', { n: b.requests.late })
              : t('dash_requests_due', { date: timeAgo(b.requests.due!, locale) })}
          </span>
        </Link>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="grid min-w-0 gap-6">
          {edits ? (
            <Panel id="drafts" title={t('dash_drafts')} empty={[t('dash_drafts_none'), t('dash_drafts_empty')]}>
              {(b?.drafts.items ?? []).map((x) => (
                <Row
                  key={`${x.kind}:${x.ref}`}
                  to={editorOf(x)}
                  title={x.title || t('untitled')}
                  under={kindOf(x)}
                  end={timeAgo(x.at, locale)}
                  dot="bg-warning"
                />
              ))}
              {b && b.drafts.total > b.drafts.items.length ? (
                <More>{t('dash_more', { n: b.drafts.total - b.drafts.items.length })}</More>
              ) : null}
            </Panel>
          ) : null}
          {can(me, 'submissions') ? (
            <Panel title={t('recent_submissions')} empty={[t('none_yet'), t('dash_subs_empty')]}>
              {(s?.recentSubmissions ?? []).map((x) => (
                <Row
                  key={x.id}
                  to={`/submissions?open=${x.id}`}
                  title={submitterOf(x.data) || '—'}
                  under={formLabel(x.type)}
                  end={timeAgo(x.created_at, locale)}
                  dot={x.status === 'new' ? 'bg-primary' : 'bg-transparent'}
                  mark={x.status === 'new' ? t('status_new') : undefined}
                />
              ))}
            </Panel>
          ) : null}
        </div>
        <div className="grid min-w-0 gap-6">
          {languages.length ? (
            <section id="translate" className="scroll-mt-20">
              <h2 className="mb-2 text-sm font-medium">{t('dash_translate')}</h2>
              <div className="divide-y overflow-hidden rounded-xl border bg-card">
                {languages.map((l) => (
                  <div key={l.locale}>
                    <p className="flex items-baseline justify-between gap-3 px-4 pt-3 pb-1 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground" lang={l.locale}>
                        {languageOf(l.locale)}
                      </span>
                      {t('dash_contents', { n: l.missing + l.outdated })}
                    </p>
                    <ul className="pb-1.5">
                      {l.items.slice(0, 3).map((x) => (
                        <li key={`${x.kind}:${x.ref}`}>
                          <Link
                            to={editorOf({ ...x, ref: x.id ?? x.ref }, l.locale)}
                            className="flex items-center gap-3 px-4 py-1.5 text-sm transition-colors hover:bg-accent"
                          >
                            <span className="min-w-0 flex-1 truncate" dir="auto">
                              {x.title || t('untitled')}
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {x.kind === 'custom-page' ? t(x.missing ? 'tr_page_missing' : 'dash_review') : words(x)}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          {edits ? (
            <Panel title={t('dash_recent')} empty={[t('none_yet'), t('dash_pages_empty')]}>
              {(b?.recent ?? []).map((x) => (
                <Row
                  key={`${x.kind}:${x.ref}`}
                  to={editorOf(x)}
                  title={x.title || t('untitled')}
                  under={x.by ?? ''}
                  end={timeAgo(x.at, locale)}
                />
              ))}
            </Panel>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Panel({
  id,
  title,
  empty,
  children,
}: {
  id?: string;
  title: string;
  /** What to say, and what would put something here. */
  empty: [string, string];
  children: ReactNode;
}) {
  const some = Array.isArray(children) ? children.flat().some(Boolean) : !!children;
  return (
    <section id={id} className="min-w-0 scroll-mt-20">
      <h2 className="mb-2 text-sm font-medium">{title}</h2>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {some ? (
          children
        ) : (
          <li className="px-4 py-8 text-center">
            <p className="text-sm font-medium">{empty[0]}</p>
            <p className="mt-1 text-sm text-pretty text-muted-foreground">{empty[1]}</p>
          </li>
        )}
      </ul>
    </section>
  );
}

function Row({
  to,
  title,
  under,
  end,
  dot,
  mark,
}: {
  to: string;
  title: string;
  under: string;
  end: string;
  dot?: string;
  /** What the dot says, in words. */
  mark?: string;
}) {
  return (
    <li>
      <Link to={to} className="flex min-h-14 items-center gap-3 px-4 py-2 transition-colors hover:bg-accent">
        {dot ? <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', dot)} /> : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium" dir="auto">
            {title}
          </span>
          {under ? (
            <span className="block truncate text-xs text-muted-foreground">
              {under}
              {mark ? <span className="sr-only"> · {mark}</span> : null}
            </span>
          ) : null}
        </span>
        <time className="shrink-0 text-xs text-foreground-subtle">{end}</time>
      </Link>
    </li>
  );
}

const More = ({ children }: { children: ReactNode }) => (
  <li className="px-4 py-2 text-xs text-muted-foreground">{children}</li>
);

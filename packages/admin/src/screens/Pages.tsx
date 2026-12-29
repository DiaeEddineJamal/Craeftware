/*
 * The pages: one list of the site's own (grouped as the site defines them) and of those built here,
 * and the editor of a page of the site. Built pages are edited in CustomPages.tsx.
 */
import {
  ArrowSquareOut,
  Copy,
  DotsThree,
  FileMagnifyingGlass,
  MagnifyingGlass,
  Plus,
  SquaresFour,
  Trash,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, ApiError } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { PageActions, useCrumbs } from '@/app/crumbs';
import { siteHref } from '@/app/format';
import { FilterChips, type Chip } from '@/editor/FilterChips';
import { EditorSkeleton, ListSkeleton, LoadError } from '@/editor/skeletons';
import { StatusBadge, useWhen, type DocStatus } from '@/editor/status';
import { LanguageMarks, stateOf, useTranslations, type LanguageCount } from '@/editor/translations';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@craeftware/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@craeftware/ui/dropdown-menu';
import { EmptyState } from '@craeftware/ui/empty-state';
import { Input } from '@craeftware/ui/input';
import { cn } from '@craeftware/ui/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@craeftware/ui/select';
import { toast } from '@craeftware/ui/toast';
import { NewPageDialog, type BuiltRow } from './CustomPages';
import { DocEditor } from './DocEditor';
import { NotFound } from './Soon';

type PageRow = DocStatus & {
  slug: string;
  label: string;
  route: string;
  group?: string;
  sections: number;
  blocks: boolean;
};

/** A page of the list, whether the site has it or it was built here. */
type Listed = {
  key: string;
  title: string;
  route: string;
  heading: string;
  status: DocStatus;
  languages: Record<string, LanguageCount> | undefined;
  /** Where it is edited, in a language. */
  to(code: string): string;
  viewRoute: string | null;
  /** The site's own page, which can have blocks added. */
  site?: PageRow;
  /** Its language versions, the one that stands for it first. */
  built?: BuiltRow[];
};

/**
 * One state for the versions of a built page: one language online and another not, or changed, is
 * work waiting to be published.
 */
export function groupStatus(versions: { status: DocStatus }[]): DocStatus {
  const all = versions.map((v) => v.status);
  const last = all.reduce((a, s) => ((s.updatedAt ?? '') > (a.updatedAt ?? '') ? s : a));
  return {
    state: all.every((s) => s.state === all[0]!.state)
      ? all[0]!.state
      : all.some((s) => s.state === 'published' || s.state === 'changed')
        ? 'changed'
        : 'draft',
    updatedAt: last.updatedAt,
    updatedBy: last.updatedBy,
    publishedAt: all.find((s) => s.publishedAt)?.publishedAt ?? null,
  };
}

type Filter = 'all' | 'published' | 'changed' | 'draft' | 'translate';
type Origin = 'all' | 'site' | 'built';
const COLUMNS = 'sm:grid-cols-[minmax(0,1fr)_12rem_4.25rem]';
const COLUMNS_WIDE = {
  one: `${COLUMNS} lg:grid-cols-[minmax(0,1fr)_12rem_11rem_4.25rem]`,
  many: `${COLUMNS} lg:grid-cols-[minmax(0,1fr)_12rem_var(--langs)_11rem_4.25rem]`,
};

export function PagesList() {
  const { t } = useI18n();
  const { data: schema } = useSchema();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [origin, setOrigin] = useState<Origin>('all');
  // the dashboard's shortcut opens the form
  const [params, setParams] = useSearchParams();
  const creating = params.has('new');
  const setCreating = (open: boolean) => setParams(open ? { new: '' } : {}, { replace: true });
  const [toDelete, setToDelete] = useState<Listed | null>(null);
  const site = useQuery({ queryKey: ['pages'], queryFn: () => api<PageRow[]>('/api/admin/pages') });
  const built = useQuery({
    queryKey: ['custom-pages'],
    queryFn: () => api<BuiltRow[]>('/api/admin/custom-pages'),
  });
  const siteLanguages = useTranslations('page');
  const builtLanguages = useTranslations('custom-page');
  useCrumbs([{ label: t('nav_pages') }]);

  const all = useMemo<Listed[]>(() => {
    if (!schema || !site.data || !built.data) return [];
    const { defaultLocale, locales } = schema;
    const groups = new Map<string, BuiltRow[]>();
    for (const p of built.data) groups.set(p.translationGroup, [...(groups.get(p.translationGroup) ?? []), p]);
    return [
      ...site.data.map((p) => ({
        key: p.slug,
        title: p.label,
        route: p.route,
        heading: p.group ?? '',
        status: p,
        languages: siteLanguages?.get(p.slug),
        to: (code: string) => `/pages/${p.slug}${code === defaultLocale ? '' : `?lang=${code}`}`,
        viewRoute: p.route,
        site: p,
      })),
      ...[...groups].map(([key, list]) => {
        const versions = [...list].sort(
          (a, b) => Number(b.locale === defaultLocale) - Number(a.locale === defaultLocale),
        );
        const main = versions[0]!;
        return {
          key,
          title: main.title,
          route: main.route,
          heading: t('nav_custom_pages'),
          status: groupStatus(versions),
          languages: Object.fromEntries(
            locales.map((l) => [
              l.code,
              {
                missing: versions.some((v) => v.locale === l.code) ? 0 : 1,
                outdated: builtLanguages?.get(key)?.[l.code]?.outdated ?? 0,
              },
            ]),
          ),
          // a language it doesn't have yet is made from its editor
          to: (code: string) => `/custom-pages/${(versions.find((v) => v.locale === code) ?? main).id}`,
          viewRoute: versions.find((v) => v.liveRoute)?.liveRoute ?? null,
          built: versions,
        };
      }),
    ];
  }, [schema, site.data, built.data, siteLanguages, builtLanguages, t]);

  if (!schema || site.isPending || built.isPending) return <ListSkeleton />;
  if (site.isError) return <LoadError error={site.error} retry={() => void site.refetch()} />;
  if (built.isError) return <LoadError error={built.error} retry={() => void built.refetch()} />;

  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const is = (p: Listed, f: Filter) => {
    if (f === 'all') return true;
    if (f === 'translate') return Object.values(p.languages ?? {}).some((c) => stateOf(c) !== 'complete');
    return f === 'draft' ? p.status.state === 'draft' || p.status.state === 'offline' : p.status.state === f;
  };
  const from = all.filter((p) => origin === 'all' || (origin === 'built') === !!p.built);
  const count = (f: Filter) => from.filter((p) => is(p, f)).length;
  const list = from.filter(
    (p) =>
      is(p, filter) &&
      (!q ||
        norm([p.title, p.route, ...(p.built ?? []).flatMap((v) => [v.title, v.route])].join(' ')).includes(norm(q))),
  );
  const headings = [...new Set(list.map((p) => p.heading))];
  const chips: Chip<Filter>[] = [
    { value: 'all', label: t('all'), n: count('all') },
    { value: 'published', label: t('state_published'), n: count('published'), dot: 'bg-success' },
    // only when there are some: most days there are none
    ...(
      [
        { value: 'changed', label: t('state_changed'), n: count('changed'), dot: 'bg-warning' },
        { value: 'draft', label: t('draft'), n: count('draft'), dot: 'border border-foreground-subtle' },
        { value: 'translate', label: t('tr_todo'), n: count('translate') },
      ] as const
    ).filter((c) => c.n || filter === c.value),
  ];
  const many = schema.locales.length > 1;
  const columns = many ? COLUMNS_WIDE.many : COLUMNS_WIDE.one;
  const clear = () => {
    setQ('');
    setFilter('all');
    setOrigin('all');
  };
  const refresh = () => {
    for (const key of ['custom-pages', 'translations', 'bin', 'links', 'stats'])
      void qc.invalidateQueries({ queryKey: [key] });
  };
  const failed = (e: unknown) => void toast.error(e instanceof ApiError && e.message ? e.message : t('error_network'));

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">
      <PageActions>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus data-icon="inline-start" />
          {t('new_page')}
        </Button>
      </PageActions>
      <section
        className="overflow-hidden rounded-xl border bg-card"
        style={{ '--langs': `${schema.locales.length * 2.9}rem` } as React.CSSProperties}
      >
        <div className="flex flex-wrap items-center gap-x-1 gap-y-2 border-b px-2 py-2">
          <FilterChips label={t('status')} chips={chips} value={filter} onChange={setFilter} />
          <div className="ms-auto flex w-full items-center gap-2 sm:w-auto">
            {site.data.length && built.data.length ? (
              <Select value={origin} onValueChange={(v) => setOrigin(v as Origin)}>
                <SelectTrigger aria-label={t('pages_all')} className="w-40 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('pages_all')}</SelectItem>
                  <SelectItem value="site">{t('pages_site')}</SelectItem>
                  <SelectItem value="built">{t('nav_custom_pages')}</SelectItem>
                </SelectContent>
              </Select>
            ) : null}
            <Input
              icon={<MagnifyingGlass />}
              className="h-7 w-full sm:w-56"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('filter')}
              aria-label={t('filter')}
            />
          </div>
        </div>
        <div
          aria-hidden
          className={cn(
            'hidden items-center gap-3 border-b px-4 py-1.5 text-[11px] text-foreground-subtle sm:grid',
            columns,
          )}
        >
          <span>{t('col_title')}</span>
          <span>{t('status')}</span>
          {many ? <span className="hidden ps-1.5 lg:block">{t('col_languages')}</span> : null}
          <span className="hidden lg:block">{t('col_updated')}</span>
          <span />
        </div>
        {list.length ? null : (
          <EmptyState
            icon={<FileMagnifyingGlass />}
            title={t('no_match')}
            action={
              <Button size="sm" variant="outline" onClick={clear}>
                {t('no_match_clear')}
              </Button>
            }
          />
        )}
        {headings.map((h, i) => (
          <div key={h || '_'} className={i ? 'border-t' : undefined}>
            {h ? (
              <h2 className="border-b bg-muted/40 px-4 py-1.5 text-xs font-medium text-muted-foreground">{h}</h2>
            ) : null}
            <ul className="divide-y">
              {list
                .filter((p) => p.heading === h)
                .map((p) => (
                  <PageItem
                    key={p.key}
                    page={p}
                    schema={schema}
                    columns={columns}
                    onDelete={() => setToDelete(p)}
                    onDuplicate={() =>
                      void api<{ id: number }>(`/api/admin/custom-pages/${p.built![0]!.id}/duplicate`, {
                        method: 'POST',
                      }).then((copy) => {
                        toast.success(t('duplicated'));
                        refresh();
                        navigate(`/custom-pages/${copy.id}`);
                      }, failed)
                    }
                  />
                ))}
            </ul>
          </div>
        ))}
        <p className="border-t px-4 py-2 text-[11px] text-foreground-subtle">{t('pages_count', { n: list.length })}</p>
      </section>
      <NewPageDialog
        schema={schema}
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          refresh();
          navigate(`/custom-pages/${id}`);
        }}
      />
      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('delete_title', { name: toDelete?.title ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {(toDelete?.built?.length ?? 0) > 1
                ? t('delete_page_text', {
                    languages: toDelete!
                      .built!.map((v) => schema.locales.find((l) => l.code === v.locale)?.label ?? v.locale)
                      .join(t('comma')),
                  })
                : t('delete_text')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                try {
                  for (const v of toDelete!.built!) await api(`/api/admin/custom-pages/${v.id}`, { method: 'DELETE' });
                  toast.success(t('moved_to_bin'));
                } catch (e) {
                  failed(e);
                }
                refresh();
              }}
            >
              {t('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function PageItem({
  page: p,
  schema,
  columns,
  onDuplicate,
  onDelete,
}: {
  page: Listed;
  schema: AdminSchema;
  columns: string;
  onDuplicate(): void;
  onDelete(): void;
}) {
  const { t } = useI18n();
  const when = useWhen();
  const view = schema.siteUrl && p.viewRoute ? siteHref(schema.siteUrl, p.viewRoute) : null;
  return (
    <li
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 transition-colors duration-100 hover:bg-accent/40',
        columns,
      )}
    >
      <Link to={p.to(p.built?.[0]?.locale ?? schema.defaultLocale)} className="min-w-0">
        <span className="block truncate text-sm font-medium" dir="auto">
          {p.title}
        </span>
        <span className="block text-xs text-pretty text-muted-foreground sm:truncate">
          <bdi dir="ltr">{p.route}</bdi>
          {p.status.updatedAt ? <span className="lg:hidden"> · {when(p.status)}</span> : null}
        </span>
      </Link>
      <StatusBadge status={p.status} always={!!p.site} className="order-last col-span-full sm:order-none sm:col-auto" />
      <LanguageMarks
        schema={schema}
        name={p.title}
        counts={p.languages}
        to={p.to}
        whole={!!p.built}
        className="order-last col-span-full -ms-1.5 lg:order-none lg:col-auto lg:ms-0"
      />
      <span className="hidden min-w-0 truncate text-xs text-foreground-subtle lg:block" title={when(p.status)}>
        {when(p.status)}
      </span>
      <span className="flex items-center justify-end gap-1">
        {p.site?.blocks ? (
          <Button variant="ghost" size="icon-sm" asChild>
            <Link
              to={`/pages/${p.site.slug}/blocks`}
              aria-label={t('blocks_of', { name: p.title })}
              title={t('tab_blocks')}
            >
              <SquaresFour />
            </Link>
          </Button>
        ) : null}
        {p.built || view ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('actions_for', { name: p.title })}>
                <DotsThree weight="bold" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {view ? (
                <DropdownMenuItem onSelect={() => window.open(view, '_blank', 'noopener,noreferrer')}>
                  <ArrowSquareOut />
                  {t('view_on_site')}
                </DropdownMenuItem>
              ) : null}
              {p.built ? (
                <>
                  <DropdownMenuItem onSelect={onDuplicate}>
                    <Copy />
                    {t('duplicate')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                    <Trash />
                    {t('delete')}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </span>
    </li>
  );
}

export function PageEditor() {
  const { slug = '' } = useParams();
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const def = schema?.pages.find((p) => p.slug === slug);
  useCrumbs(def ? [{ label: t('nav_pages'), to: '/pages' }, { label: label(def.label) }] : []);
  if (!schema) return <EditorSkeleton />;
  if (!def) return <NotFound />;
  return (
    <DocEditor
      key={slug}
      title={label(def.label)}
      header={
        <span className="flex items-center gap-2 text-xs text-foreground-subtle">
          {t('page_address')}
          <code
            className="rounded-sm border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
            dir="ltr"
          >
            {def.route}
          </code>
        </span>
      }
      sectioned
      sections={def.sections}
      seoFields={schema.builder.seoFields}
      path={`/api/admin/pages/${slug}`}
      history={{ kind: 'page', ref: slug }}
      canReset
      route={def.route}
      preview={{ kind: 'page', slug }}
      after={def.blocks === false ? undefined : (doc) => <BlocksCard slug={slug} count={doc.blocks ?? 0} />}
    />
  );
}

/** The way to the page's added blocks, said in words where one looks for more to edit. */
function BlocksCard({ slug, count }: { slug: string; count: number }) {
  const { t } = useI18n();
  return (
    <section className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card px-4 py-4">
      <SquaresFour aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="text-sm font-medium">
          {t('added_blocks')}
          {count ? <span className="font-normal text-muted-foreground"> · {t('blocks_n', { n: count })}</span> : null}
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('blocks_card_text')}</p>
      </div>
      <Button variant="outline" asChild>
        <Link to={`/pages/${slug}/blocks`}>{t('blocks_edit')}</Link>
      </Button>
    </section>
  );
}

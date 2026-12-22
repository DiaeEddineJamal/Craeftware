/* The site's pages: the list (grouped as the site defines them) and each page's editor. */
import { ArrowSquareOut, FileMagnifyingGlass, MagnifyingGlass, SquaresFour } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '@/api/client';
import { useSchema } from '@/api/schema';
import { useCrumbs } from '@/app/crumbs';
import { siteHref } from '@/app/format';
import { EditorSkeleton, ListSkeleton, LoadError } from '@/editor/skeletons';
import { StatusBadge, useWhen, type DocStatus } from '@/editor/status';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@frescokit/ui/button';
import { EmptyState } from '@frescokit/ui/empty-state';
import { Input } from '@frescokit/ui/input';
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

export function PagesList() {
  const { t } = useI18n();
  const { data: schema } = useSchema();
  const when = useWhen();
  const [q, setQ] = useState('');
  const rows = useQuery({ queryKey: ['pages'], queryFn: () => api<PageRow[]>('/api/admin/pages') });
  useCrumbs([{ label: t('nav_pages') }]);
  if (rows.isPending) return <ListSkeleton />;
  if (rows.isError) return <LoadError error={rows.error} retry={() => void rows.refetch()} />;
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const list = rows.data.filter((p) => !q || norm(`${p.label} ${p.route}`).includes(norm(q)));
  const groups = [...new Set(list.map((p) => p.group ?? ''))];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-wrap items-end gap-3">
        <p className="me-auto text-sm text-muted-foreground">{t('pages_lead')}</p>
        <Input
          icon={<MagnifyingGlass />}
          className="w-full sm:w-64"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('filter')}
          aria-label={t('filter')}
        />
      </div>
      {list.length ? null : (
        <EmptyState
          icon={<FileMagnifyingGlass />}
          title={t('no_match')}
          action={
            <Button size="sm" variant="outline" onClick={() => setQ('')}>
              {t('no_match_clear')}
            </Button>
          }
        />
      )}
      {groups.map((g) => (
        <section key={g || '_'}>
          {g ? <h2 className="mb-2 text-xs font-medium text-muted-foreground">{g}</h2> : null}
          <ul className="divide-y rounded-xl border bg-card">
            {list
              .filter((p) => (p.group ?? '') === g)
              .map((p) => (
                <li
                  key={p.slug}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 transition-colors duration-100 hover:bg-accent/40"
                >
                  <Link to={`/pages/${p.slug}`} className="min-w-0 flex-1 basis-40">
                    <span className="block truncate font-medium">{p.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      <bdi dir="ltr">{p.route}</bdi>
                      {p.updatedAt ? <span className="hidden md:inline"> · {when(p)}</span> : null}
                    </span>
                  </Link>
                  <StatusBadge status={p} always className="order-last basis-full sm:order-none sm:basis-auto" />
                  <span className="flex shrink-0 items-center gap-1">
                    {p.blocks ? (
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`/pages/${p.slug}/blocks`} aria-label={t('blocks_of', { name: p.label })}>
                          <SquaresFour data-icon="inline-start" />
                          {t('tab_blocks')}
                        </Link>
                      </Button>
                    ) : null}
                    {schema?.siteUrl ? (
                      <Button variant="ghost" size="icon-sm" asChild>
                        <a
                          href={siteHref(schema.siteUrl, p.route)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`${t('view_on_site')} : ${p.label}`}
                          title={t('view_on_site')}
                        >
                          <ArrowSquareOut />
                        </a>
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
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

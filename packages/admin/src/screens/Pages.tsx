/* The site's pages: the list (grouped as the site defines them) and each page's editor. */
import { ArrowSquareOut, MagnifyingGlass, PuzzlePiece } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '@/api/client';
import { useSchema } from '@/api/schema';
import { useCrumbs } from '@/app/crumbs';
import { timeAgo } from '@/app/format';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@/ui/base/button';
import { Input } from '@/ui/base/input';
import { Loader } from '@/ui/loader';
import { DocEditor } from './DocEditor';
import { NotFound } from './Soon';

type PageRow = {
  slug: string;
  label: string;
  route: string;
  group?: string;
  sections: number;
  blocks: boolean;
  updatedAt?: string;
  updatedBy?: string;
};

export function PagesList() {
  const { t, locale } = useI18n();
  const { data: schema } = useSchema();
  const [q, setQ] = useState('');
  const rows = useQuery({ queryKey: ['pages'], queryFn: () => api<PageRow[]>('/api/admin/pages') });
  useCrumbs([{ label: t('nav_pages') }]);
  if (rows.isPending) return <Loader className="flex-1" />;
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const list = (rows.data ?? []).filter((p) => !q || norm(`${p.label} ${p.route}`).includes(norm(q)));
  const groups = [...new Set(list.map((p) => p.group ?? ''))];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="me-auto">
          <h1 className="text-xl font-semibold tracking-tight">{t('nav_pages')}</h1>
          <p className="mt-1 text-muted-foreground">{t('pages_lead')}</p>
        </div>
        <div className="relative w-full sm:w-64">
          <MagnifyingGlass className="pointer-events-none absolute inset-y-0 start-2.5 my-auto text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('filter')}
            className="ps-8"
            aria-label={t('filter')}
          />
        </div>
      </div>
      {groups.map((g) => (
        <section key={g || '_'}>
          {g ? <h2 className="mb-2 text-xs font-medium text-muted-foreground">{g}</h2> : null}
          <ul className="divide-y rounded-xl border">
            {list
              .filter((p) => (p.group ?? '') === g)
              .map((p) => (
                <li key={p.slug} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/50">
                  <Link to={`/pages/${p.slug}`} className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.label}</span>
                    <span className="block truncate text-xs text-muted-foreground" dir="ltr">
                      {p.route}
                    </span>
                  </Link>
                  <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                    {p.updatedAt
                      ? p.updatedBy
                        ? t('edited_by', { ago: timeAgo(p.updatedAt, locale), by: p.updatedBy })
                        : t('edited', { ago: timeAgo(p.updatedAt, locale) })
                      : t('design_content')}
                  </span>
                  {p.blocks ? (
                    <Button variant="ghost" size="icon-sm" asChild aria-label={t('nav_custom_pages')}>
                      <Link to={`/pages/${p.slug}/blocks`}>
                        <PuzzlePiece />
                      </Link>
                    </Button>
                  ) : null}
                  {schema?.siteUrl ? (
                    <Button variant="ghost" size="icon-sm" asChild aria-label={t('view_site')}>
                      <a href={schema.siteUrl.replace(/\/$/, '') + p.route} target="_blank" rel="noreferrer">
                        <ArrowSquareOut />
                      </a>
                    </Button>
                  ) : null}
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
  const draft = useCallback(
    async (locale: string, data: Record<string, any>, token: string) =>
      (
        await api<{ token: string }>(`/api/admin/pages/${slug}/draft?locale=${encodeURIComponent(locale)}`, {
          body: { data, token },
        })
      ).token,
    [slug],
  );
  if (!schema) return <Loader className="flex-1" />;
  if (!def) return <NotFound />;
  return (
    <DocEditor
      key={slug}
      title={label(def.label)}
      header={
        <span className="block truncate text-xs text-muted-foreground" dir="ltr">
          {def.route}
        </span>
      }
      sectioned
      sections={def.sections}
      seoFields={schema.builder.seoFields}
      path={`/api/admin/pages/${slug}`}
      history={{ kind: 'page', ref: slug }}
      canReset
      route={def.route}
      draft={draft}
    />
  );
}

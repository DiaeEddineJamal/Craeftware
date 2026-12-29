/*
 * Sections added to one of the site's own pages (BRIEF §3): under its header, after one of its
 * sections, or at its end, in one language (DECISIONS.md D12). They are part of the page: one
 * draft, published together. Edited on the live canvas inside the site when it speaks the preview
 * protocol, else on the outline.
 */
import { Info } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import type { CPSection } from '@craeftware/schema';
import { api } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useContentLocale, withLocale } from '@/app/contentLocale';
import { useCrumbs } from '@/app/crumbs';
import { siteHref } from '@/app/format';
import { Builder, useUndo } from '@/builder/Builder';
import type { Zone } from '@/builder/Inspector';
import { LiveCanvas } from '@/builder/LiveCanvas';
import type { Sel } from '@/builder/model';
import { EditorFrame } from '@/editor/EditorFrame';
import { HistorySheet } from '@/editor/History';
import { PreviewPane } from '@/editor/Preview';
import { EditorSkeleton, LoadError } from '@/editor/skeletons';
import type { DocStatus } from '@/editor/status';
import { useDraft, type Saved } from '@/editor/useDraft';
import { EditProvider } from '@/fields/context';
import { useI18n } from '@/i18n/i18n';
import { Segmented } from '@craeftware/ui/segmented';
import { NotFound } from './Soon';

type Blocks = { sections: CPSection[]; base: string; status: DocStatus; warnings?: string[] };
const savedOf = (b: Blocks): Saved<CPSection[]> => ({
  value: b.sections,
  base: b.base,
  status: b.status,
  warnings: b.warnings,
});

/** Whether this site answered the live canvas, remembered for this visit: the wait is not paid twice. */
const silentKey = (siteUrl: string) => `fk-no-canvas:${siteUrl}`;

export function PageBlocksEditor() {
  const { slug = '' } = useParams();
  const { data: schema } = useSchema();
  const { t, label } = useI18n();
  const def = schema?.pages.find((p) => p.slug === slug);
  useCrumbs(
    def
      ? [
          { label: t('nav_pages'), to: '/pages' },
          { label: label(def.label), to: `/pages/${slug}` },
          { label: t('added_blocks') },
        ]
      : [],
  );
  if (!schema) return <EditorSkeleton />;
  if (!def || def.blocks === false) return <NotFound />;
  return <Loaded schema={schema} slug={slug} />;
}

function Loaded({ schema, slug }: { schema: AdminSchema; slug: string }) {
  const [locale, setLocale] = useContentLocale(schema);
  const q = useQuery({
    queryKey: ['page-blocks', slug, locale.code],
    queryFn: () => api<Blocks>(withLocale(`/api/admin/page-blocks/${slug}`, locale.code)),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (q.isPending) return <EditorSkeleton />;
  if (q.isError) return <LoadError error={q.error} retry={() => void q.refetch()} />;
  return <Editor key={locale.code} schema={schema} slug={slug} data={q.data} setLocale={setLocale} locale={locale} />;
}

function Editor({
  schema,
  slug,
  data,
  locale,
  setLocale,
}: {
  schema: AdminSchema;
  slug: string;
  data: Blocks;
  locale: AdminSchema['locales'][number];
  setLocale(c: string): void;
}) {
  const { t, label } = useI18n();
  const qc = useQueryClient();
  const def = schema.pages.find((p) => p.slug === slug)!;
  const doc = useUndo<CPSection[]>(data.sections);
  const [sel, setSel] = useState<Sel>(null);
  const [history, setHistory] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  // the site's own page as the canvas needs a site that answers, and room for it
  const [canLive, setCanLive] = useState(
    () =>
      !!schema.siteUrl &&
      window.matchMedia('(min-width: 1024px)').matches &&
      !sessionStorage.getItem(silentKey(schema.siteUrl)),
  );
  const [fellBack, setFellBack] = useState(false);
  const [mode, setMode] = useState<'live' | 'outline'>('live');
  const [liveZones, setLiveZones] = useState<Zone[] | null>(null);
  // the page's spots: under its header, after each of its sections, at its end
  const zones: Zone[] = liveZones ?? [
    { id: 'top', label: t('zone_top') },
    ...def.sections.map((s) => ({ id: `after:${s.key}`, label: t('zone_after', { name: label(s.label) }) })),
    { id: 'bottom', label: t('zone_bottom') },
  ];

  const path = withLocale(`/api/admin/page-blocks/${slug}`, locale.code);
  const load = async () => savedOf(await api<Blocks>(path));
  /** Publishing and discarding are the page's: its texts and its blocks go together. */
  const page = async (action: string, blocksBase: string) => {
    await api(withLocale(`/api/admin/pages/${slug}/${action}`, locale.code), { body: { blocksBase } });
    return load();
  };
  const draft = useDraft<CPSection[]>({
    value: doc.value,
    initial: savedOf(data),
    replace: doc.swap,
    requests: {
      save: async (sections, base) => savedOf(await api<Blocks>(path, { method: 'PUT', body: { sections, base } })),
      publish: (base) => page('publish', base),
      discard: (base) => page('discard', base),
      load,
    },
    onSaved: () => {
      for (const key of ['pages', 'translations', 'stats', 'revisions']) void qc.invalidateQueries({ queryKey: [key] });
    },
  });
  const live = canLive && mode === 'live';
  const route = def.route.split('?')[0]!;
  const online = schema.siteUrl ? siteHref(schema.siteUrl, route) : null;

  return (
    <EditProvider value={{ locale, defaultLocale: locale.code, localizeByDefault: false }}>
      <EditorFrame
        draft={draft}
        name={label(def.label)}
        named={{}}
        always
        languages={{ locales: schema.locales, value: locale.code, onChange: setLocale }}
        end={
          canLive ? (
            <Segmented
              label={t('added_blocks')}
              value={mode}
              onChange={(v) => setMode(v as typeof mode)}
              className="shrink-0 flex-nowrap"
              options={[
                { value: 'live', label: t('live_canvas') },
                { value: 'outline', label: t('outline') },
              ]}
            />
          ) : undefined
        }
        // the live canvas is the page itself: a preview of it would show the same
        preview={live ? undefined : { open: previewing, toggle: () => setPreviewing((p) => !p) }}
        viewUrl={online}
        onHistory={() => setHistory(true)}
        discardText={t('discard_page_text')}
      />
      <Builder
        sections={doc.value}
        setSections={(next, key) => doc.set((s) => next(s), key)}
        sel={sel}
        setSel={setSel}
        undo={doc}
        zones={zones}
        notice={
          fellBack ? (
            <p role="status" className="mb-3 flex gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {t('canvas_fallback')}
            </p>
          ) : live ? undefined : (
            <p className="mb-3 text-sm text-muted-foreground">{t('page_blocks_lead')}</p>
          )
        }
        canvas={
          live
            ? (actions) => (
                <LiveCanvas
                  siteUrl={schema.siteUrl!}
                  route={route}
                  locale={locale.code}
                  sections={doc.value}
                  sel={sel}
                  setSel={setSel}
                  actions={actions}
                  undo={doc}
                  onSave={() => void draft.save()}
                  onZones={setLiveZones}
                  onEdit={(next, key) => doc.set(next, key)}
                  onSilent={() => {
                    sessionStorage.setItem(silentKey(schema.siteUrl!), '1');
                    setCanLive(false);
                    setFellBack(true);
                  }}
                />
              )
            : undefined
        }
      />
      <PreviewPane
        open={previewing}
        split={false}
        body={{ kind: 'page', slug, locale: locale.code, sections: doc.value }}
        onlineUrl={online}
        onClose={() => setPreviewing(false)}
      />
      <HistorySheet
        open={history}
        onOpenChange={setHistory}
        kind="page-blocks"
        refId={slug}
        locale={locale.code}
        named={{}}
        dirty={draft.dirty}
        onLoad={(v) => doc.set((v.data as { sections?: CPSection[] }).sections ?? [])}
      />
    </EditProvider>
  );
}

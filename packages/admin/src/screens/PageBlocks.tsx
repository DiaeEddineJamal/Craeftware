/*
 * Sections added to one of the site's own pages (BRIEF §3): under its header, after one of its
 * sections, or at its end, in one language (DECISIONS.md D12). Edited on the live canvas inside the
 * site when it speaks the preview protocol, else on the outline.
 */
import { ClockCounterClockwise, WarningCircle } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import { toast } from '@frescokit/ui/toast';
import type { CPSection } from '@frescokit/schema';
import { api, ApiError } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useContentLocale, withLocale } from '@/app/contentLocale';
import { useCrumbs } from '@/app/crumbs';
import { Builder, useUndo } from '@/builder/Builder';
import type { Zone } from '@/builder/Inspector';
import { LiveCanvas } from '@/builder/LiveCanvas';
import type { Sel } from '@/builder/model';
import { EditProvider } from '@/fields/context';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@frescokit/ui/button';
import { Segmented } from '@frescokit/ui/segmented';
import { Loader } from '@frescokit/ui/loader';
import { HistorySheet, LanguageTabs, UnsavedGuard, useSaveShortcut } from './editing';
import { NotFound } from './Soon';

type Blocks = { slug: string; locale: string; label: string; route: string; sections: CPSection[] };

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
  if (!schema) return <Loader className="flex-1" />;
  if (!def || def.blocks === false) return <NotFound />;
  return <Loaded schema={schema} slug={slug} />;
}

function Loaded({ schema, slug }: { schema: AdminSchema; slug: string }) {
  const [locale, setLocale] = useContentLocale(schema);
  const path = `/api/admin/page-blocks/${slug}`;
  const q = useQuery({
    queryKey: ['page-blocks', slug, locale.code],
    queryFn: () => api<Blocks>(withLocale(path, locale.code)),
  });
  const { t } = useI18n();
  if (q.isPending) return <Loader className="flex-1" />;
  if (q.isError || !q.data) return <p className="p-6 text-destructive">{t('error_network')}</p>;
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
  const path = `/api/admin/page-blocks/${slug}`;
  const doc = useUndo<CPSection[]>(data.sections);
  const [base, setBase] = useState(() => JSON.stringify(data.sections));
  const [sel, setSel] = useState<Sel>(null);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const live = !!schema.siteUrl;
  const [mode, setMode] = useState<'live' | 'outline'>(live ? 'live' : 'outline');
  const [liveZones, setLiveZones] = useState<Zone[] | null>(null);
  const dirty = JSON.stringify(doc.value) !== base;
  // the page's spots: under its header, after each of its sections, at its end
  const zones: Zone[] = liveZones ?? [
    { id: 'top', label: t('zone_top') },
    ...def.sections.map((s) => ({ id: `after:${s.key}`, label: t('zone_after', { name: label(s.label) }) })),
    { id: 'bottom', label: t('zone_bottom') },
  ];

  const save = async () => {
    if (saving || !dirty) return;
    setSaving(true);
    try {
      const out = await api<Blocks & { warnings?: string[] }>(withLocale(path, locale.code), {
        method: 'PUT',
        body: { sections: doc.value },
      });
      setBase(JSON.stringify(doc.value));
      setWarnings(out.warnings ?? []);
      void qc.invalidateQueries({ queryKey: ['doc', `/api/admin/pages/${slug}`] });
      toast.success(t('saved'));
    } catch (e) {
      toast.error(e instanceof ApiError && e.message ? e.message : t('error_network'));
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut(save);

  return (
    <EditProvider
      value={{
        locale,
        defaultLocale: locale.code,
        localizeByDefault: false,
        routes: schema.pages.map((p) => ({ href: p.route, label: label(p.label) })),
      }}
    >
      <div className="sticky top-12 z-[5] flex flex-wrap items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur">
        <div className="me-auto min-w-0">
          <h1 className="truncate font-semibold">
            {label(def.label)} · {t('added_blocks')}
          </h1>
          <p className="truncate text-xs text-muted-foreground">{t('page_blocks_lead')}</p>
        </div>
        <LanguageTabs locales={schema.locales} value={locale.code} onChange={setLocale} />
        {live ? (
          <Segmented
            label={t('live_canvas')}
            value={mode}
            onChange={(v) => setMode(v as typeof mode)}
            options={[
              { value: 'live', label: t('live_canvas') },
              { value: 'outline', label: t('outline') },
            ]}
          />
        ) : null}
        <Button variant="ghost" size="sm" onClick={() => setHistory(true)}>
          <ClockCounterClockwise data-icon="inline-start" />
          <span className="hidden xl:inline">{t('history')}</span>
        </Button>
        <Button onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? t('saving') : dirty ? t('save') : t('saved')}
        </Button>
      </div>
      {warnings.length ? (
        <div className="flex gap-2 border-b bg-warning/10 px-4 py-2 text-sm">
          <WarningCircle className="mt-0.5 shrink-0 text-warning" />
          <ul className="list-disc ps-4">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <Builder
        sections={doc.value}
        setSections={(next, key) => doc.set((s) => next(s), key)}
        sel={sel}
        setSel={setSel}
        undo={doc}
        zones={zones}
        canvas={
          live && mode === 'live'
            ? (actions) => (
                <LiveCanvas
                  siteUrl={schema.siteUrl!}
                  route={def.route.split('?')[0]!}
                  sections={doc.value}
                  sel={sel}
                  setSel={setSel}
                  actions={actions}
                  undo={doc}
                  onSave={save}
                  onZones={setLiveZones}
                  onEdit={(next, key) => doc.set(next, key)}
                />
              )
            : undefined
        }
      />
      <UnsavedGuard dirty={dirty} />
      <HistorySheet
        open={history}
        onOpenChange={setHistory}
        kind="page-blocks"
        refId={slug}
        locale={locale.code}
        onLoad={(d) => {
          const list = (d as { sections?: CPSection[] }).sections ?? (Array.isArray(d) ? (d as CPSection[]) : null);
          if (list) doc.set(list);
          setHistory(false);
          toast(t('version_loaded'));
        }}
      />
    </EditProvider>
  );
}

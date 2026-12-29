/*
 * Editing one document (a page, a settings group) in one language at a time (DECISIONS.md D17):
 * sections with a menu, hide or show a section, a draft that goes online on Publish, versions, and
 * the site's own page beside the form as it is typed.
 */
import { CaretDown, Eye, EyeSlash } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { untranslated, type Field, type Label } from '@craeftware/schema';
import { api, ApiError } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useContentLocale, withLocale } from '@/app/contentLocale';
import { siteHref } from '@/app/format';
import { EditorFrame } from '@/editor/EditorFrame';
import { HistorySheet } from '@/editor/History';
import { PreviewPane, useWide } from '@/editor/Preview';
import { EditorSkeleton, LoadError } from '@/editor/skeletons';
import type { DocStatus } from '@/editor/status';
import { countsOf, TranslationBar, useTranslation, type DocRef } from '@/editor/translations';
import { useDraft, type Saved } from '@/editor/useDraft';
import { EditProvider, type EditContext } from '@/fields/context';
import { FieldsForm } from '@/fields/FieldsForm';
import { FieldPath, RevealProvider, useRevealInside, type Reveal } from '@/fields/reveal';
import { useI18n } from '@/i18n/i18n';
import { Switch } from '@craeftware/ui/switch';
import { HookRail } from '@craeftware/ui/rare/hook-rail';
import { toast } from '@craeftware/ui/toast';
import { cn } from '@craeftware/ui/lib/utils';

export type DocSection = { key: string; label: Label; description?: Label; fields: Field[] };
export type Doc = { data: Record<string, any>; seo?: Record<string, any> };
/** A document as the API answers it. */
export type DocOut = Doc & { base: string; status: DocStatus; blocks?: number; warnings?: string[] };

export type DocEditorProps = {
  title: string;
  /** Pages keep each section as a group in the data, which can be hidden; settings are flat. */
  sectioned: boolean;
  sections: DocSection[];
  seoFields?: Field[];
  /** The API path of the document; `?locale=` is added. */
  path: string;
  history: { kind: 'page' | 'settings'; ref: string };
  canReset?: boolean;
  /** The page's address on the site; settings show on every page. */
  route?: string;
  /** What POST /api/admin/preview needs to know the document by. */
  preview: Record<string, unknown>;
  header?: ReactNode;
  /** What follows the sections, given the document (a page's added blocks). */
  after?: (doc: DocOut) => ReactNode;
};

const HIDDEN = '_hidden';
const docOf = (d: Doc): Doc => ({ data: d.data ?? {}, ...(d.seo ? { seo: d.seo } : {}) });
const savedOf = (d: DocOut): Saved<Doc> => ({
  value: docOf(d),
  base: d.base,
  status: d.status,
  warnings: d.warnings,
});

export function DocEditor(props: DocEditorProps) {
  const { data: schema } = useSchema();
  if (!schema) return <EditorSkeleton />;
  return <Loaded {...props} schema={schema} />;
}

function Loaded(props: DocEditorProps & { schema: AdminSchema }) {
  const { schema, path } = props;
  const [locale, setLocale] = useContentLocale(schema);
  // read once each time it is opened: an editor never swaps what is typed for a newer answer
  const doc = useQuery({
    queryKey: ['doc', path, locale.code],
    queryFn: () => api<DocOut>(withLocale(path, locale.code)),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (doc.isPending) return <EditorSkeleton />;
  if (doc.isError) return <LoadError error={doc.error} retry={() => void doc.refetch()} />;
  return <Editor key={locale.code} {...props} doc={doc.data} locale={locale} setLocale={setLocale} />;
}

function Editor({
  schema,
  doc,
  locale,
  setLocale,
  title,
  sectioned,
  sections,
  seoFields,
  path,
  history,
  canReset,
  route,
  preview,
  header,
  after,
}: DocEditorProps & {
  schema: AdminSchema;
  doc: DocOut;
  locale: AdminSchema['locales'][number];
  setLocale(code: string): void;
}) {
  const { t, label } = useI18n();
  const qc = useQueryClient();
  const isDefault = locale.code === schema.defaultLocale;
  const hints = useQuery({
    queryKey: ['doc-hint', path],
    queryFn: () => api<Doc>(withLocale(path, schema.defaultLocale)),
    enabled: !isDefault,
  });
  const [value, setValue] = useState<Doc>(() => docOf(doc));
  const [showHistory, setShowHistory] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const wide = useWide();
  const navigate = useNavigate();
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const translation: DocRef = { kind: history.kind, ref: history.ref };
  const states = countsOf(useTranslation(translation));

  const post = async (action: string, base: string) =>
    savedOf(await api<DocOut>(withLocale(`${path}/${action}`, locale.code), { body: { base } }));
  const draft = useDraft<Doc>({
    value,
    initial: savedOf(doc),
    replace: setValue,
    requests: {
      save: async (v, base) =>
        savedOf(await api<DocOut>(withLocale(path, locale.code), { method: 'PUT', body: { ...v, base } })),
      publish: (base) => post('publish', base),
      discard: (base) => post('discard', base),
      load: async () => savedOf(await api<DocOut>(withLocale(path, locale.code))),
    },
    onSaved: () => {
      for (const key of ['doc-hint', 'pages', 'translations', 'stats', 'revisions', 'links', 'targets'])
        void qc.invalidateQueries({ queryKey: [key] });
    },
  });

  const ctx = useMemo<EditContext>(
    () => ({ locale, defaultLocale: schema.defaultLocale, localizeByDefault: schema.localizeByDefault }),
    [locale, schema],
  );
  const data = value.data;
  const hint = isDefault ? undefined : hints.data;
  const setSection = (key: string, v: any) => setValue((d) => ({ ...d, data: { ...d.data, [key]: v } }));
  const allSections = useMemo<(DocSection & { seo?: boolean })[]>(
    () => [
      ...sections,
      ...(seoFields?.length ? [{ key: '__seo', label: t('seo'), fields: seoFields, seo: true }] : []),
    ],
    [sections, seoFields, t],
  );
  /** What the form leaves empty and the default language fills, as it stands now. */
  const missing = useMemo(() => {
    if (!hint) return undefined;
    const parts = allSections.map((s) =>
      s.seo
        ? untranslated(s.fields, hint.seo, value.seo, ctx).map((p) => `__seo.${p}`)
        : sectioned
          ? untranslated(s.fields, hint.data?.[s.key], { ...data[s.key], [HIDDEN]: false }, ctx).map(
              (p) => `${s.key}.${p}`,
            )
          : untranslated(s.fields, hint.data, data, ctx),
    );
    return parts.flat();
  }, [hint, allSections, sectioned, data, value.seo, ctx]);
  const named = sectioned ? { sections } : { fields: sections.flatMap((s) => s.fields) };
  const split = previewing && wide;
  const online = schema.siteUrl ? siteHref(schema.siteUrl, route ?? '/') : null;

  return (
    <EditProvider value={ctx}>
      <EditorFrame
        draft={draft}
        name={title}
        named={named}
        always
        languages={{ locales: schema.locales, value: locale.code, onChange: setLocale, states }}
        preview={{ open: previewing, toggle: () => setPreviewing((p) => !p) }}
        viewUrl={online}
        onHistory={() => setShowHistory(true)}
        discardText={sectioned ? t('discard_page_text') : undefined}
        onReset={
          canReset
            ? () =>
                void api<DocOut>(withLocale(`${path}/reset`, locale.code), {
                  method: 'POST',
                  body: { base: draft.base },
                }).then(
                  (out) => {
                    draft.adopt(savedOf(out));
                    toast.success(t('reset_draft_done'));
                  },
                  (e) => toast.error(e instanceof ApiError && e.message ? e.message : t('error_network')),
                )
            : undefined
        }
      />
      <div className="flex flex-1 items-start">
        <div className={cn('min-w-0 flex-1 pb-28 md:pb-6', split && 'w-1/2')}>
          <div className="mx-auto flex w-full max-w-5xl gap-8 px-4 py-5 md:px-6 md:py-6">
            {/* the rail needs its own room: it leaves with the preview open, the sections stay */}
            {allSections.length > 2 && !split ? (
              <SectionNav sections={allSections} data={data} sectioned={sectioned} />
            ) : null}
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              {header ? <div className="text-sm text-muted-foreground">{header}</div> : null}
              {isDefault ? null : (
                <TranslationBar
                  doc={translation}
                  locale={locale}
                  missing={missing}
                  onReveal={(path) =>
                    path === '_blocks'
                      ? navigate(`/pages/${history.ref}/blocks?lang=${locale.code}`)
                      : setReveal({ path })
                  }
                />
              )}
              <RevealProvider value={reveal}>
                {allSections.map((s) =>
                  s.seo ? (
                    <SectionCard key={s.key} id={s.key} title={label(s.label)}>
                      <FieldsForm
                        fields={s.fields}
                        value={value.seo ?? {}}
                        hint={hint?.seo}
                        onChange={(seo) => setValue((d) => ({ ...d, seo }))}
                      />
                    </SectionCard>
                  ) : sectioned ? (
                    <SectionCard
                      key={s.key}
                      id={s.key}
                      title={label(s.label)}
                      description={s.description ? label(s.description) : undefined}
                      hidden={!!data[s.key]?.[HIDDEN]}
                      onHiddenChange={
                        sections.length > 1
                          ? (h) => setSection(s.key, { ...(data[s.key] ?? {}), [HIDDEN]: h })
                          : undefined
                      }
                    >
                      <FieldsForm
                        fields={s.fields}
                        value={data[s.key] ?? {}}
                        hint={hint?.data?.[s.key]}
                        onChange={(v) => setSection(s.key, v)}
                      />
                    </SectionCard>
                  ) : (
                    <SectionCard key={s.key} id={s.key} path="" title={label(s.label)}>
                      <FieldsForm
                        fields={s.fields}
                        value={data}
                        hint={hint?.data}
                        onChange={(v) => setValue((d) => ({ ...d, data: v }))}
                      />
                    </SectionCard>
                  ),
                )}
              </RevealProvider>
              {after?.(doc)}
            </div>
          </div>
        </div>
        <PreviewPane
          open={previewing}
          split={wide}
          body={{ ...preview, locale: locale.code, data, ...(value.seo ? { seo: value.seo } : {}) }}
          onlineUrl={online}
          onClose={() => setPreviewing(false)}
        />
      </div>
      <HistorySheet
        open={showHistory}
        onOpenChange={setShowHistory}
        kind={history.kind}
        refId={history.ref}
        locale={locale.code}
        named={named}
        dirty={draft.dirty}
        onLoad={(v) => setValue((now) => ({ data: v.data, ...(now.seo ? { seo: v.seo ?? now.seo } : {}) }))}
      />
    </EditProvider>
  );
}

function SectionNav({
  sections,
  data,
  sectioned,
}: {
  sections: (DocSection & { seo?: boolean })[];
  data: Record<string, any>;
  sectioned: boolean;
}) {
  const { t, label } = useI18n();
  const [active, setActive] = useState(0);
  // follow the section in view (the rail hooks into it), as Rare UI's hook sidebar does for routes
  useEffect(() => {
    const els = sections.map((x) => document.getElementById(`sec-${x.key}`)).filter(Boolean) as HTMLElement[];
    if (!els.length || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries
          .filter((e) => e.isIntersecting)
          .sort((x, y) => x.boundingClientRect.top - y.boundingClientRect.top)[0];
        if (seen) setActive(els.indexOf(seen.target as HTMLElement));
      },
      { rootMargin: '-108px 0px -60% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);
  return (
    <div className="sticky top-[7.25rem] hidden max-h-[calc(100svh-8.5rem)] w-48 shrink-0 self-start overflow-y-auto lg:block">
      <p className="mb-2 ps-5 text-xs text-foreground-subtle">{t('sections')}</p>
      <HookRail
        label={t('sections')}
        active={active}
        onSelect={(i) => {
          setActive(i);
          document.getElementById(`sec-${sections[i]!.key}`)?.scrollIntoView({ block: 'start' });
        }}
        items={sections.map((x, i) => ({
          key: x.key,
          className: sectioned && data[x.key]?.[HIDDEN] ? 'line-through opacity-60' : undefined,
          label: (
            <span className="flex items-center gap-2">
              <span className="w-3 shrink-0 font-mono text-[10px] tabular-nums text-foreground-subtle">
                {x.seo ? '' : i + 1}
              </span>
              <span className="truncate">{label(x.label)}</span>
            </span>
          ),
        }))}
      />
    </div>
  );
}

function SectionCard({
  id,
  path = `${id}.`,
  title,
  description,
  hidden,
  onHiddenChange,
  children,
}: {
  id: string;
  /** Where its fields are in the document. */
  path?: string;
  title: string;
  description?: string;
  hidden?: boolean;
  onHiddenChange?: (hidden: boolean) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);
  useRevealInside(path, () => setOpen(true));
  return (
    <section id={`sec-${id}`} className={cn('scroll-mt-28 rounded-xl border bg-card', hidden && 'opacity-70')}>
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-start"
        >
          <CaretDown className={cn('shrink-0 transition-transform', !open && '-rotate-90 rtl:rotate-90')} />
          <span className="min-w-0">
            <span className="block truncate font-medium">{title}</span>
            {description ? <span className="block truncate text-xs text-muted-foreground">{description}</span> : null}
          </span>
        </button>
        {onHiddenChange ? (
          <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            {hidden ? <EyeSlash /> : <Eye />}
            <span className="hidden sm:inline">{hidden ? t('section_hidden') : t('section_visible')}</span>
            <Switch
              checked={!hidden}
              onCheckedChange={(v) => onHiddenChange(!v)}
              aria-label={t('shown_named', { name: title })}
            />
          </label>
        ) : null}
      </div>
      {open ? (
        <div className="border-t p-4">
          <FieldPath value={path}>{children}</FieldPath>
        </div>
      ) : null}
    </section>
  );
}

/*
 * Editing one document (a page, a settings group) in one language at a time (DECISIONS.md D17):
 * sections with a menu, hide or show a section, Ctrl+S, history with restore, reset to the design
 * content, a live preview of unsaved edits, and a guard against leaving unsaved work.
 * Lifted from Legacy's DocEditor, rebuilt on our components.
 */
import {
  ArrowSquareOut,
  CaretDown,
  ClockCounterClockwise,
  DeviceMobile,
  Eye,
  EyeSlash,
  Monitor,
  ArrowCounterClockwise,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { HistorySheet, LanguageTabs, UnsavedGuard, useSaveShortcut } from './editing';
import { toast } from '@frescokit/ui/toast';
import type { Field, Label } from '@frescokit/schema';
import { api, ApiError } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useContentLocale, withLocale } from '@/app/contentLocale';
import { EditProvider, type EditContext } from '@/fields/context';
import { FieldsForm } from '@/fields/FieldsForm';
import { useI18n } from '@/i18n/i18n';
import { PageActions } from '@/app/crumbs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@frescokit/ui/dialog';
import { Button } from '@frescokit/ui/button';
import { Switch } from '@frescokit/ui/switch';
import { Loader } from '@frescokit/ui/loader';
import { HookRail } from '@frescokit/ui/rare/hook-rail';
import { cn } from '@frescokit/ui/lib/utils';

export type DocSection = { key: string; label: Label; description?: Label; fields: Field[] };
export type Doc = { data: Record<string, any>; seo?: Record<string, any> };

export type DocEditorProps = {
  title: string;
  /** Pages keep each section as a group in the data, which can be hidden; settings are flat. */
  sectioned: boolean;
  sections: DocSection[];
  seoFields?: Field[];
  /** The API path of the document; `?locale=` is added. */
  path: string;
  history?: { kind: string; ref: string };
  canReset?: boolean;
  /** The page's address on the site, for the preview and "view on the site". */
  route?: string;
  /** Saves unsaved edits for the preview and returns the draft token. */
  draft?: (locale: string, data: Record<string, any>, token: string) => Promise<string>;
  header?: ReactNode;
};

const HIDDEN = '_hidden';

export function DocEditor(props: DocEditorProps) {
  const { data: schema } = useSchema();
  if (!schema) return <Loader className="flex-1" />;
  return <Editor {...props} schema={schema} />;
}

function Editor({
  schema,
  // shown by the page header, as the breadcrumb's last step (D96)
  title: _title,
  sectioned,
  sections,
  seoFields,
  path,
  history,
  canReset,
  route,
  draft,
  header,
}: DocEditorProps & { schema: AdminSchema }) {
  const { t, label } = useI18n();
  const qc = useQueryClient();
  const [locale, setLocale] = useContentLocale(schema);
  const isDefault = locale.code === schema.defaultLocale;
  const load = (code: string) => api<Doc>(withLocale(path, code));
  const doc = useQuery({ queryKey: ['doc', path, locale.code], queryFn: () => load(locale.code) });
  const hints = useQuery({
    queryKey: ['doc', path, schema.defaultLocale],
    queryFn: () => load(schema.defaultLocale),
    enabled: !isDefault,
  });

  const [value, setValue] = useState<Doc | null>(null);
  const [base, setBase] = useState<string>('');
  const [loadedFor, setLoadedFor] = useState<unknown>(null);
  // a fresh document (first load, another language, after a save) replaces the edited copy
  if (doc.data && loadedFor !== doc.data) {
    setLoadedFor(doc.data);
    setValue({ data: doc.data.data ?? {}, seo: doc.data.seo });
    setBase(JSON.stringify({ data: doc.data.data ?? {}, seo: doc.data.seo }));
  }
  const dirty = !!value && JSON.stringify(value) !== base;
  const [saving, setSaving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [preview, setPreview] = useState(false);

  const save = useCallback(async () => {
    if (!value || saving || !dirty) return;
    setSaving(true);
    try {
      const out = await api<Doc>(withLocale(path, locale.code), {
        method: 'PUT',
        body: seoFields ? { data: value.data, seo: value.seo } : { data: value.data },
      });
      qc.setQueryData(['doc', path, locale.code], out);
      void qc.invalidateQueries({ queryKey: ['stats'] });
      toast.success(t('saved'));
    } catch (e) {
      toast.error(e instanceof ApiError && e.message ? e.message : t('error_network'));
    } finally {
      setSaving(false);
    }
  }, [value, saving, dirty, path, locale.code, seoFields, qc, t]);

  useSaveShortcut(save);
  const guard = <UnsavedGuard dirty={dirty} />;

  const ctx = useMemo<EditContext>(
    () => ({
      locale,
      defaultLocale: schema.defaultLocale,
      localizeByDefault: schema.localizeByDefault,
      routes: schema.pages.map((p) => ({ href: p.route, label: label(p.label) })),
    }),
    [locale, schema, label],
  );

  if (doc.isPending || !value) return <Loader className="flex-1" />;
  if (doc.isError) return <p className="p-6 text-destructive">{(doc.error as Error).message || t('error_network')}</p>;

  const data = value.data;
  const hint = isDefault ? undefined : hints.data;
  const setSection = (key: string, v: any) => setValue((d) => d && { ...d, data: { ...d.data, [key]: v } });
  const allSections: (DocSection & { seo?: boolean })[] = [
    ...sections,
    ...(seoFields?.length ? [{ key: '__seo', label: t('seo'), fields: seoFields, seo: true }] : []),
  ];
  const showNav = allSections.length > 2;

  return (
    <EditProvider value={ctx}>
      {/* the editor's toolbar sits in the page header; its title is the breadcrumb's last step (D96) */}
      <PageActions>
        <LanguageTabs locales={schema.locales} value={locale.code} onChange={setLocale} />
        {history ? (
          <Button variant="ghost" size="sm" onClick={() => setShowHistory(true)}>
            <ClockCounterClockwise data-icon="inline-start" />
            {t('history')}
          </Button>
        ) : null}
        {canReset ? (
          <Button variant="ghost" size="sm" onClick={() => setConfirmReset(true)}>
            <ArrowCounterClockwise data-icon="inline-start" />
            <span className="hidden lg:inline">{t('reset_design')}</span>
          </Button>
        ) : null}
        {route && schema.siteUrl ? (
          <>
            {draft ? (
              <Button variant={preview ? 'secondary' : 'ghost'} size="sm" onClick={() => setPreview((p) => !p)}>
                <Eye data-icon="inline-start" />
                {t('preview')}
              </Button>
            ) : null}
            <Button variant="ghost" size="icon-sm" asChild aria-label={t('view_site')}>
              <a href={siteHref(schema.siteUrl, route)} target="_blank" rel="noreferrer">
                <ArrowSquareOut />
              </a>
            </Button>
          </>
        ) : null}
        <Button size="sm" onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? t('saving') : dirty ? t('save') : t('saved')}
        </Button>
      </PageActions>
      {header ? <div className="mx-auto w-full max-w-5xl px-6 pt-5 text-sm text-muted-foreground">{header}</div> : null}

      <div className={cn('flex flex-1', preview && 'xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]')}>
        <div className="mx-auto flex w-full max-w-5xl gap-8 px-6 py-6">
          {showNav ? <SectionNav sections={allSections} data={data} sectioned={sectioned} /> : null}
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            {allSections.map((s) =>
              s.seo ? (
                <SectionCard key={s.key} id={s.key} title={label(s.label)}>
                  <FieldsForm
                    fields={s.fields}
                    value={value.seo ?? {}}
                    hint={hint?.seo}
                    onChange={(seo) => setValue((d) => d && { ...d, seo })}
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
                    sections.length > 1 ? (h) => setSection(s.key, { ...(data[s.key] ?? {}), [HIDDEN]: h }) : undefined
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
                <SectionCard key={s.key} id={s.key} title={label(s.label)}>
                  <FieldsForm
                    fields={s.fields}
                    value={data}
                    hint={hint?.data}
                    onChange={(v) => setValue((d) => d && { ...d, data: v })}
                  />
                </SectionCard>
              ),
            )}
          </div>
        </div>
        {preview && route && schema.siteUrl && draft ? (
          <Preview siteUrl={schema.siteUrl} route={route} locale={locale.code} data={data} draft={draft} />
        ) : null}
      </div>

      {history ? (
        <HistorySheet
          open={showHistory}
          onOpenChange={setShowHistory}
          kind={history.kind}
          refId={history.ref}
          locale={locale.code}
          onLoad={(d) => {
            setValue((v) => v && { ...v, data: d });
            setShowHistory(false);
            toast(t('version_loaded'));
          }}
        />
      ) : null}

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('reset_design')}</AlertDialogTitle>
            <AlertDialogDescription>{t('reset_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                try {
                  const out = await api<Doc>(withLocale(`${path}/reset`, locale.code), { method: 'POST' });
                  qc.setQueryData(['doc', path, locale.code], out);
                  void qc.invalidateQueries({ queryKey: ['doc', path] });
                  toast.success(t('reset_done'));
                } catch (e) {
                  toast.error(e instanceof ApiError && e.message ? e.message : t('error_network'));
                }
              }}
            >
              {t('reset_design')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {guard}
      <span className="sr-only" aria-live="polite">
        {dirty ? t('unsaved') : ''}
      </span>
    </EditProvider>
  );
}

const siteHref = (siteUrl: string, route: string) => siteUrl.replace(/\/$/, '') + route;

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
      { rootMargin: '-64px 0px -60% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);
  return (
    <div className="sticky top-16 hidden max-h-[calc(100svh-5rem)] w-48 shrink-0 self-start overflow-y-auto lg:block">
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
  title,
  description,
  hidden,
  onHiddenChange,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  hidden?: boolean;
  onHiddenChange?: (hidden: boolean) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);
  return (
    <section id={`sec-${id}`} className={cn('scroll-mt-16 rounded-xl border bg-card', hidden && 'opacity-70')}>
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
            <Switch checked={!hidden} onCheckedChange={(v) => onHiddenChange(!v)} aria-label={t('section_visible')} />
          </label>
        ) : null}
      </div>
      {open ? <div className="border-t p-4">{children}</div> : null}
    </section>
  );
}

function Preview({
  siteUrl,
  route,
  locale,
  data,
  draft,
}: {
  siteUrl: string;
  route: string;
  locale: string;
  data: Record<string, any>;
  draft: NonNullable<DocEditorProps['draft']>;
}) {
  const { t } = useI18n();
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [token, setToken] = useState('');
  const tokenRef = useRef('');
  const json = JSON.stringify(data);
  // unsaved edits go to the API as a draft, at most every 600 ms; the site renders the draft
  useEffect(() => {
    const id = setTimeout(async () => {
      try {
        const next = await draft(locale, JSON.parse(json), tokenRef.current);
        tokenRef.current = next;
        setToken(next);
      } catch {
        /* the preview keeps the last draft */
      }
    }, 600);
    return () => clearTimeout(id);
  }, [json, locale, draft]);
  // PLAN-phase-3 §1, docs/preview-protocol.md: the site shows the draft named by fk-draft
  const src = token ? `${siteHref(siteUrl, route)}${route.includes('?') ? '&' : '?'}fk-draft=${token}` : '';
  return (
    <aside className="sticky top-12 hidden h-[calc(100svh-3rem)] flex-col border-s bg-muted xl:flex">
      <div className="flex items-center justify-center gap-1 border-b bg-background p-1.5">
        <Button
          size="sm"
          variant={device === 'desktop' ? 'secondary' : 'ghost'}
          onClick={() => setDevice('desktop')}
          aria-pressed={device === 'desktop'}
        >
          <Monitor data-icon="inline-start" />
          {t('preview_desktop')}
        </Button>
        <Button
          size="sm"
          variant={device === 'mobile' ? 'secondary' : 'ghost'}
          onClick={() => setDevice('mobile')}
          aria-pressed={device === 'mobile'}
        >
          <DeviceMobile data-icon="inline-start" />
          {t('preview_mobile')}
        </Button>
      </div>
      <div className="flex flex-1 justify-center overflow-hidden">
        {src ? (
          <iframe
            key={token}
            title={t('preview')}
            src={src}
            className={cn('h-full border-0 bg-white', device === 'mobile' ? 'w-[390px] shadow-lg' : 'w-full')}
          />
        ) : (
          <Loader className="flex-1" />
        )}
      </div>
    </aside>
  );
}

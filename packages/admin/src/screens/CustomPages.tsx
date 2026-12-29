/*
 * New pages built from blocks (BRIEF §3), one version per language (DECISIONS.md D7): creating one
 * from a template, and the editor (builder, page header, SEO, links, languages, preview, history).
 * They are listed with the site's own pages (Pages.tsx). A page's title, address, content and links
 * are one draft until Publish.
 */
import { Copy, Plus } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { toast } from '@craeftware/ui/toast';
import type { CPDoc, CPPlacement, CustomPage } from '@craeftware/schema';
import { api, ApiError } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useCrumbs } from '@/app/crumbs';
import { siteHref } from '@/app/format';
import { Builder, useUndo } from '@/builder/Builder';
import { HeroInspector } from '@/builder/Inspector';
import { LinksEditor } from '@/builder/Links';
import type { Sel } from '@/builder/model';
import { EditorFrame } from '@/editor/EditorFrame';
import { LanguageTabs } from '@/editor/editing';
import { HistorySheet } from '@/editor/History';
import { PreviewPane } from '@/editor/Preview';
import { EditorSkeleton, LoadError } from '@/editor/skeletons';
import type { DocStatus } from '@/editor/status';
import { TranslationBar } from '@/editor/translations';
import { useDraft, type Saved } from '@/editor/useDraft';
import { EditProvider } from '@/fields/context';
import { FieldsForm } from '@/fields/FieldsForm';
import { PagePreview } from '@/builder/BlockPreview';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@craeftware/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@craeftware/ui/dropdown-menu';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@craeftware/ui/tabs';
import { cn } from '@craeftware/ui/lib/utils';

type Page = CustomPage & { status: DocStatus; base: string; liveRoute: string | null; warnings?: string[] };
/** One language version in the list. */
export type BuiltRow = Page & { sections: number; blocks: number };
type Full = Page & {
  translations: { id: number; locale: string; route: string; title: string; published: boolean }[];
};

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError && e.message ? e.message : fallback);

/** The address as the API will store it, and whether it is free (checked as the user types). */
function useRouteCheck(route: string, id = 0) {
  const [r, setR] = useState<{ route: string; problem: string | null } | null>(null);
  useEffect(() => {
    if (!route.trim()) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      api<{ route: string; problem: string | null }>(
        `/api/admin/custom-pages/check-route?route=${encodeURIComponent(route)}&id=${id}`,
        { signal: ctl.signal },
      ).then(setR, () => {});
    }, 300);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [route, id]);
  return route.trim() ? r : null;
}

/* ------------------------------------------------------------------ a new page */

export function NewPageDialog({
  schema,
  open,
  onOpenChange,
  onCreated,
}: {
  schema: AdminSchema;
  open: boolean;
  onOpenChange(o: boolean): void;
  onCreated(id: number): void;
}) {
  const { t, label } = useI18n();
  const [locale, setLocale] = useState(schema.defaultLocale);
  const [title, setTitle] = useState('');
  const [route, setRoute] = useState('');
  const [template, setTemplate] = useState(schema.builder.templates[0]?.key ?? '');
  const [error, setError] = useState('');
  const check = useRouteCheck(route || title);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90svh] flex-col sm:max-w-3xl">
        <form
          className="flex min-h-0 flex-1 flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError('');
            try {
              const p = await api<CustomPage>('/api/admin/custom-pages', {
                body: { title, route: route || undefined, template, locale },
              });
              onOpenChange(false);
              setTitle('');
              setRoute('');
              onCreated(p.id);
            } catch (x) {
              setError(errorText(x, t('error_network')));
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('new_page')}</DialogTitle>
            <DialogDescription className="sr-only">{t('custom_pages_lead')}</DialogDescription>
          </DialogHeader>
          {/* the choices scroll; the button to create stays in sight */}
          <div className="-mx-2 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 py-1">
            <LanguageTabs locales={schema.locales} value={locale} onChange={setLocale} />
            <div className="grid gap-1.5">
              <Label htmlFor="np-title">{t('page_title')}</Label>
              <Input
                id="np-title"
                dir="auto"
                required
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="np-route">{t('page_address')}</Label>
              <Input
                id="np-route"
                dir="ltr"
                placeholder={check?.route ?? '/…'}
                value={route}
                onChange={(e) => setRoute(e.target.value)}
                aria-invalid={!!check?.problem}
                aria-describedby="np-route-check"
              />
              <p
                id="np-route-check"
                className={cn('text-xs', check?.problem ? 'text-destructive' : 'text-muted-foreground')}
                dir="auto"
              >
                {check?.problem ?? check?.route ?? ''}
              </p>
            </div>
            {schema.builder.templates.length > 1 ? (
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-medium">{t('template')}</legend>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {schema.builder.templates.map((tp) => (
                    <label
                      key={tp.key}
                      className="group flex cursor-pointer flex-col gap-2 rounded-xl border bg-card p-1.5 pb-2.5 transition-colors duration-100 hover:border-border-strong has-checked:border-primary has-checked:bg-primary-soft has-focus-visible:ring-2 has-focus-visible:ring-ring"
                    >
                      <input
                        type="radio"
                        name="template"
                        value={tp.key}
                        checked={template === tp.key}
                        onChange={() => setTemplate(tp.key)}
                        className="sr-only"
                      />
                      <PagePreview header={tp.header} outline={tp.outline} className="aspect-[80/62] w-full" />
                      <span className="grid gap-0.5 px-1.5">
                        <span className="text-sm font-medium">{label(tp.label)}</span>
                        {tp.description ? (
                          <span className="text-xs text-pretty text-muted-foreground">{label(tp.description)}</span>
                        ) : null}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={!title.trim() || !!check?.problem}>
              {t('create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ editor */

export function CustomPageEditor() {
  const { id = '' } = useParams();
  const { data: schema } = useSchema();
  // read once each time it is opened: an editor never swaps what is typed for a newer answer
  const page = useQuery({
    queryKey: ['custom-page', id],
    queryFn: () => api<Full>(`/api/admin/custom-pages/${id}`),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (!schema || page.isPending) return <EditorSkeleton />;
  if (page.isError) return <LoadError error={page.error} retry={() => void page.refetch()} />;
  return <Editor key={id} schema={schema} page={page.data} />;
}

/** All of a built page: what one draft holds, and what undo goes through. */
type Whole = { title: string; route: string; doc: CPDoc; placements: CPPlacement[] };
const wholeOf = (p: Page): Whole => ({ title: p.title, route: p.route, doc: p.doc, placements: p.placements });
const savedOf = (p: Page): Saved<Whole> => ({
  value: wholeOf(p),
  base: p.base,
  status: p.status,
  warnings: p.warnings,
});

function Editor({ schema, page }: { schema: AdminSchema; page: Full }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const undo = useUndo<Whole>(wholeOf(page));
  const { doc, title, route, placements } = undo.value;
  const [sel, setSel] = useState<Sel>(null);
  const [history, setHistory] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [liveRoute, setLiveRoute] = useState(page.liveRoute);
  const check = useRouteCheck(route !== page.route ? route : '', page.id);
  const locale = schema.locales.find((l) => l.code === page.locale) ?? schema.locales[0]!;
  useCrumbs([{ label: t('nav_pages'), to: '/pages' }, { label: title || page.title }]);

  const path = `/api/admin/custom-pages/${page.id}`;
  const take = (p: Page) => {
    setLiveRoute(p.liveRoute);
    return savedOf(p);
  };
  const post = async (action: string, base: string) => take(await api<Page>(`${path}/${action}`, { body: { base } }));
  const draft = useDraft<Whole>({
    value: undo.value,
    initial: savedOf(page),
    replace: undo.swap,
    requests: {
      save: async (v, base) => take(await api<Page>(path, { method: 'PUT', body: { ...v, base } })),
      publish: (base) => post('publish', base),
      discard: (base) => post('discard', base),
      unpublish: (base) => post('unpublish', base),
      load: async () => take(await api<Page>(path)),
    },
    onSaved: () => {
      for (const key of ['custom-pages', 'translations', 'links', 'targets', 'revisions'])
        void qc.invalidateQueries({ queryKey: [key] });
    },
  });
  const setDoc = (next: (d: CPDoc) => CPDoc, key?: string) => undo.set((v) => ({ ...v, doc: next(v.doc) }), key);
  const translate = async (code: string) => {
    try {
      const p = await api<CustomPage>('/api/admin/custom-pages', {
        body: { title, locale: code, translationOf: page.id },
      });
      void qc.invalidateQueries({ queryKey: ['custom-pages'] });
      navigate(`/custom-pages/${p.id}`);
    } catch (e) {
      toast.error(errorText(e, t('error_network')));
    }
  };
  const online = schema.siteUrl && liveRoute ? siteHref(schema.siteUrl, liveRoute) : null;

  return (
    <EditProvider value={{ locale, defaultLocale: locale.code, localizeByDefault: false }}>
      <EditorFrame
        draft={draft}
        name={title}
        named={{}}
        problem={!title.trim() ? t('title_needed') : check?.problem}
        start={<Translations schema={schema} page={page} onTranslate={translate} />}
        preview={{ open: previewing, toggle: () => setPreviewing((p) => !p) }}
        viewUrl={online}
        onHistory={() => setHistory(true)}
        actions={[
          {
            key: 'duplicate',
            label: t('duplicate'),
            icon: <Copy />,
            onSelect: () =>
              void api<CustomPage>(`${path}/duplicate`, { method: 'POST' }).then(
                (copy) => {
                  void qc.invalidateQueries({ queryKey: ['custom-pages'] });
                  toast.success(t('duplicated'));
                  navigate(`/custom-pages/${copy.id}`);
                },
                (e) => toast.error(errorText(e, t('error_network'))),
              ),
          },
        ]}
        onDelete={() =>
          void api(path, { method: 'DELETE' }).then(
            () => {
              for (const key of ['custom-pages', 'bin', 'links']) void qc.invalidateQueries({ queryKey: [key] });
              toast.success(t('moved_to_bin'));
              navigate('/pages', { state: { force: true } });
            },
            (e) => toast.error(errorText(e, t('error_network'))),
          )
        }
      />
      <Builder
        sections={doc.sections}
        setSections={(next, key) => setDoc((d) => ({ ...d, sections: next(d.sections) }), key)}
        sel={sel}
        setSel={setSel}
        undo={undo}
        notice={
          <div className="mb-4 grid gap-3 sm:grid-cols-2" onClick={(e) => e.stopPropagation()}>
            {page.locale === schema.defaultLocale ? null : (
              <div className="sm:col-span-2">
                <TranslationBar whole doc={{ kind: 'custom-page', ref: page.translationGroup }} locale={locale} />
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="cp-title">{t('page_title')}</Label>
              <Input
                id="cp-title"
                dir="auto"
                lang={locale.code}
                value={title}
                onChange={(e) => undo.set((v) => ({ ...v, title: e.target.value }), 'title')}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cp-route">{t('page_address')}</Label>
              <Input
                id="cp-route"
                dir="ltr"
                inputClassName="font-mono text-xs"
                error={!!check?.problem}
                value={route}
                onChange={(e) => undo.set((v) => ({ ...v, route: e.target.value }), 'route')}
              />
            </div>
          </div>
        }
        inspector={
          <Tabs defaultValue="hero">
            <TabsList className="h-auto">
              <TabsTrigger value="hero" className="px-3">
                {t('tab_header')}
              </TabsTrigger>
              <TabsTrigger value="links" className="px-3">
                {t('tab_links')}
              </TabsTrigger>
              <TabsTrigger value="seo" className="px-3">
                {t('seo')}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="hero" className="pt-4">
              <HeroInspector
                hero={doc.hero}
                onChange={(hero) => setDoc((d) => ({ ...d, hero: hero as CPDoc['hero'] }), 'hero')}
              />
            </TabsContent>
            <TabsContent value="links" className="pt-4">
              <LinksEditor
                locale={page.locale}
                title={title}
                value={placements}
                onChange={(next) => undo.set((v) => ({ ...v, placements: next }), 'placements')}
              />
            </TabsContent>
            <TabsContent value="seo" className="pt-4">
              <FieldsForm
                fields={schema.builder.seoFields}
                value={doc.seo}
                onChange={(seo) => setDoc((d) => ({ ...d, seo: seo as CPDoc['seo'] }), 'seo')}
              />
            </TabsContent>
          </Tabs>
        }
      />
      <PreviewPane
        open={previewing}
        split={false}
        body={{ kind: 'custom-page', id: page.id, locale: page.locale, title, route, doc, placements }}
        onlineUrl={online}
        onClose={() => setPreviewing(false)}
      />
      <HistorySheet
        open={history}
        onOpenChange={setHistory}
        kind="custom-page"
        refId={String(page.id)}
        locale={page.locale}
        named={{}}
        dirty={draft.dirty}
        onLoad={(v) => undo.set((now) => ({ ...now, ...(v.data as Partial<Whole>) }))}
      />
    </EditProvider>
  );
}

function Translations({
  schema,
  page,
  onTranslate,
}: {
  schema: AdminSchema;
  page: Full;
  onTranslate(code: string): void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  if (schema.locales.length < 2) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          {t('translations')} · {page.locale.toUpperCase()}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {schema.locales.map((l) => {
          const v = page.translations.find((x) => x.locale === l.code);
          return v ? (
            <DropdownMenuItem
              key={l.code}
              disabled={v.id === page.id}
              onSelect={() => navigate(`/custom-pages/${v.id}`)}
            >
              <span lang={l.code}>{l.label}</span>
              <span className="ms-auto ps-3 text-xs text-muted-foreground" dir="ltr">
                {v.route}
              </span>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem key={l.code} onSelect={() => onTranslate(l.code)}>
              <Plus />
              {t('translate_into', { language: l.label })}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

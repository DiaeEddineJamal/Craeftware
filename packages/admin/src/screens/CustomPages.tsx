/*
 * New pages built from blocks (BRIEF §3): the list, one row per language version (DECISIONS.md
 * D7), creating one from a template, and the editor (builder, page header, SEO, links, languages,
 * preview of unsaved edits, history).
 */
import {
  ArrowSquareOut,
  ClockCounterClockwise,
  Copy,
  DotsThree,
  Eye,
  Plus,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from '@frescokit/ui/toast';
import type { CPDoc, CPPlacement, CPSection, CustomPage } from '@frescokit/schema';
import { api, ApiError } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useCrumbs } from '@/app/crumbs';
import { timeAgo } from '@/app/format';
import { Builder, useUndo } from '@/builder/Builder';
import { HeroInspector } from '@/builder/Inspector';
import { LinksEditor } from '@/builder/Links';
import type { Sel } from '@/builder/model';
import { EditProvider } from '@/fields/context';
import { FieldsForm } from '@/fields/FieldsForm';
import { useI18n } from '@/i18n/i18n';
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
import { Badge } from '@frescokit/ui/reui/badge';
import { Button } from '@frescokit/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@frescokit/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@frescokit/ui/dropdown-menu';
import { Input } from '@frescokit/ui/input';
import { Label } from '@frescokit/ui/label';
import { Switch } from '@frescokit/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@frescokit/ui/tabs';
import { Loader } from '@frescokit/ui/loader';
import { cn } from '@frescokit/ui/lib/utils';
import { HistorySheet, LanguageTabs, UnsavedGuard, useSaveShortcut } from './editing';

type Row = CustomPage & { sections: number; blocks: number };
type Full = CustomPage & {
  translations: { id: number; locale: string; route: string; title: string; published: boolean }[];
};

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError && e.message ? e.message : fallback);
const siteHref = (siteUrl: string, route: string) => siteUrl.replace(/\/$/, '') + route;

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

/* ------------------------------------------------------------------ list */

export function CustomPagesList() {
  const { t, locale: ui } = useI18n();
  const { data: schema } = useSchema();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [lang, setLang] = useState('');
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<Row | null>(null);
  useCrumbs([{ label: t('nav_custom_pages') }]);
  const code = lang || schema?.defaultLocale || '';
  const rows = useQuery({
    queryKey: ['custom-pages', code],
    queryFn: () => api<Row[]>(`/api/admin/custom-pages?locale=${encodeURIComponent(code)}`),
    enabled: !!code,
  });
  if (!schema || rows.isPending) return <Loader className="flex-1" />;
  const refresh = () => qc.invalidateQueries({ queryKey: ['custom-pages'] });

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="me-auto">
          <h1 className="text-xl font-semibold tracking-tight">{t('nav_custom_pages')}</h1>
          <p className="mt-1 text-muted-foreground">{t('custom_pages_lead')}</p>
        </div>
        <LanguageTabs locales={schema.locales} value={code} onChange={setLang} />
        <Button onClick={() => setCreating(true)}>
          <Plus data-icon="inline-start" />
          {t('new_page')}
        </Button>
      </div>
      {!rows.data?.length ? (
        <p className="rounded-xl border px-4 py-10 text-center text-muted-foreground">{t('no_pages')}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {rows.data.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/50">
              <Link to={`/custom-pages/${p.id}`} className="min-w-0 flex-1">
                <span className="block truncate font-medium" dir="auto">
                  {p.title}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  <span dir="ltr">{p.route}</span> · {t('n_sections_blocks', { s: p.sections, b: p.blocks })}
                  {p.updatedAt ? ` · ${timeAgo(p.updatedAt, ui)}` : ''}
                </span>
              </Link>
              <Badge variant={p.published ? 'secondary' : 'outline'}>{p.published ? t('published') : t('draft')}</Badge>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={t('more_actions')}>
                    <DotsThree weight="bold" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onSelect={async () => {
                      try {
                        const copy = await api<CustomPage>(`/api/admin/custom-pages/${p.id}/duplicate`, {
                          method: 'POST',
                        });
                        toast.success(t('duplicated'));
                        void refresh();
                        navigate(`/custom-pages/${copy.id}`);
                      } catch (e) {
                        toast.error(errorText(e, t('error_network')));
                      }
                    }}
                  >
                    <Copy />
                    {t('duplicate')}
                  </DropdownMenuItem>
                  {p.published && schema.siteUrl ? (
                    <DropdownMenuItem
                      onSelect={() =>
                        window.open(siteHref(schema.siteUrl ?? '', p.route), '_blank', 'noopener,noreferrer')
                      }
                    >
                      <ArrowSquareOut />
                      {t('view_site')}
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => setToDelete(p)}>
                    <Trash />
                    {t('delete')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}
      <NewPageDialog
        schema={schema}
        locale={code}
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          void refresh();
          navigate(`/custom-pages/${id}`);
        }}
      />
      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('delete_title', { name: toDelete?.title ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('delete_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                try {
                  await api(`/api/admin/custom-pages/${toDelete!.id}`, { method: 'DELETE' });
                  toast.success(t('deleted'));
                  void refresh();
                } catch (e) {
                  toast.error(errorText(e, t('error_network')));
                }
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

function NewPageDialog({
  schema,
  locale,
  open,
  onOpenChange,
  onCreated,
}: {
  schema: AdminSchema;
  locale: string;
  open: boolean;
  onOpenChange(o: boolean): void;
  onCreated(id: number): void;
}) {
  const { t, label } = useI18n();
  const [title, setTitle] = useState('');
  const [route, setRoute] = useState('');
  const [template, setTemplate] = useState(schema.builder.templates[0]?.key ?? '');
  const [error, setError] = useState('');
  const check = useRouteCheck(route || title);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="flex flex-col gap-4"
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
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">{t('template')}</legend>
              {schema.builder.templates.map((tp) => (
                <label
                  key={tp.key}
                  className={cn(
                    'flex cursor-pointer gap-3 rounded-lg border p-3',
                    template === tp.key && 'border-primary bg-primary-soft',
                  )}
                >
                  <input
                    type="radio"
                    name="template"
                    value={tp.key}
                    checked={template === tp.key}
                    onChange={() => setTemplate(tp.key)}
                    className="mt-1 accent-(--primary)"
                  />
                  <span>
                    <span className="block font-medium">{label(tp.label)}</span>
                    {tp.description ? (
                      <span className="block text-xs text-muted-foreground">{label(tp.description)}</span>
                    ) : null}
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}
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
  const page = useQuery({ queryKey: ['custom-page', id], queryFn: () => api<Full>(`/api/admin/custom-pages/${id}`) });
  const { t } = useI18n();
  if (!schema || page.isPending) return <Loader className="flex-1" />;
  if (page.isError || !page.data)
    return <p className="p-6 text-destructive">{errorText(page.error, t('error_network'))}</p>;
  return <Editor key={`${id}:${page.data.updatedAt}`} schema={schema} page={page.data} />;
}

type Meta = { title: string; route: string; published: boolean; placements: CPPlacement[] };

function Editor({ schema, page }: { schema: AdminSchema; page: Full }) {
  const { t, label } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const doc = useUndo<CPDoc>(page.doc);
  const [meta, setMeta] = useState<Meta>({
    title: page.title,
    route: page.route,
    published: page.published,
    placements: page.placements,
  });
  const [base, setBase] = useState(() => JSON.stringify({ doc: page.doc, meta }));
  const [sel, setSel] = useState<Sel>(null);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const dirty = JSON.stringify({ doc: doc.value, meta }) !== base;
  const check = useRouteCheck(meta.route !== page.route ? meta.route : '', page.id);
  const locale = schema.locales.find((l) => l.code === page.locale) ?? schema.locales[0]!;
  useCrumbs([{ label: t('nav_custom_pages'), to: '/custom-pages' }, { label: meta.title || page.title }]);

  const save = async () => {
    if (saving || !dirty) return;
    setSaving(true);
    try {
      const out = await api<CustomPage & { warnings?: string[] }>(`/api/admin/custom-pages/${page.id}`, {
        method: 'PUT',
        body: { ...meta, doc: doc.value },
      });
      setBase(JSON.stringify({ doc: doc.value, meta }));
      setWarnings(out.warnings ?? []);
      void qc.invalidateQueries({ queryKey: ['custom-pages'] });
      toast.success(t('saved'));
    } catch (e) {
      toast.error(errorText(e, t('error_network')));
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut(save);

  const preview = async () => {
    if (!schema.siteUrl) return;
    // opened first, filled after: browsers block a window opened after an await
    const w = window.open('about:blank', '_blank');
    try {
      const { token } = await api<{ token: string }>('/api/admin/custom-pages/preview', {
        body: { title: meta.title, route: meta.route, locale: page.locale, doc: doc.value },
      });
      if (w) w.location.href = `${siteHref(schema.siteUrl, schema.builder.previewRoute ?? '/preview')}?t=${token}`;
    } catch (e) {
      w?.close();
      toast.error(errorText(e, t('error_network')));
    }
  };
  const translate = async (code: string) => {
    try {
      const p = await api<CustomPage>('/api/admin/custom-pages', {
        body: { title: meta.title, locale: code, translationOf: page.id },
      });
      void qc.invalidateQueries({ queryKey: ['custom-pages'] });
      navigate(`/custom-pages/${p.id}`);
    } catch (e) {
      toast.error(errorText(e, t('error_network')));
    }
  };
  const setSections = (next: (s: CPSection[]) => CPSection[], key?: string) =>
    doc.set((d) => ({ ...d, sections: next(d.sections) }), key);
  const ctx = {
    locale,
    defaultLocale: locale.code,
    localizeByDefault: false,
    routes: schema.pages.map((p) => ({ href: p.route, label: label(p.label) })),
  };

  return (
    <EditProvider value={ctx}>
      <div className="sticky top-12 z-[5] flex flex-wrap items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur">
        <Input
          aria-label={t('page_title')}
          dir="auto"
          lang={locale.code}
          className="w-56"
          inputClassName="font-semibold"
          value={meta.title}
          onChange={(e) => setMeta((m) => ({ ...m, title: e.target.value }))}
        />
        <div className="flex flex-col">
          <Input
            aria-label={t('page_address')}
            dir="ltr"
            className="w-52"
            inputClassName="font-mono text-xs"
            error={!!check?.problem}
            value={meta.route}
            onChange={(e) => setMeta((m) => ({ ...m, route: e.target.value }))}
            title={check?.problem ?? undefined}
          />
        </div>
        <Translations schema={schema} page={page} onTranslate={translate} />
        <label className="ms-auto flex items-center gap-2 text-sm">
          <Switch
            checked={meta.published}
            onCheckedChange={(published) => setMeta((m) => ({ ...m, published }))}
            aria-label={t('published')}
          />
          {meta.published ? t('published') : t('draft')}
        </label>
        <Button variant="ghost" size="sm" onClick={() => setHistory(true)}>
          <ClockCounterClockwise data-icon="inline-start" />
          <span className="hidden xl:inline">{t('history')}</span>
        </Button>
        {schema.siteUrl ? (
          <Button variant="ghost" size="sm" onClick={() => void preview()}>
            <Eye data-icon="inline-start" />
            {t('preview')}
          </Button>
        ) : null}
        <Button onClick={() => void save()} disabled={!dirty || saving || !!check?.problem}>
          {saving ? t('saving') : dirty ? t('save') : t('saved')}
        </Button>
      </div>
      {check?.problem ? (
        <p className="border-b bg-destructive/10 px-4 py-1.5 text-sm text-destructive">{check.problem}</p>
      ) : null}
      {warnings.length ? (
        <div className="flex gap-2 border-b bg-warning/10 px-4 py-2 text-sm">
          <WarningCircle className="mt-0.5 shrink-0 text-warning" />
          <div>
            <p className="font-medium">{t('warnings')}</p>
            <ul className="list-disc ps-4">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      <Builder
        sections={doc.value.sections}
        setSections={setSections}
        sel={sel}
        setSel={setSel}
        undo={doc}
        inspector={
          <Tabs defaultValue="hero">
            <TabsList className="h-auto flex-wrap">
              <TabsTrigger value="hero">{t('page_header')}</TabsTrigger>
              <TabsTrigger value="seo">{t('seo')}</TabsTrigger>
              <TabsTrigger value="links">{t('page_links')}</TabsTrigger>
            </TabsList>
            <TabsContent value="hero" className="pt-4">
              <HeroInspector
                hero={doc.value.hero}
                onChange={(hero) => doc.set((d) => ({ ...d, hero: hero as CPDoc['hero'] }), 'hero')}
              />
            </TabsContent>
            <TabsContent value="seo" className="pt-4">
              <FieldsForm
                fields={schema.builder.seoFields}
                value={doc.value.seo}
                onChange={(seo) => doc.set((d) => ({ ...d, seo: seo as CPDoc['seo'] }), 'seo')}
              />
            </TabsContent>
            <TabsContent value="links" className="pt-4">
              <LinksEditor
                locale={page.locale}
                title={meta.title}
                value={meta.placements}
                onChange={(placements) => setMeta((m) => ({ ...m, placements }))}
              />
            </TabsContent>
          </Tabs>
        }
      />
      <UnsavedGuard dirty={dirty} />
      <HistorySheet
        open={history}
        onOpenChange={setHistory}
        kind="custom-page"
        refId={String(page.id)}
        locale={page.locale}
        onLoad={(d) => {
          const r = d as Partial<Meta> & { doc?: CPDoc };
          if (r.doc) doc.set(r.doc);
          setMeta((m) => ({ ...m, ...(r.title ? { title: r.title } : {}), ...(r.route ? { route: r.route } : {}) }));
          setHistory(false);
          toast(t('version_loaded'));
        }}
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

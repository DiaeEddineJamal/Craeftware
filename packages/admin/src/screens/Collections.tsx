/*
 * A collection (news, members, events…): the list (search, status filter, drag to reorder, publish,
 * duplicate, delete) and the item editor, one language at a time (DECISIONS.md D17).
 */
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowSquareOut,
  ClockCounterClockwise,
  Copy,
  DotsSixVertical,
  DotsThree,
  Image as ImageIcon,
  MagnifyingGlass,
  Plus,
  Stack,
  Trash,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from '@frescokit/ui/toast';
import type { CollectionDef } from '@frescokit/schema';
import { api, ApiError } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useContentLocale, withLocale } from '@/app/contentLocale';
import { PageActions, useCrumbs } from '@/app/crumbs';
import { timeAgo } from '@/app/format';
import { EditProvider, type EditContext } from '@/fields/context';
import { FieldsForm } from '@/fields/FieldsForm';
import { emptyItem } from '@/fields/ListEditor';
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
import { Button } from '@frescokit/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@frescokit/ui/dropdown-menu';
import { Input } from '@frescokit/ui/input';
import { Switch } from '@frescokit/ui/switch';
import { Loader } from '@frescokit/ui/loader';
import { EmptyState } from '@frescokit/ui/empty-state';
import { DeleteButton } from '@frescokit/ui/rare/delete-button';
import { cn } from '@frescokit/ui/lib/utils';
import { HistorySheet, LanguageTabs, UnsavedGuard, useSaveShortcut } from './editing';
import { NotFound } from './Soon';

type Entry = { id: number; slug?: string; _published: boolean; _sort: number; _updatedAt: string; [k: string]: any };

const plain = (v: unknown): string => {
  const s = typeof v === 'object' && v !== null ? ((v as any).label ?? (v as any).alt ?? '') : v;
  return String(s ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError && e.message ? e.message : fallback);
const itemRoute = (def: CollectionDef, e: { slug?: string }) =>
  def.route && e.slug ? def.route.replace(':slug', encodeURIComponent(e.slug)) : undefined;

function useCollection() {
  const { name = '' } = useParams();
  const { data: schema } = useSchema();
  return { name, schema, def: schema?.collections.find((c) => c.name === name) };
}

/* ------------------------------------------------------------------ list */

export function CollectionList() {
  const { name, schema, def } = useCollection();
  const { label } = useI18n();
  useCrumbs(def ? [{ label: label(def.label) }] : []);
  if (!schema) return <Loader className="flex-1" />;
  if (!def) return <NotFound />;
  return <List key={name} schema={schema} def={def} />;
}

function List({ schema, def }: { schema: AdminSchema; def: CollectionDef }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const key = ['collection', def.name, schema.defaultLocale];
  const rows = useQuery({
    queryKey: key,
    queryFn: () => api<Entry[]>(withLocale(`/api/admin/collections/${def.name}`, schema.defaultLocale)),
  });
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'published' | 'draft'>('all');
  const [toDelete, setToDelete] = useState<Entry | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  if (rows.isPending) return <Loader className="flex-1" />;
  if (rows.isError) return <p className="p-6 text-destructive">{errorText(rows.error, t('error_network'))}</p>;

  const all = rows.data ?? [];
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const title = (e: Entry) => plain(e[def.titleField]) || t('untitled');
  const list = all.filter(
    (e) =>
      (status === 'all' || e._published === (status === 'published')) &&
      (!q || norm(`${title(e)} ${plain(def.subtitleField ? e[def.subtitleField] : '')}`).includes(norm(q))),
  );
  const canReorder = !q && status === 'all' && all.length > 1;
  const refresh = () => qc.invalidateQueries({ queryKey: ['collection', def.name] });

  const onDragEnd = async (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = all.findIndex((x) => x.id === e.active.id);
    const to = all.findIndex((x) => x.id === e.over!.id);
    const next = arrayMove(all, from, to);
    qc.setQueryData(key, next);
    try {
      await api(`/api/admin/collections/${def.name}/reorder`, { body: { ids: next.map((x) => x.id) } });
      toast.success(t('order_saved'));
    } catch (x) {
      toast.error(errorText(x, t('error_network')));
      void refresh();
    }
  };
  const setPublished = async (e: Entry, published: boolean) => {
    qc.setQueryData<Entry[]>(key, (l) => l?.map((x) => (x.id === e.id ? { ...x, _published: published } : x)));
    try {
      // the full item in the default language, so nothing else changes
      const full = await api<Entry>(withLocale(`/api/admin/collections/${def.name}/${e.id}`, schema.defaultLocale));
      await api(withLocale(`/api/admin/collections/${def.name}/${e.id}`, schema.defaultLocale), {
        method: 'PUT',
        body: { ...full, _published: published },
      });
    } catch (x) {
      toast.error(errorText(x, t('error_network')));
    }
    void refresh();
  };
  const duplicate = async (e: Entry) => {
    try {
      await api(`/api/admin/collections/${def.name}/${e.id}/duplicate`, { method: 'POST' });
      toast.success(t('duplicated'));
      void refresh();
    } catch (x) {
      toast.error(errorText(x, t('error_network')));
    }
  };

  const published = all.filter((e) => e._published).length;
  const chips: { value: typeof status; label: string; n: number; dot?: string }[] = [
    { value: 'all', label: t('all'), n: all.length },
    { value: 'published', label: t('published'), n: published, dot: 'bg-success' },
    { value: 'draft', label: t('draft'), n: all.length - published, dot: 'bg-foreground-subtle' },
  ];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-6 md:px-6">
      <PageActions>
        <Button size="sm" onClick={() => navigate(`/collections/${def.name}/new`)}>
          <Plus data-icon="inline-start" />
          {t('new')}
        </Button>
      </PageActions>

      {all.length === 0 ? (
        <EmptyState
          icon={<Stack />}
          title={t('no_items')}
          action={
            <Button size="sm" onClick={() => navigate(`/collections/${def.name}/new`)}>
              <Plus data-icon="inline-start" />
              {t('new')}
            </Button>
          }
        />
      ) : (
        // Beautiful UI's Filter Table (MIT, D99): status chips with their counts over one table
        <section className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center gap-1 border-b px-2 py-2">
            <div role="group" aria-label={t('status')} className="flex items-center gap-1">
              {chips.map((c) => {
                const on = status === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    aria-pressed={on}
                    aria-label={c.label}
                    onClick={() => setStatus(c.value)}
                    className={cn(
                      'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium outline-none transition-colors duration-100',
                      'focus-visible:ring-2 focus-visible:ring-ring',
                      on
                        ? 'bg-muted text-foreground shadow-[inset_0_0_0_1px_var(--border)]'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    )}
                  >
                    {c.dot ? <span aria-hidden className={cn('size-1.5 rounded-full', c.dot)} /> : null}
                    {c.label}
                    <span aria-hidden className="font-mono text-[11px] tabular-nums text-foreground-subtle">
                      {c.n}
                    </span>
                  </button>
                );
              })}
            </div>
            <Input
              icon={<MagnifyingGlass />}
              className="ms-auto h-7 w-full sm:w-56"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('filter')}
              aria-label={t('filter')}
            />
          </div>
          <div
            aria-hidden
            className="hidden grid-cols-[1.75rem_minmax(0,1fr)_9rem_7rem_2rem] items-center gap-3 border-b px-3 py-1.5 text-[11px] text-foreground-subtle sm:grid"
          >
            <span />
            <span>{t('col_title')}</span>
            <span>{t('status')}</span>
            <span>{t('col_updated')}</span>
            <span />
          </div>
          {list.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t('no_match')}</p>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext
                items={list.map((e) => e.id)}
                strategy={verticalListSortingStrategy}
                disabled={!canReorder}
              >
                <ul className="divide-y">
                  {list.map((e) => (
                    <Row
                      key={e.id}
                      entry={e}
                      def={def}
                      title={title(e)}
                      siteUrl={schema.siteUrl}
                      canReorder={canReorder}
                      updated={timeAgo(e._updatedAt, locale)}
                      onPublish={(p) => void setPublished(e, p)}
                      onDuplicate={() => void duplicate(e)}
                      onDelete={() => setToDelete(e)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}
          <p className="border-t px-3 py-2 text-[11px] text-foreground-subtle">
            {t('items_count', { n: all.length })}
            {canReorder ? ` · ${t('reorder_hint')}` : q || status !== 'all' ? ` · ${t('reorder_off')}` : ''}
          </p>
        </section>
      )}

      <DeleteDialog
        entry={toDelete}
        name={toDelete ? title(toDelete) : ''}
        onClose={() => setToDelete(null)}
        onDelete={async () => {
          await api(`/api/admin/collections/${def.name}/${toDelete!.id}`, { method: 'DELETE' });
          toast.success(t('deleted'));
          void refresh();
        }}
      />
    </div>
  );
}

function Row({
  entry: e,
  def,
  title,
  siteUrl,
  canReorder,
  updated,
  onPublish,
  onDuplicate,
  onDelete,
}: {
  entry: Entry;
  def: CollectionDef;
  title: string;
  siteUrl: string | null;
  canReorder: boolean;
  updated: string;
  onPublish(p: boolean): void;
  onDuplicate(): void;
  onDelete(): void;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: e.id,
  });
  const image = def.imageField ? e[def.imageField] : undefined;
  const src = typeof image === 'string' ? image : image?.src;
  const href = itemRoute(def, e);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'grid grid-cols-[1.75rem_minmax(0,1fr)_auto_2rem] items-center gap-3 bg-card px-3 py-2 transition-colors duration-100 hover:bg-accent/40 sm:grid-cols-[1.75rem_minmax(0,1fr)_9rem_7rem_2rem]',
        isDragging && 'relative z-10 shadow-lg',
      )}
    >
      {canReorder ? (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t('drag_to_move')}
          className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-foreground-subtle hover:bg-accent hover:text-foreground"
        >
          <DotsSixVertical />
        </button>
      ) : (
        <span />
      )}
      <Link to={`/collections/${def.name}/${e.id}`} className="flex min-w-0 items-center gap-3">
        {def.imageField ? (
          <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
            {src ? (
              <img src={src} alt="" className="size-full object-cover" loading="lazy" />
            ) : (
              <ImageIcon className="size-4 text-foreground-subtle" />
            )}
          </span>
        ) : null}
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{title}</span>
          {def.subtitleField && plain(e[def.subtitleField]) ? (
            <span className="block truncate text-xs text-muted-foreground">{plain(e[def.subtitleField])}</span>
          ) : null}
        </span>
      </Link>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <Switch checked={e._published} onCheckedChange={onPublish} aria-label={t('published')} />
        <span className="hidden sm:inline">{e._published ? t('published') : t('draft')}</span>
      </label>
      <time className="hidden truncate text-xs text-foreground-subtle sm:block">{updated}</time>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label={t('more_actions')}>
            <DotsThree weight="bold" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onDuplicate}>
            <Copy />
            {t('duplicate')}
          </DropdownMenuItem>
          {href && siteUrl ? (
            <DropdownMenuItem
              onSelect={() => window.open(siteUrl.replace(/\/$/, '') + href, '_blank', 'noopener,noreferrer')}
            >
              <ArrowSquareOut />
              {t('view_site')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            <Trash />
            {t('delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function DeleteDialog({
  entry,
  name,
  onClose,
  onDelete,
}: {
  entry: unknown;
  name: string;
  onClose(): void;
  onDelete(): Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <AlertDialog open={!!entry} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('delete_title', { name })}</AlertDialogTitle>
          <AlertDialogDescription>{t('delete_text')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() =>
              void onDelete()
                .catch((x) => toast.error(errorText(x, t('error_network'))))
                .finally(onClose)
            }
          >
            {t('delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ------------------------------------------------------------------ item editor */

export function CollectionItem() {
  const { id = '' } = useParams();
  const { name, schema, def } = useCollection();
  if (!schema) return <Loader className="flex-1" />;
  if (!def) return <NotFound />;
  return <ItemEditor key={`${name}/${id}`} schema={schema} def={def} id={id} />;
}

type Values = Record<string, any>;
const META = new Set(['id', 'slug', '_published', '_sort', '_updatedAt']);
const fieldsOnly = (e: Entry): Values =>
  Object.fromEntries(Object.entries(e).filter(([k]) => !META.has(k) || k === 'slug'));

function ItemEditor({ schema, def, id }: { schema: AdminSchema; def: CollectionDef; id: string }) {
  const { t, label } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [locale, setLocale] = useContentLocale(schema);
  const isNew = id === 'new';
  const path = `/api/admin/collections/${def.name}/${id}`;
  const item = useQuery({
    queryKey: ['entry', def.name, id, locale.code],
    queryFn: () => api<Entry>(withLocale(path, locale.code)),
    enabled: !isNew,
  });
  const hints = useQuery({
    queryKey: ['entry', def.name, id, schema.defaultLocale],
    queryFn: () => api<Entry>(withLocale(path, schema.defaultLocale)),
    enabled: !isNew && locale.code !== schema.defaultLocale,
  });

  const [value, setValue] = useState<Values | null>(() => (isNew ? emptyItem(def.fields) : null));
  const [published, setPublished] = useState(true);
  const [base, setBase] = useState(() => (isNew ? JSON.stringify({ v: emptyItem(def.fields), p: true }) : ''));
  const [loadedFor, setLoadedFor] = useState<unknown>(null);
  if (item.data && loadedFor !== item.data) {
    setLoadedFor(item.data);
    setValue(fieldsOnly(item.data));
    setPublished(item.data._published);
    setBase(JSON.stringify({ v: fieldsOnly(item.data), p: item.data._published }));
  }
  const dirty = !!value && JSON.stringify({ v: value, p: published }) !== base;
  const [saving, setSaving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [goTo, setGoTo] = useState<string | null>(null);
  // move to the created item's address once its state is saved (the guard sees nothing unsaved)
  useEffect(() => {
    if (goTo && !dirty) navigate(goTo, { replace: true, state: { force: true } });
  }, [goTo, dirty, navigate]);

  const title =
    plain(value?.[def.titleField]) || (isNew ? t('new_named', { name: label(def.singular) }) : t('untitled'));
  useCrumbs([{ label: label(def.label), to: `/collections/${def.name}` }, { label: title }]);

  const save = async () => {
    if (!value || saving || (!dirty && !isNew)) return;
    setSaving(true);
    try {
      const body = { ...value, _published: published };
      const out = isNew
        ? await api<Entry>(withLocale(`/api/admin/collections/${def.name}`, locale.code), { body })
        : await api<Entry>(withLocale(path, locale.code), { method: 'PUT', body });
      void qc.invalidateQueries({ queryKey: ['collection', def.name] });
      void qc.invalidateQueries({ queryKey: ['stats'] });
      if (isNew) {
        setBase(JSON.stringify({ v: value, p: published }));
        setGoTo(
          `/collections/${def.name}/${out.id}${locale.code !== schema.defaultLocale ? `?lang=${locale.code}` : ''}`,
        );
        toast.success(t('created'));
      } else {
        qc.setQueryData(['entry', def.name, id, locale.code], out);
        toast.success(t('saved'));
      }
    } catch (e) {
      toast.error(errorText(e, t('error_network')));
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut(save);

  const ctx = useMemo<EditContext>(
    () => ({
      locale,
      defaultLocale: schema.defaultLocale,
      localizeByDefault: schema.localizeByDefault,
      routes: schema.pages.map((p) => ({ href: p.route, label: label(p.label) })),
    }),
    [locale, schema, label],
  );

  if (!isNew && item.isPending) return <Loader className="flex-1" />;
  if (item.isError) return <p className="p-6 text-destructive">{errorText(item.error, t('error_network'))}</p>;
  if (!value) return null;
  const href = itemRoute(def, { slug: value.slug ?? item.data?.slug });

  return (
    <EditProvider value={ctx}>
      <PageActions>
        {/* a new item is created in the default language first */}
        {isNew ? null : <LanguageTabs locales={schema.locales} value={locale.code} onChange={setLocale} />}
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={published} onCheckedChange={setPublished} aria-label={t('published')} />
          {published ? t('published') : t('draft')}
        </label>
        {!isNew ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => setShowHistory(true)}>
              <ClockCounterClockwise data-icon="inline-start" />
              {t('history')}
            </Button>
            {href && schema.siteUrl ? (
              <Button variant="ghost" size="icon-sm" asChild aria-label={t('view_site')}>
                <a href={schema.siteUrl.replace(/\/$/, '') + href} target="_blank" rel="noreferrer">
                  <ArrowSquareOut />
                </a>
              </Button>
            ) : null}
            {/* Rare UI's delete button (D100): it asks in place, the check deletes for good */}
            <DeleteButton
              labels={{
                delete: t('delete'),
                confirm: t('delete_confirm', { name: title }),
                cancel: t('cancel'),
                deleted: t('deleted'),
                kept: t('kept'),
              }}
              onConfirm={() =>
                void api(path, { method: 'DELETE' })
                  .then(() => {
                    void qc.invalidateQueries({ queryKey: ['collection', def.name] });
                    toast.success(t('deleted'));
                    navigate(`/collections/${def.name}`, { state: { force: true } });
                  })
                  .catch((x) => toast.error(errorText(x, t('error_network'))))
              }
            />
          </>
        ) : null}
        <Button size="sm" onClick={() => void save()} disabled={(!dirty && !isNew) || saving}>
          {saving ? t('saving') : dirty || isNew ? t('save') : t('saved')}
        </Button>
      </PageActions>
      <div className="mx-auto w-full max-w-3xl px-6 py-6">
        <div className="rounded-xl border bg-card p-5">
          <FieldsForm
            fields={def.fields}
            value={value}
            hint={locale.code !== schema.defaultLocale && hints.data ? fieldsOnly(hints.data) : undefined}
            onChange={setValue}
          />
        </div>
      </div>
      <UnsavedGuard dirty={dirty} />
      {!isNew ? (
        <HistorySheet
          open={showHistory}
          onOpenChange={setShowHistory}
          kind="entry"
          refId={id}
          locale={locale.code}
          onLoad={(d) => {
            setValue(d);
            setShowHistory(false);
            toast(t('version_loaded'));
          }}
        />
      ) : null}
    </EditProvider>
  );
}

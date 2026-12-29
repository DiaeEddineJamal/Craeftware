/*
 * A collection (news, members, events…): the list (search, status filter, drag to reorder, publish,
 * duplicate, delete) and the item editor, one language at a time (DECISIONS.md D17). Saving keeps a
 * draft; Publish puts it on the site.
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
  CloudArrowUp,
  Copy,
  DotsSixVertical,
  DotsThree,
  EyeSlash,
  Image as ImageIcon,
  MagnifyingGlass,
  Plus,
  Stack,
  Trash,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from '@craeftware/ui/toast';
import { untranslated, type CollectionDef } from '@craeftware/schema';
import { api, ApiError } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useContentLocale, withLocale } from '@/app/contentLocale';
import { PageActions, useCrumbs } from '@/app/crumbs';
import { siteHref, timeAgo } from '@/app/format';
import { FilterChips, type Chip } from '@/editor/FilterChips';
import { EditorFrame } from '@/editor/EditorFrame';
import { HistorySheet } from '@/editor/History';
import { PreviewPane, useWide } from '@/editor/Preview';
import { EditorSkeleton, ListSkeleton, LoadError } from '@/editor/skeletons';
import { StatusBadge, type DocStatus } from '@/editor/status';
import {
  countsOf,
  LanguageMarks,
  stateOf,
  TranslationBar,
  useTranslation,
  useTranslations,
  type LanguageCount,
} from '@/editor/translations';
import { useDraft, type Saved } from '@/editor/useDraft';
import { EditProvider, type EditContext } from '@/fields/context';
import { FieldsForm } from '@/fields/FieldsForm';
import { RevealProvider, type Reveal } from '@/fields/reveal';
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
} from '@craeftware/ui/dialog';
import { Button } from '@craeftware/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@craeftware/ui/dropdown-menu';
import { Input } from '@craeftware/ui/input';
import { EmptyState } from '@craeftware/ui/empty-state';
import { cn } from '@craeftware/ui/lib/utils';
import { NotFound } from './Soon';

type Entry = {
  id: number;
  slug?: string;
  _published: boolean;
  _sort: number;
  _updatedAt: string;
  _status: DocStatus;
  /** Its address on the site, null when it isn't there. */
  _slug: string | null;
  _base: string;
  [k: string]: any;
};

const plain = (v: unknown): string => {
  const s = typeof v === 'object' && v !== null ? ((v as any).label ?? (v as any).alt ?? '') : v;
  return String(s ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError && e.message ? e.message : fallback);
/** An item's page on the site, when it is there and has one. */
const onSite = (siteUrl: string | null, def: CollectionDef, slug: string | null | undefined) =>
  siteUrl && def.route && slug ? siteHref(siteUrl, def.route.replace(':slug', encodeURIComponent(slug))) : null;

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
  if (!schema) return <ListSkeleton />;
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
  const languages = useTranslations('entry', def.name);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'published' | 'changed' | 'draft' | 'translate'>('all');
  const [toDelete, setToDelete] = useState<Entry | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  if (rows.isPending) return <ListSkeleton />;
  if (rows.isError) return <LoadError error={rows.error} retry={() => void rows.refetch()} />;

  const all = rows.data ?? [];
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const title = (e: Entry) => plain(e[def.titleField]) || t('untitled');
  const toTranslate = (e: Entry) =>
    Object.values(languages?.get(String(e.id)) ?? {}).some((c) => stateOf(c) !== 'complete');
  const inStatus = (e: Entry, s: typeof status) => {
    if (s === 'all') return true;
    if (s === 'translate') return toTranslate(e);
    return s === 'published' ? e._published : s === 'changed' ? e._status.state === 'changed' : !e._published;
  };
  const list = all.filter(
    (e) =>
      inStatus(e, status) &&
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
  const act = async (e: Entry, action: 'publish' | 'unpublish') => {
    try {
      await api(`/api/admin/collections/${def.name}/${e.id}/${action}`, { method: 'POST' });
      toast.success(action === 'publish' ? t('published_now') : t('unpublished'));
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

  const count = (s: typeof status) => all.filter((e) => inStatus(e, s)).length;
  const chips: Chip<typeof status>[] = [
    { value: 'all', label: t('all'), n: all.length },
    { value: 'published', label: t('state_published'), n: count('published'), dot: 'bg-success' },
    // only when there are some: most days there are none
    // and the one chosen stays, to leave it
    ...(count('changed') || status === 'changed'
      ? [{ value: 'changed' as const, label: t('state_changed'), n: count('changed'), dot: 'bg-warning' }]
      : []),
    { value: 'draft', label: t('draft'), n: count('draft'), dot: 'border border-foreground-subtle' },
    ...(count('translate') || status === 'translate'
      ? [{ value: 'translate' as const, label: t('tr_todo'), n: count('translate') }]
      : []),
  ];
  const many = schema.locales.length > 1;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">
      {all.length ? (
        <PageActions>
          <Button size="sm" onClick={() => navigate(`/collections/${def.name}/new`)}>
            <Plus data-icon="inline-start" />
            {t('new')}
          </Button>
        </PageActions>
      ) : null}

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
        <section
          className="overflow-hidden rounded-xl border bg-card"
          style={{ '--langs': `${schema.locales.length * 2.9}rem` } as React.CSSProperties}
        >
          <div className="flex flex-wrap items-center gap-1 border-b px-2 py-2">
            <FilterChips label={t('status')} chips={chips} value={status} onChange={setStatus} />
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
            className={cn(
              'hidden items-center gap-3 border-b px-3 py-1.5 text-[11px] text-foreground-subtle sm:grid',
              many ? COLUMNS_LANGS : COLUMNS,
            )}
          >
            <span />
            <span>{t('col_title')}</span>
            <span>{t('status')}</span>
            {many ? <span className="hidden ps-1.5 lg:block">{t('col_languages')}</span> : null}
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
                      schema={schema}
                      languages={languages?.get(String(e.id))}
                      title={title(e)}
                      viewUrl={onSite(schema.siteUrl, def, e._slug)}
                      canReorder={canReorder}
                      updated={timeAgo(e._updatedAt, locale)}
                      onPublish={() => void act(e, 'publish')}
                      onUnpublish={() => void act(e, 'unpublish')}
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
          toast.success(t('moved_to_bin'));
          void qc.invalidateQueries({ queryKey: ['bin'] });
          void refresh();
        }}
      />
    </div>
  );
}

/** The table's columns; a site in several languages has one more, under the title on a narrow screen. */
const COLUMNS = 'sm:grid-cols-[1.75rem_minmax(0,1fr)_12rem_7rem_2rem]';
const COLUMNS_LANGS = `${COLUMNS} lg:grid-cols-[1.75rem_minmax(0,1fr)_12rem_var(--langs)_7rem_2rem]`;

function Row({
  entry: e,
  def,
  schema,
  languages,
  title,
  viewUrl,
  canReorder,
  updated,
  onPublish,
  onUnpublish,
  onDuplicate,
  onDelete,
}: {
  entry: Entry;
  def: CollectionDef;
  schema: AdminSchema;
  languages: Record<string, LanguageCount> | undefined;
  title: string;
  viewUrl: string | null;
  canReorder: boolean;
  updated: string;
  onPublish(): void;
  onUnpublish(): void;
  onDuplicate(): void;
  onDelete(): void;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: e.id,
  });
  const image = def.imageField ? e[def.imageField] : undefined;
  const src = typeof image === 'string' ? image : image?.src;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'grid grid-cols-[1.75rem_minmax(0,1fr)_2rem] items-center gap-x-3 gap-y-1 bg-card px-3 py-2 transition-colors duration-100 hover:bg-accent/40',
        schema.locales.length > 1 ? COLUMNS_LANGS : COLUMNS,
        isDragging && 'relative z-10 shadow-lg',
      )}
    >
      {canReorder ? (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t('move_named', { name: title })}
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
          <span className="block truncate text-sm font-medium" dir="auto">
            {title}
          </span>
          {def.subtitleField && plain(e[def.subtitleField]) ? (
            <span className="block truncate text-xs text-muted-foreground" dir="auto">
              {plain(e[def.subtitleField])}
            </span>
          ) : null}
          <StatusBadge status={e._status} className="mt-0.5 sm:hidden" />
        </span>
      </Link>
      <StatusBadge status={e._status} className="hidden sm:inline-flex" />
      <LanguageMarks
        schema={schema}
        name={title}
        counts={languages}
        to={(code) => `/collections/${def.name}/${e.id}${code === schema.defaultLocale ? '' : `?lang=${code}`}`}
        className="order-last col-span-2 col-start-2 -ms-1.5 lg:order-none lg:col-span-1 lg:col-start-auto lg:ms-0"
      />
      <time className="hidden truncate text-xs text-foreground-subtle sm:block">{updated}</time>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('actions_for', { name: title })}>
            <DotsThree weight="bold" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {e._status.state === 'published' ? null : (
            <DropdownMenuItem onSelect={onPublish}>
              <CloudArrowUp />
              {t('publish')}
            </DropdownMenuItem>
          )}
          {viewUrl ? (
            <DropdownMenuItem onSelect={() => window.open(viewUrl, '_blank', 'noopener,noreferrer')}>
              <ArrowSquareOut />
              {t('view_on_site')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={onDuplicate}>
            <Copy />
            {t('duplicate')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {e._published ? (
            <DropdownMenuItem onSelect={onUnpublish}>
              <EyeSlash />
              {t('unpublish')}
            </DropdownMenuItem>
          ) : null}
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
  if (!schema) return <EditorSkeleton />;
  if (!def) return <NotFound />;
  return <LoadedItem key={`${name}/${id}`} schema={schema} def={def} id={id} />;
}

type Values = Record<string, any>;
const META = new Set(['id', 'slug', '_published', '_sort', '_updatedAt', '_status', '_slug', '_base']);
const valuesOf = (e: Entry, def: CollectionDef): Values =>
  Object.fromEntries(
    Object.entries(e).filter(([k]) => !META.has(k) || (k === 'slug' && def.fields.some((f) => f.name === 'slug'))),
  );
const NEW: DocStatus = { state: 'draft', updatedAt: null, updatedBy: null, publishedAt: null };

function LoadedItem({ schema, def, id }: { schema: AdminSchema; def: CollectionDef; id: string }) {
  const [locale, setLocale] = useContentLocale(schema);
  const isNew = id === 'new';
  // read once each time it is opened: an editor never swaps what is typed for a newer answer
  const item = useQuery({
    queryKey: ['entry', def.name, id, locale.code],
    queryFn: () => api<Entry>(withLocale(`/api/admin/collections/${def.name}/${id}`, locale.code)),
    enabled: !isNew,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (!isNew && item.isPending) return <EditorSkeleton />;
  if (item.isError) return <LoadError error={item.error} retry={() => void item.refetch()} />;
  return (
    <ItemEditor
      key={locale.code}
      schema={schema}
      def={def}
      item={item.data ?? null}
      locale={locale}
      setLocale={setLocale}
    />
  );
}

function ItemEditor({
  schema,
  def,
  item,
  locale,
  setLocale,
}: {
  schema: AdminSchema;
  def: CollectionDef;
  /** Null: a new one. */
  item: Entry | null;
  locale: AdminSchema['locales'][number];
  setLocale(code: string): void;
}) {
  const { t, label } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const isNew = !item;
  const collection = `/api/admin/collections/${def.name}`;
  // a new item gets its ID with its first save
  const id = useRef<number | null>(item?.id ?? null);
  const path = () => withLocale(`${collection}/${id.current}`, locale.code);
  const act = (action: string) => withLocale(`${collection}/${id.current}/${action}`, locale.code);
  const hints = useQuery({
    queryKey: ['entry-hint', def.name, item?.id],
    queryFn: () => api<Entry>(withLocale(`${collection}/${item!.id}`, schema.defaultLocale)),
    enabled: !isNew && locale.code !== schema.defaultLocale,
  });

  const [value, setValue] = useState<Values>(() => (item ? valuesOf(item, def) : emptyItem(def.fields)));
  const [live, setLive] = useState(item?._slug ?? null);
  const [showHistory, setShowHistory] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const wide = useWide();
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const translation = item ? { kind: 'entry' as const, collection: def.name, ref: String(item.id) } : null;
  const states = countsOf(useTranslation(translation));
  const savedOf = (e: Entry): Saved<Values> => ({ value: valuesOf(e, def), base: e._base, status: e._status });
  const take = (e: Entry) => {
    id.current = e.id;
    setLive(e._slug);
    return savedOf(e);
  };
  const draft = useDraft<Values>({
    value,
    initial: item ? savedOf(item) : { value, base: '', status: NEW },
    replace: setValue,
    requests: {
      save: async (v, base) =>
        take(
          id.current === null
            ? await api<Entry>(withLocale(collection, locale.code), { body: v })
            : await api<Entry>(path(), { method: 'PUT', body: { ...v, _base: base } }),
        ),
      publish: async (base) => take(await api<Entry>(act('publish'), { body: { _base: base } })),
      discard: async (base) => take(await api<Entry>(act('discard'), { body: { _base: base } })),
      unpublish: async (base) => take(await api<Entry>(act('unpublish'), { body: { _base: base } })),
      load: async () => take(await api<Entry>(path())),
    },
    onSaved: () => {
      for (const key of ['collection', 'entry-hint', 'translations', 'stats', 'revisions', 'links'])
        void qc.invalidateQueries({ queryKey: [key] });
    },
  });
  // move to the created item's address once it is stored (the guard sees nothing unsaved)
  const created = isNew && !draft.busy && !draft.dirty && !!draft.status.updatedAt;
  useEffect(() => {
    if (created)
      navigate(
        `/collections/${def.name}/${id.current}${locale.code !== schema.defaultLocale ? `?lang=${locale.code}` : ''}`,
        { replace: true, state: { force: true } },
      );
  }, [created, navigate, def.name, locale.code, schema.defaultLocale]);

  const title = plain(value[def.titleField]) || (isNew ? t('new_named', { name: label(def.singular) }) : t('untitled'));
  useCrumbs([{ label: label(def.label), to: `/collections/${def.name}` }, { label: title }]);
  const ctx = useMemo<EditContext>(
    () => ({ locale, defaultLocale: schema.defaultLocale, localizeByDefault: schema.localizeByDefault }),
    [locale, schema],
  );
  const hint = locale.code !== schema.defaultLocale && hints.data ? valuesOf(hints.data, def) : undefined;
  const online = onSite(schema.siteUrl, def, live);

  return (
    <EditProvider value={ctx}>
      <EditorFrame
        draft={draft}
        name={title}
        named={{ fields: def.fields }}
        isNew={isNew}
        // a new item is written in the default language first
        languages={isNew ? undefined : { locales: schema.locales, value: locale.code, onChange: setLocale, states }}
        preview={{ open: previewing, toggle: () => setPreviewing((p) => !p) }}
        viewUrl={online}
        onHistory={isNew ? undefined : () => setShowHistory(true)}
        actions={
          isNew
            ? []
            : [
                {
                  key: 'duplicate',
                  label: t('duplicate'),
                  icon: <Copy />,
                  onSelect: () =>
                    void api<Entry>(`${collection}/${id.current}/duplicate`, { method: 'POST' }).then(
                      (copy) => {
                        void qc.invalidateQueries({ queryKey: ['collection', def.name] });
                        toast.success(t('duplicated'));
                        navigate(`/collections/${def.name}/${copy.id}`);
                      },
                      (x) => toast.error(errorText(x, t('error_network'))),
                    ),
                },
              ]
        }
        onDelete={
          isNew
            ? undefined
            : () =>
                void api(`${collection}/${id.current}`, { method: 'DELETE' }).then(
                  () => {
                    for (const key of ['collection', 'bin', 'stats']) void qc.invalidateQueries({ queryKey: [key] });
                    toast.success(t('moved_to_bin'));
                    navigate(`/collections/${def.name}`, { state: { force: true } });
                  },
                  (x) => toast.error(errorText(x, t('error_network'))),
                )
        }
      />
      <div className="flex flex-1 items-start">
        <div className={cn('min-w-0 flex-1 pb-28 md:pb-6', previewing && wide && 'w-1/2')}>
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5 md:px-6 md:py-6">
            {translation && locale.code !== schema.defaultLocale ? (
              <TranslationBar
                doc={translation}
                locale={locale}
                missing={hint && untranslated(def.fields, hint, value, ctx)}
                onReveal={(path) => setReveal({ path })}
              />
            ) : null}
            <div className="rounded-xl border bg-card p-4 md:p-5">
              <RevealProvider value={reveal}>
                <FieldsForm fields={def.fields} value={value} hint={hint} onChange={setValue} />
              </RevealProvider>
            </div>
          </div>
        </div>
        <PreviewPane
          open={previewing}
          split={wide}
          body={{
            kind: 'entry',
            collection: def.name,
            id: item?.id ?? null,
            locale: locale.code,
            data: value,
          }}
          onlineUrl={online}
          onClose={() => setPreviewing(false)}
        />
      </div>
      {item ? (
        <HistorySheet
          open={showHistory}
          onOpenChange={setShowHistory}
          kind="entry"
          refId={String(item.id)}
          locale={locale.code}
          named={{ fields: def.fields }}
          dirty={draft.dirty}
          onLoad={(v) => setValue(v.data)}
        />
      ) : null}
    </EditProvider>
  );
}

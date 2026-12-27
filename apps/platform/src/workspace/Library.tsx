/*
 * The Artifacts section (DECISIONS.md D198), after Claude's: what to make, then everything made in the chats, each
 * with a view of itself, by kind, in folders, as a grid or a list. What Claude's has for sharing is not here: an
 * artifact stays on this computer.
 */
import {
  ArrowLeft,
  ArrowsDownUp,
  ChartBar,
  Check,
  File,
  Folder,
  FolderSimplePlus,
  GridFour,
  ListBullets,
  MagnifyingGlass,
  Palette,
  PencilSimple,
  Plus,
  Presentation,
  Shapes,
  SidebarSimple,
  Table,
  Trash,
  Wind,
  type Icon,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ReplyMarkdown } from '@frescokit/ui/agents/reply-markdown';
import { Button, buttonClass } from '@frescokit/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@frescokit/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@frescokit/ui/dropdown-menu';
import { EmptyState } from '@frescokit/ui/empty-state';
import { Input } from '@frescokit/ui/input';
import { cn } from '@frescokit/ui/lib/utils';
import { AnimatedSidebarTrigger } from '@frescokit/ui/motion/animated-sidebar';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { FileSkeleton } from '@/Skeletons';
import { framed, KindIcon, rowsOf } from './Artifacts';
import { CHATS, useArtifactFolders, useKeptArtifacts, type ArtifactFolder, type KeptArtifact } from './chats';
import { draftKey, updateDraft } from './drafts';
import { useReplyLabels } from './Thread';

/**
 * What can be made, each in its colour with a line drawn behind it, as in Claude. The only colours of the platform
 * beside its accent: asked for, for this row alone.
 */
const MAKES: [
  'doc' | 'slides' | 'sheet' | 'design' | 'data' | 'board' | 'motion',
  Icon,
  background: string,
  ink: string,
  line: string,
][] = [
  ['doc', File, '#0f3f86', '#a9cbff', 'M-4 62 C14 20 22 84 40 48 S62 20 74 66 S104 30 116 58 S136 40 150 66'],
  ['slides', Presentation, '#66280a', '#ffb58f', 'M8 96 L34 52 L62 78 L96 30 L142 70 M10 24 H60 M10 34 H44'],
  ['sheet', Table, '#0b4d10', '#97e29a', 'M-4 26 H146 M-4 58 H146 M28 -4 V104 M74 -4 V104 M118 -4 V104'],
  ['design', Palette, '#3c2788', '#cbbcff', 'M14 16 H124 V84 H14 Z M8 10 h12 v12 h-12 z M118 78 h12 v12 h-12 z'],
  ['data', ChartBar, '#7a1a1c', '#ffa6a4', 'M14 100 V66 M36 100 V44 M58 100 V74 M80 100 V30 M102 100 V54 M124 100 V18'],
  [
    'board',
    Shapes,
    '#6a1a3c',
    '#ffa9cb',
    'M6 84 C40 88 74 60 128 18 M128 18 l-18 2 M128 18 l-4 18 M22 30 a16 16 0 1 0 1 0',
  ],
  [
    'motion',
    Wind,
    '#034840',
    '#86dccb',
    'M-6 74 C24 54 44 92 74 72 S122 54 148 74 M-6 88 C24 68 44 106 74 86 S122 68 148 88',
  ],
];

function MakeRow() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <section aria-labelledby="lib-new" className="grid gap-3">
      <h2 id="lib-new" className="text-[13px] font-medium text-muted-foreground">
        {t('lib_new')}
      </h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2.5">
        {MAKES.map(([key, Icon, background, ink, line]) => (
          <li key={key}>
            <button
              type="button"
              onClick={() => {
                // before what was being written, which stays
                updateDraft(draftKey(CHATS), (d) => ({ text: `${t(`lib_make_${key}_text`)}${d.text}` }));
                navigate('/chat');
              }}
              className="group grid w-full gap-2 rounded-xl text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <span
                aria-hidden
                className="relative grid h-24 place-items-center overflow-hidden rounded-xl transition-[filter] duration-150 group-hover:brightness-115"
                style={{ background, color: ink }}
              >
                <svg viewBox="0 0 140 96" preserveAspectRatio="none" className="absolute inset-0 size-full opacity-15">
                  <path d={line} fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
                </svg>
                <Icon className="relative size-11" />
              </span>
              <span className="px-0.5">{t(`lib_make_${key}`)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Whether it is on the screen, or near it: what is not draws nothing. */
function useNear<T extends Element>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const seen = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), { rootMargin: '200px' });
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, []);
  return [ref, near] as const;
}

/** The sheet of a view, `width` px wide on the screen, drawn as if it were `of` px. */
function Sheet({ width, of, tall, children }: { width: number; of: number; tall: number; children: ReactNode }) {
  return (
    <span
      className="block h-full overflow-hidden rounded-t-lg border border-b-0 bg-background shadow-lg"
      style={{ width }}
    >
      <span
        className="block origin-top-left rtl:origin-top-right"
        style={{ width: of, height: (tall * of) / width, transform: `scale(${width / of})` }}
      >
        {children}
      </span>
    </span>
  );
}

/** An artifact as it looks, small; nothing in it can be reached. */
function View({ a, small = false }: { a: KeptArtifact; small?: boolean }) {
  const [ref, near] = useNear<HTMLSpanElement>();
  const labels = useReplyLabels();
  const text = useQuery({
    queryKey: ['artifact', a.chat, a.id, a.updatedAt],
    queryFn: () => api<{ text: string }>(`/api/chats/${a.chat}/artifacts/${a.id}`),
    enabled: near,
    staleTime: Infinity,
  }).data?.text;
  const width = small ? 140 : a.kind === 'page' || a.kind === 'drawing' ? 288 : 260;
  let drawn: ReactNode = null;
  if (near && text !== undefined) {
    if (a.kind === 'page' || a.kind === 'drawing')
      drawn = (
        <iframe
          title=""
          tabIndex={-1}
          sandbox="allow-scripts"
          srcDoc={framed(text, a.kind)}
          className="block size-full border-0 bg-white"
        />
      );
    else if (a.kind === 'table')
      drawn = (
        <span className="grid text-[13px]">
          {rowsOf(text.slice(0, 4000), a.path.endsWith('.tsv'))
            .slice(0, 16)
            .map((r, i) => (
              <span key={i} className={cn('flex border-b', i === 0 && 'bg-muted font-medium')}>
                {r.slice(0, 5).map((c, k) => (
                  <span key={k} className="min-w-0 flex-1 truncate border-e px-2.5 py-2">
                    {c}
                  </span>
                ))}
              </span>
            ))}
        </span>
      );
    else if (a.kind === 'document')
      drawn = (
        <div dir="auto" className="px-10 py-8 text-[15px] leading-7">
          <ReplyMarkdown text={text.slice(0, 2500)} labels={labels} />
        </div>
      );
    else
      drawn = (
        <span
          dir="ltr"
          className="block overflow-hidden px-6 py-5 text-start font-mono text-xs leading-5 whitespace-pre"
        >
          {text.slice(0, 2000)}
        </span>
      );
  }
  return (
    // a picture of it: its links, buttons and scripts are for its own page
    <span ref={ref} aria-hidden inert className="pointer-events-none flex h-full justify-center overflow-hidden">
      {drawn ? (
        <Sheet tall={small ? 84 : 156} width={width} of={a.kind === 'page' || a.kind === 'drawing' ? 960 : 560}>
          {drawn}
        </Sheet>
      ) : (
        <span className="grid h-full w-36 place-items-center rounded-t-lg border border-b-0 bg-background">
          <KindIcon kind={a.kind} className="size-6" />
        </span>
      )}
    </span>
  );
}

const keyOf = (a: KeptArtifact) => `${a.chat}:${a.id}`;
const cardBox = 'relative block h-48 overflow-hidden rounded-2xl bg-muted/60 transition-colors group-hover:bg-muted';
const cardLink = 'group block w-full rounded-2xl text-start outline-none focus-visible:ring-2 focus-visible:ring-ring';
const icon = (on = false) =>
  buttonClass('ghost', 'icon-sm', on ? 'bg-accent text-foreground' : 'text-muted-foreground');

export function ArtifactsPage() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const all = useKeptArtifacts();
  const folders = useArtifactFolders();
  const [kind, setKind] = useState<KeptArtifact['kind'] | 'all'>('all');
  const [searching, setSearching] = useState(false);
  const [words, setWords] = useState('');
  const [byName, setByName] = useState(false);
  const [rows, setRows] = useState(() => localStorage.getItem('fk-artifacts-view') === 'list');
  /** The ones picked, while some are being picked. */
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [naming, setNaming] = useState<{ folder?: ArtifactFolder; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const list = useMemo(() => (Array.isArray(all.data) ? all.data : []), [all.data]);
  const made = useMemo(() => (Array.isArray(folders.data) ? folders.data : []), [folders.data]);
  const folder = made.find((f) => f.id === params.get('folder'));
  const q = words.trim().toLowerCase();
  const filed = new Set(made.flatMap((f) => f.items));
  const shown = list
    .filter((a) => (folder ? folder.items.includes(keyOf(a)) : q || kind !== 'all' || !filed.has(keyOf(a))))
    .filter((a) => kind === 'all' || a.kind === kind)
    .filter((a) => !q || `${a.title} ${a.path} ${a.from}`.toLowerCase().includes(q));
  if (byName) shown.sort((a, b) => a.title.localeCompare(b.title, locale));
  const shownFolders = folder || kind !== 'all' ? [] : made.filter((f) => !q || f.name.toLowerCase().includes(q));
  if (byName) shownFolders.sort((a, b) => a.name.localeCompare(b.name, locale));
  const kinds = (['document', 'page', 'drawing', 'table', 'code'] as const).filter((k) =>
    list.some((a) => a.kind === k),
  );

  const [now] = useState(() => Date.now());
  const day = (iso: string) => {
    const days = Math.floor((now - Date.parse(iso)) / 86_400_000);
    if (days < 7) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' }).format(-days, 'day');
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(iso));
  };
  const change = useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onError: (e) => toast.error(t(errorKey(e))),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['chat-artifacts'] });
      void qc.invalidateQueries({ queryKey: ['conversation', CHATS] });
    },
  });
  const chosen = [...(picked ?? [])];
  const move = (to: string | null) =>
    change.mutate(() =>
      api('/api/chats/folders/file', { body: { folder: to, items: chosen } }).then(() => setPicked(null)),
    );
  const name = () => {
    if (!naming?.name.trim()) return;
    const { folder: of, name: n } = naming;
    change.mutate(async () => {
      if (of) await api(`/api/chats/folders/${of.id}`, { method: 'PATCH', body: { name: n } });
      else await api('/api/chats/folders', { body: { name: n, items: chosen } });
      setNaming(null);
      setPicked(null);
    });
  };
  const toggle = (a: KeptArtifact) =>
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(keyOf(a))) next.add(keyOf(a));
      return next;
    });

  const mark = (on: boolean) => (
    <span
      aria-hidden
      className={cn(
        'grid size-5 shrink-0 place-items-center rounded-full border bg-background',
        on && 'border-primary bg-primary text-primary-foreground',
      )}
    >
      {on ? <Check weight="bold" className="size-3" /> : null}
    </span>
  );
  const about = (a: KeptArtifact) => `${t(`art_kind_${a.kind}`)} · ${day(a.updatedAt)}`;
  /** A card, or a row: a link to it, or a box to tick while some are picked. */
  const item = (a: KeptArtifact, className: string, inside: ReactNode) =>
    picked ? (
      <button
        type="button"
        role="checkbox"
        aria-checked={picked.has(keyOf(a))}
        aria-label={a.title}
        className={className}
        onClick={() => toggle(a)}
      >
        {inside}
      </button>
    ) : (
      <Link to={`/chat/${a.chat}?artifact=${a.id}`} aria-label={`${a.title}, ${about(a)}`} className={className}>
        {inside}
      </Link>
    );
  const none = !list.length && !made.length;

  return (
    <>
      <main className="mx-auto grid w-full max-w-6xl content-start gap-8 px-6 pt-8 pb-28">
        <div className="grid gap-4">
          {folder ? (
            <Link
              to="/chat/artifacts"
              className="flex w-fit items-center gap-1.5 rounded-md text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="rtl:-scale-x-100" />
              {t('art_title')}
            </Link>
          ) : null}
          <h1 className="flex items-center gap-2 text-2xl font-medium tracking-tight">
            {/* on a phone the sidebar is a drawer: its way in */}
            <AnimatedSidebarTrigger title={t('toggle_sidebar')} className={cn(icon(), '-ms-2 md:hidden')}>
              <SidebarSimple className="size-4 rtl:-scale-x-100" />
            </AnimatedSidebarTrigger>
            <bdi className="min-w-0 truncate">{folder ? folder.name : t('art_title')}</bdi>
          </h1>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <div role="group" aria-label={t('lib_kinds')} className="flex flex-wrap gap-x-6">
              {(['all', ...kinds] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={kind === k}
                  onClick={() => setKind(k)}
                  className={cn(
                    'border-b py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    kind === k
                      ? 'border-foreground text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t(`lib_${k}`)}
                </button>
              ))}
            </div>
            <div className="ms-auto flex items-center gap-1">
              {searching || words ? (
                <Input
                  autoFocus
                  icon={<MagnifyingGlass />}
                  placeholder={t('art_search')}
                  aria-label={t('art_search')}
                  value={words}
                  onChange={(e) => setWords(e.target.value)}
                  onBlur={() => !words && setSearching(false)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return;
                    setWords('');
                    setSearching(false);
                  }}
                  className="w-56"
                />
              ) : (
                <button
                  type="button"
                  className={icon()}
                  aria-label={t('art_search')}
                  title={t('art_search')}
                  onClick={() => setSearching(true)}
                >
                  <MagnifyingGlass />
                </button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger>
                  <button type="button" className={icon()} aria-label={t('lib_sort')} title={t('lib_sort')}>
                    <ArrowsDownUp />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {([false, true] as const).map((v) => (
                    <DropdownMenuItem key={String(v)} onSelect={() => setByName(v)}>
                      {byName === v ? <Check /> : <span className="size-4" />}
                      {t(v ? 'lib_name' : 'lib_recent')}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <button
                type="button"
                className={icon()}
                aria-label={t(rows ? 'lib_as_grid' : 'lib_as_list')}
                title={t(rows ? 'lib_as_grid' : 'lib_as_list')}
                onClick={() => {
                  localStorage.setItem('fk-artifacts-view', rows ? 'grid' : 'list');
                  setRows(!rows);
                }}
              >
                {rows ? <GridFour /> : <ListBullets />}
              </button>
              {list.length ? (
                <Button
                  size="sm"
                  variant="secondary"
                  className="mx-1"
                  onClick={() => setPicked(picked ? null : new Set())}
                >
                  {t(picked ? 'lib_done' : 'lib_select')}
                </Button>
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger>
                  <button type="button" className={icon()} aria-label={t('lib_new')} title={t('lib_new')}>
                    <Plus />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => navigate('/chat')}>
                    <PencilSimple />
                    {t('chat_new')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setNaming({ name: '' })}>
                    <FolderSimplePlus />
                    {t('lib_folder_new')}
                  </DropdownMenuItem>
                  {folder ? (
                    <DropdownMenuItem onSelect={() => setNaming({ folder, name: folder.name })}>
                      <Folder />
                      {t('ai_conv_rename_short')}
                    </DropdownMenuItem>
                  ) : null}
                  {folder ? (
                    <DropdownMenuItem
                      onSelect={() =>
                        change.mutate(async () => {
                          await api(`/api/chats/folders/${folder.id}`, { method: 'DELETE' });
                          toast.success(t('lib_folder_removed'));
                          navigate('/chat/artifacts');
                        })
                      }
                    >
                      <Trash />
                      {t('lib_folder_remove')}
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {folder || q || kind !== 'all' || picked ? null : <MakeRow />}

        {all.isPending ? (
          <FileSkeleton />
        ) : all.error ? (
          <p className="text-sm text-destructive">{t(errorKey(all.error))}</p>
        ) : none ? (
          <EmptyState icon={<Shapes />} title={t('art_none_title')} description={t('art_none')} />
        ) : !shown.length && !shownFolders.length ? (
          <p role="status" className="py-8 text-center text-sm text-muted-foreground">
            {t(folder && !q && kind === 'all' ? 'lib_folder_empty' : 'art_none_found')}
          </p>
        ) : rows ? (
          <ul className="grid divide-y rounded-xl border">
            {picked
              ? null
              : shownFolders.map((f) => (
                  <li key={f.id}>
                    <Link
                      to={`/chat/artifacts?folder=${f.id}`}
                      className="flex items-center gap-3 px-4 py-2.5 text-sm outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Folder aria-hidden weight="fill" className="size-4 text-muted-foreground" />
                      <bdi className="min-w-0 flex-1 truncate">{f.name}</bdi>
                      <span className="shrink-0 text-xs text-muted-foreground">{t('lib_folder')}</span>
                    </Link>
                  </li>
                ))}
            {shown.map((a) => (
              <li key={keyOf(a)}>
                {item(
                  a,
                  'flex w-full items-center gap-3 px-4 py-2.5 text-start text-sm outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring',
                  <>
                    {picked ? mark(picked.has(keyOf(a))) : <KindIcon kind={a.kind} />}
                    <bdi className="min-w-0 flex-1 truncate">{a.title}</bdi>
                    <span className="shrink-0 text-xs text-muted-foreground">{about(a)}</span>
                  </>,
                )}
              </li>
            ))}
          </ul>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-6 gap-y-7">
            {shown.map((a) => (
              <li key={keyOf(a)} className="min-w-0">
                {item(
                  a,
                  cardLink,
                  <>
                    <span className={cn(cardBox, 'pt-9', picked?.has(keyOf(a)) && 'ring-2 ring-primary')}>
                      <View a={a} />
                      {picked ? <span className="absolute end-3 top-3">{mark(picked.has(keyOf(a)))}</span> : null}
                    </span>
                    <span className="grid gap-0.5 px-2 pt-3">
                      <bdi className="truncate text-sm">{a.title}</bdi>
                      <span className="text-[13px] text-muted-foreground">{day(a.updatedAt)}</span>
                    </span>
                  </>,
                )}
              </li>
            ))}
            {picked
              ? null
              : shownFolders.map((f) => (
                  <li key={f.id} className="min-w-0">
                    <Link to={`/chat/artifacts?folder=${f.id}`} className={cardLink}>
                      <span className={cn(cardBox, 'grid grid-cols-2 grid-rows-2 gap-2 p-3')}>
                        {[0, 1, 2, 3].map((i) => {
                          const a = list.find((x) => keyOf(x) === f.items[i]);
                          return (
                            <span
                              key={i}
                              className={cn(
                                'block min-h-0 overflow-hidden rounded-lg border',
                                a ? 'bg-background pt-2' : 'border-dashed',
                              )}
                            >
                              {a ? <View a={a} small /> : null}
                            </span>
                          );
                        })}
                      </span>
                      <span className="flex items-center gap-3 px-2 pt-3">
                        <Folder aria-hidden weight="fill" className="size-7 shrink-0 text-muted-foreground" />
                        <span className="grid min-w-0 gap-0.5">
                          <bdi className="truncate text-sm">{f.name}</bdi>
                          <span className="text-[13px] text-muted-foreground">
                            {t('lib_folder')} · {day(f.at)}
                          </span>
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
          </ul>
        )}
      </main>
      {picked?.size ? (
        <div className="pointer-events-none sticky bottom-5 z-10 flex justify-center px-4">
          <div
            role="toolbar"
            aria-label={t('lib_select')}
            className="pointer-events-auto flex items-center gap-1.5 rounded-xl border bg-popover py-1.5 ps-4 pe-1.5 shadow-lg"
          >
            <span className="me-2 text-sm tabular-nums">{t('lib_selected', { n: picked.size })}</span>
            <DropdownMenu>
              <DropdownMenuTrigger>
                <button type="button" className={buttonClass('outline', 'sm')}>
                  <Folder />
                  {t('lib_move')}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center">
                {made
                  .filter((f) => f !== folder)
                  .map((f) => (
                    <DropdownMenuItem key={f.id} onSelect={() => move(f.id)}>
                      <Folder />
                      <bdi className="truncate">{f.name}</bdi>
                    </DropdownMenuItem>
                  ))}
                {chosen.some((x) => filed.has(x)) ? (
                  <DropdownMenuItem onSelect={() => move(null)}>
                    <ArrowLeft className="rtl:-scale-x-100" />
                    {t('lib_move_out')}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onSelect={() => setNaming({ name: '' })}>
                  <FolderSimplePlus />
                  {t('lib_folder_new')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" variant="outline" onClick={() => setDeleting(true)}>
              <Trash />
              {t('ai_conv_delete_short')}
            </Button>
          </div>
        </div>
      ) : null}
      <Dialog open={!!naming} onOpenChange={(o) => !o && setNaming(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t(naming?.folder ? 'ai_conv_rename_short' : 'lib_folder_new')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              name();
            }}
          >
            <Input
              autoFocus
              maxLength={80}
              placeholder={t('lib_folder_name')}
              aria-label={t('lib_folder_name')}
              value={naming?.name ?? ''}
              onChange={(e) => setNaming((n) => (n ? { ...n, name: e.target.value } : n))}
            />
            <Button type="submit" size="sm" className="w-fit" disabled={!naming?.name.trim() || change.isPending}>
              {t(naming?.folder ? 'save' : 'lib_folder_make')}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('lib_delete_title', { n: chosen.length })}</AlertDialogTitle>
            <AlertDialogDescription>{t('lib_delete_lead')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                change.mutate(async () => {
                  for (const x of chosen) {
                    const [chat, id] = x.split(':');
                    await api(`/api/chats/${chat}/artifacts/${id}`, { method: 'DELETE' });
                  }
                  setPicked(null);
                })
              }
            >
              {t('ai_conv_delete_short')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

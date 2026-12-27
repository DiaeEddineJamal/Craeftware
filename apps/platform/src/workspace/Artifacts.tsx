/*
 * Artifacts (DECISIONS.md D198), after Claude's desktop app: what either AI makes in a chat, beside it. A document,
 * a page, a drawing, a table or a piece of code, as it looks or as it is written, with every version. The person
 * edits it, brings an earlier version back, or selects a passage and asks for a change. All of them are in one
 * section, with a search.
 */
import {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowRight,
  ArrowsIn,
  ArrowsOut,
  Browser,
  CaretDown,
  Code,
  Copy,
  DownloadSimple,
  FileText,
  MagnifyingGlass,
  PencilSimple,
  Shapes,
  SidebarSimple,
  Table,
  X,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router';
import { ReplyMarkdown } from '@frescokit/ui/agents/reply-markdown';
import { Button, buttonClass } from '@frescokit/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@frescokit/ui/dropdown-menu';
import { EmptyState } from '@frescokit/ui/empty-state';
import { Input } from '@frescokit/ui/input';
import { cn } from '@frescokit/ui/lib/utils';
import { AnimatedSidebarTrigger } from '@frescokit/ui/motion/animated-sidebar';
import { PageHeader } from '@frescokit/ui/page-header';
import { Segmented } from '@frescokit/ui/segmented';
import { Textarea } from '@frescokit/ui/textarea';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { FileSkeleton } from '@/Skeletons';
import { useArtifacts, useKeptArtifacts, type Artifact, type ArtifactKind } from './chats';
import { useReplyLabels } from './Thread';

const FileEditor = lazy(() => import('./FileEditor'));

const ICONS = { document: FileText, page: Browser, drawing: Shapes, table: Table, code: Code };
export function KindIcon({ kind, className }: { kind: ArtifactKind; className?: string }) {
  const Icon = ICONS[kind];
  return <Icon aria-hidden className={cn('size-4 shrink-0 text-muted-foreground', className)} />;
}

/** The versions an answer made, in the thread: a click opens each beside it. */
export function ArtifactCards({ made }: { made: { id: string; n: number }[] }) {
  const { t } = useI18n();
  const artifacts = useArtifacts();
  if (!artifacts) return null;
  const shown = made.flatMap((m) => {
    const a = artifacts.list.find((x) => x.id === m.id);
    return a ? [{ a, n: m.n }] : [];
  });
  if (!shown.length) return null;
  return (
    <ul className="grid w-full max-w-md gap-2">
      {shown.map(({ a, n }) => (
        <li key={a.id}>
          <button
            type="button"
            aria-label={t('art_open', { name: a.title })}
            // the last version, which the person can go on with, unless this one is no longer it
            onClick={() => artifacts.open(a.id, n === a.versions.at(-1)?.n ? undefined : n)}
            className="flex w-full items-center gap-3 rounded-xl border bg-card px-3.5 py-3 text-start outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
              <KindIcon kind={a.kind} className="size-[18px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                <bdi>{a.title}</bdi>
              </span>
              <span className="block text-xs text-muted-foreground">
                {t(`art_kind_${a.kind}`)}
                {n > 1 ? ` · ${t('art_version', { n })}` : ''}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A table's rows, from its text: a quoted cell may hold the separator, a line break or a quote. */
export function rowsOf(text: string, tabs = false): string[][] {
  const separator = tabs ? '\t' : (/^[^\n]*;/.test(text) && !/^[^\n;]*,/.test(text) && ';') || ',';
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const end = () => {
    rows.at(-1)!.push(cell);
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === separator) end();
    else if (ch === '\n') {
      end();
      rows.push([]);
    } else if (ch !== '\r') cell += ch;
  }
  end();
  return rows.filter((r) => r.length > 1 || r[0]);
}
const MAX_ROWS = 500;

function Preview({ cid, a, n, text }: { cid: string; a: Artifact; n: number; text: string }) {
  const { t } = useI18n();
  const labels = useReplyLabels();
  if (a.kind === 'page' || a.kind === 'drawing')
    return (
      <iframe
        key={n}
        title={a.title}
        // an origin of its own: its scripts reach neither the platform nor the network (the server's policy says so too)
        sandbox="allow-scripts"
        src={`/api/chats/${cid}/artifacts/${a.id}/${n}/page`}
        className="min-h-0 w-full flex-1 border-0 bg-white"
      />
    );
  if (a.kind === 'table') {
    const [head = [], ...rows] = rowsOf(text, a.path.endsWith('.tsv'));
    return (
      <div className="min-h-0 flex-1 overflow-auto" tabIndex={0} role="region" aria-label={a.title}>
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 bg-muted">
            <tr>
              {head.map((c, i) => (
                <th key={i} scope="col" dir="auto" className="border-b px-3 py-2 text-start font-medium">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, MAX_ROWS).map((r, i) => (
              <tr key={i} className="border-b last:border-0">
                {head.map((_, k) => (
                  <td key={k} dir="auto" className="px-3 py-1.5 align-top tabular-nums">
                    {r[k]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > MAX_ROWS ? (
          <p className="p-3 text-xs text-muted-foreground">{t('art_rows_more', { n: rows.length - MAX_ROWS })}</p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" tabIndex={0} role="region" aria-label={a.title}>
      {/* a passage selected here can be asked about (Quote.tsx) */}
      <div data-quotable={a.path} dir="auto" className="mx-auto max-w-2xl px-8 py-8 text-[15px] leading-7">
        {/\.txt$/i.test(a.path) ? (
          <p className="whitespace-pre-wrap">{text}</p>
        ) : (
          <ReplyMarkdown text={text} labels={labels} />
        )}
      </div>
    </div>
  );
}

const iconButton = buttonClass('ghost', 'icon-sm', 'text-muted-foreground');

export function ArtifactPanel({
  cid,
  list,
  shown,
  onShow,
  wide,
  onWide,
  onClose,
  busy,
}: {
  cid: string;
  list: Artifact[];
  /** Which one, and which of its versions; none: the last. */
  shown: { id: string; n?: number };
  onShow(shown: { id: string; n?: number }): void;
  wide: boolean;
  onWide(): void;
  onClose(): void;
  /** An AI is at work in this chat: it may be writing it. */
  busy: boolean;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const a = list.find((x) => x.id === shown.id);
  const last = a?.versions.at(-1)?.n ?? 0;
  const n = a?.versions.find((v) => v.n === shown.n)?.n ?? last;
  const [source, setSource] = useState(false);
  /** What is typed, over which version. */
  const [typed, setTyped] = useState<{ id: string; over: number; text: string } | null>(null);
  const editing = !!a && typed?.id === a.id;
  const read = useQuery({
    queryKey: ['artifact', cid, a?.id, n],
    queryFn: () => api<{ text: string }>(`/api/chats/${cid}/artifacts/${a!.id}?n=${n}`),
    enabled: !!a,
    staleTime: Infinity,
  });
  const text = read.data?.text;
  const save = useMutation({
    mutationFn: (v: { id: string; text: string; over: number }) =>
      api(`/api/chats/${cid}/artifacts/${v.id}`, { method: 'PUT', body: { text: v.text, over: v.over } }),
    onSuccess: (_r, v) => {
      setTyped(null);
      onShow({ id: v.id });
      void qc.invalidateQueries({ queryKey: ['chat-artifacts'] });
      return qc.invalidateQueries({ queryKey: ['conversation'] });
    },
    // what is typed stays
    onError: (e) => toast.error(t(errorKey(e))),
  });
  if (!a) return null;
  const at = a.versions.findIndex((v) => v.n === n);
  const go = (by: number) => {
    const next = a.versions[at + by];
    if (next) onShow({ id: a.id, n: next.n === last ? undefined : next.n });
  };
  const copy = () =>
    void navigator.clipboard.writeText(text ?? '').then(
      () => toast.success(t('copied')),
      () => toast.error(t('error_server')),
    );
  const download = () => {
    const url = URL.createObjectURL(new Blob([text ?? '']));
    const link = Object.assign(document.createElement('a'), { href: url, download: a.path.split('/').at(-1) });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const looks = a.kind !== 'code';
  return (
    <section aria-label={t('art_title')} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <div className="flex min-h-12 items-center gap-1 border-b ps-3 pe-2">
        {list.length > 1 && !editing ? (
          <DropdownMenu>
            <DropdownMenuTrigger>
              <button
                type="button"
                title={t('art_others')}
                className="flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <KindIcon kind={a.kind} />
                <bdi className="truncate">{a.title}</bdi>
                <CaretDown aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {list.map((x) => (
                <DropdownMenuItem key={x.id} onSelect={() => onShow({ id: x.id })}>
                  <KindIcon kind={x.kind} />
                  <bdi className="truncate">{x.title}</bdi>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <h2 className="flex min-w-0 items-center gap-2 px-1.5 text-sm font-medium">
            <KindIcon kind={a.kind} />
            <bdi className="truncate">{a.title}</bdi>
          </h2>
        )}
        <span className="ms-auto flex shrink-0 items-center">
          {editing ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setTyped(null)}>
                {t('cancel')}
              </Button>
              <Button
                size="sm"
                className="ms-1 me-1"
                disabled={busy || save.isPending || !typed.text.trim() || typed.text === text}
                onClick={() => save.mutate(typed)}
              >
                {t('save')}
              </Button>
            </>
          ) : (
            <>
              {looks ? (
                <Segmented
                  className="me-1"
                  label={t('art_shows')}
                  value={source ? 'source' : 'look'}
                  onChange={(v) => setSource(v === 'source')}
                  options={[
                    { value: 'look', label: t('art_look') },
                    { value: 'source', label: t('art_source') },
                  ]}
                />
              ) : null}
              {n === last ? (
                <button
                  type="button"
                  className={iconButton}
                  aria-label={t('art_edit')}
                  title={busy ? t('art_busy') : t('art_edit')}
                  disabled={busy || text === undefined}
                  onClick={() => setTyped({ id: a.id, over: n, text: text! })}
                >
                  <PencilSimple />
                </button>
              ) : null}
              <button
                type="button"
                className={iconButton}
                aria-label={t('art_copy')}
                title={t('art_copy')}
                onClick={copy}
              >
                <Copy />
              </button>
              <button
                type="button"
                className={iconButton}
                aria-label={t('ai_img_download')}
                title={t('ai_img_download')}
                onClick={download}
              >
                <DownloadSimple />
              </button>
            </>
          )}
          <button
            type="button"
            className={cn(iconButton, 'max-md:hidden')}
            aria-label={t(wide ? 'art_narrow' : 'art_wide')}
            title={t(wide ? 'art_narrow' : 'art_wide')}
            onClick={onWide}
          >
            {wide ? <ArrowsIn /> : <ArrowsOut />}
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label={t('art_close')}
            title={t('art_close')}
            onClick={onClose}
          >
            <X />
          </button>
        </span>
      </div>
      {text === undefined ? (
        read.error ? (
          <p className="p-6 text-sm text-muted-foreground">{t(errorKey(read.error))}</p>
        ) : (
          <FileSkeleton />
        )
      ) : editing && a.kind === 'document' ? (
        <Textarea
          autoFocus
          dir="auto"
          aria-label={a.title}
          value={typed.text}
          onChange={(e) => setTyped({ ...typed, text: e.target.value })}
          className="min-h-0 flex-1 resize-none rounded-none border-0 px-8 py-6 text-[15px] leading-7 shadow-none focus-visible:ring-0"
        />
      ) : editing || source || !looks ? (
        <div className="min-h-0 flex-1" dir="ltr">
          <Suspense fallback={<FileSkeleton />}>
            <FileEditor
              key={`${a.id}:${editing ? 'edit' : n}`}
              path={`chat/${cid}/${editing ? 'edit' : n}/${a.path}`}
              value={editing ? typed.text : text}
              readOnly={editing ? undefined : t('art_read_only')}
              onChange={(v) => setTyped((now) => (now ? { ...now, text: v } : now))}
              onSave={() => typed && !busy && typed.text !== text && save.mutate(typed)}
            />
          </Suspense>
        </div>
      ) : (
        <Preview cid={cid} a={a} n={n} text={text} />
      )}
      {a.versions.length > 1 && !editing ? (
        <div className="flex min-h-11 items-center gap-1 border-t px-2 text-xs text-muted-foreground">
          <button
            type="button"
            className={iconButton}
            aria-label={t('art_before')}
            title={t('art_before')}
            disabled={at <= 0}
            onClick={() => go(-1)}
          >
            <ArrowLeft className="rtl:-scale-x-100" />
          </button>
          <span className="tabular-nums">{t('art_version_of', { n: at + 1, of: a.versions.length })}</span>
          <button
            type="button"
            className={iconButton}
            aria-label={t('art_after')}
            title={t('art_after')}
            disabled={n === last}
            onClick={() => go(1)}
          >
            <ArrowRight className="rtl:-scale-x-100" />
          </button>
          <span className="min-w-0 truncate">{t(a.versions[at]?.by === 'you' ? 'art_by_you' : 'art_by_ai')}</span>
          {n !== last ? (
            <Button
              size="xs"
              variant="outline"
              className="ms-auto"
              disabled={busy || save.isPending || text === undefined}
              onClick={() => save.mutate({ id: a.id, text: text!, over: last })}
            >
              <ArrowCounterClockwise />
              {t('art_restore')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** The way back to the sidebar on a phone, where it is a drawer. */
export function ChatHeader({ title, actions }: { title: React.ReactNode; actions?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <PageHeader
      crumbs={
        <AnimatedSidebarTrigger
          title={t('toggle_sidebar')}
          className={buttonClass('ghost', 'icon-sm', '-ms-2 text-muted-foreground md:hidden')}
        >
          <SidebarSimple className="size-4 rtl:-scale-x-100" />
        </AnimatedSidebarTrigger>
      }
      title={title}
      actions={actions}
    />
  );
}

/** Every artifact of every chat, the last changed first. */
export function ArtifactsPage() {
  const { t, locale } = useI18n();
  const all = useKeptArtifacts();
  const [words, setWords] = useState('');
  const q = words.trim().toLowerCase();
  const shown = (all.data ?? []).filter((a) => !q || `${a.title} ${a.path} ${a.from}`.toLowerCase().includes(q));
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  return (
    <>
      <ChatHeader title={t('art_title')} />
      <main className="mx-auto grid w-full max-w-4xl content-start gap-6 px-6 py-8">
        {all.data?.length ? (
          <>
            <Input
              icon={<MagnifyingGlass />}
              placeholder={t('art_search')}
              aria-label={t('art_search')}
              value={words}
              onChange={(e) => setWords(e.target.value)}
            />
            {shown.length ? (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((a) => (
                  <li key={`${a.chat}:${a.id}`} className="min-w-0">
                    <Link
                      to={`/chat/${a.chat}?artifact=${a.id}`}
                      className="grid h-full content-start gap-3 rounded-xl border bg-card p-4 outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <KindIcon kind={a.kind} className="size-5" />
                      <span className="grid min-w-0 gap-1">
                        <span className="truncate text-sm font-medium">
                          <bdi>{a.title}</bdi>
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {t(`art_kind_${a.kind}`)} · {day.format(new Date(a.updatedAt))}
                        </span>
                        <span className="truncate text-xs text-foreground-subtle">
                          <bdi>{a.from || t('chat_untitled')}</bdi>
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                {t('art_none_found')}
              </p>
            )}
          </>
        ) : all.isPending ? (
          <FileSkeleton />
        ) : all.error ? (
          <p className="text-sm text-destructive">{t(errorKey(all.error))}</p>
        ) : (
          <EmptyState
            icon={<Shapes />}
            title={t('art_none_title')}
            description={t('art_none')}
            action={
              <Link to="/chat" className={buttonClass('default', 'sm')}>
                {t('chat_new')}
              </Link>
            }
          />
        )}
      </main>
    </>
  );
}

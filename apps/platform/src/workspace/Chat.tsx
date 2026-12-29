/*
 * Chat (DECISIONS.md D198), the second of Sinopis's places: talking with either AI, with no project. The conversation
 * and its message box are Code's (AiHelper.tsx, `Session`); what is made shows beside it (Artifacts.tsx).
 */
import {
  Archive,
  BookmarkSimple,
  Brain,
  ChatCircleDots,
  CircleNotch,
  CirclesFour,
  CodeSimple,
  DotsThree,
  Ghost,
  MagnifyingGlass,
  NotePencil,
  PencilSimple,
  Shapes,
  Trash,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { Button, buttonClass } from '@craeftware/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@craeftware/ui/dropdown-menu';
import { Input } from '@craeftware/ui/input';
import { setSoundsMuted, SoundProvider } from '@craeftware/ui/lib/sound';
import { cn } from '@craeftware/ui/lib/utils';
import {
  AnimatedSidebarContent,
  AnimatedSidebarHeader,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuButton,
  AnimatedSidebarMenuItem,
  useAnimatedSidebar,
} from '@craeftware/ui/motion/animated-sidebar';
import { ResizeHandle, useStoredWidth } from '@craeftware/ui/resize-handle';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useConfirm } from '@/Confirm';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { SinopisSkeleton } from '@/Skeletons';
import { ageOf, Session, Setup, useClis } from './AiHelper';
import { ArchivedDialog, useArchive } from './Archived';
import { ArtifactPanel, ChatHeader, forgetTyped } from './Artifacts';
import { DidNotFinish, didNotEnd, Unread, type ConvSummary } from './Atelier';
import { AttachmentsProvider } from './Attachments';
import { ArtifactsCtx, CHATS, convPath, type Artifact, type ClientLook, useSpaces } from './chats';
import { LookDot, MoveToSpace } from './Spaces';
import { draftKey, updateDraft } from './drafts';
import { useForgeSettings } from './forge-settings';
import { useChatAsks } from './Asks';
import { useUnread } from './News';
import { MessageHits } from './Search';
import { ToCodeDialog } from './ToCode';

/** The narrowest the conversation gets beside an artifact. */
const CONVERSATION_MIN = 360;
const NEW_PRIVATE = 'private';

type OpenChat = {
  title: string;
  private?: boolean;
  forgetful?: boolean;
  space?: string;
  look?: ClientLook | null;
  artifacts: Artifact[];
  turns: { id: string; outcome: string; artifacts?: { id: string; n: number }[] }[];
  job?: unknown;
};

export function ChatPage() {
  const { cid } = useParams();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const clis = useClis();
  const { sounds } = useForgeSettings().effective;
  useEffect(() => setSoundsMuted(!sounds), [sounds]);
  // read by Session, under the same key
  const read = useQuery({
    queryKey: ['conversation', CHATS, cid],
    queryFn: () => api<OpenChat>(`/api/projects/${CHATS}/conversations/${cid}`),
    enabled: !!cid,
  });
  const chat = read.data;
  const isPrivate = cid ? chat?.private === true : params.has(NEW_PRIVATE);
  const [forgetful, setForgetful] = useState(false);
  // the space it is in, or begins in (D213)
  const space = cid ? chat?.space : isPrivate ? undefined : (params.get('space') ?? undefined);
  const inSpace = useSpaces(!!space).data?.find((x) => x.id === space);
  // the client whose look it takes (D212): its own, else its space's
  const [newLook, setNewLook] = useState<string | null>(null);
  if (cid && newLook) setNewLook(null);
  const look = cid ? (chat?.look?.own ? chat.look.project : null) : newLook;
  const ofSpace = inSpace?.look?.name;
  const setLook = (project: string | null) => {
    if (!cid) return setNewLook(project);
    void api(`/api/chats/${cid}/look`, { method: 'PUT', body: { project } })
      .then(() => {
        void qc.invalidateQueries({ queryKey: ['conversation', CHATS, cid] });
        // drawn again with it
        for (const queryKey of [
          ['artifact', cid],
          ['artifact-look', cid],
          ['artifact-file', cid],
        ])
          void qc.invalidateQueries({ queryKey });
      })
      .catch((e) => toast.error(t(errorKey(e))));
  };

  // a private chat is gone once the person leaves it
  const leaving = useRef<string | null>(null);
  const privateId = cid && chat?.private ? cid : null;
  useEffect(() => {
    leaving.current = privateId;
    if (!privateId) return;
    return () => {
      // after React has put the page back, as it does twice in development
      leaving.current = null;
      setTimeout(() => {
        if (leaving.current === privateId) return;
        updateDraft(draftKey(CHATS, privateId), () => ({ text: '', items: [] }));
        forgetTyped(privateId);
        void api(`/api/projects/${CHATS}/conversations/${privateId}`, { method: 'DELETE' }).catch(() => {});
        qc.removeQueries({ queryKey: ['conversation', CHATS, privateId] });
      }, 0);
    };
  }, [privateId, qc]);

  // its AI's questions (D207), and the way to send it something from the panel beside
  const [asks, answered] = useChatAsks();
  const sender = useRef<((text: string, note: string) => void) | null>(null);
  const list = useMemo(() => chat?.artifacts ?? [], [chat]);
  const [shown, setShown] = useState<{ cid: string; id: string; n?: number } | null>(null);
  const [wide, setWide] = useState(false);
  // one opened here, or asked for by the library's link
  const asked = params.get('artifact');
  const wanted = shown?.cid === cid ? shown : asked ? { id: asked } : null;
  const open = wanted && list.some((a) => a.id === wanted.id) ? wanted : null;
  const shut = () => {
    setWide(false);
    setShown(null);
    if (asked) setParams({}, { replace: true });
  };
  const show = useCallback((id: string, n?: number) => cid && setShown({ cid, id, n }), [cid]);
  const opener = useMemo(() => ({ list, open: show }), [list, show]);
  // what an answer makes opens by itself; what the chat had already waits for a click
  const known = useRef<{ cid?: string; turns: Set<string> } | null>(null);
  useEffect(() => {
    if (!chat || !cid) return;
    const over = chat.turns.filter((x) => x.outcome !== 'working');
    const before = known.current?.cid === cid ? known.current.turns : null;
    const made = before ? over.filter((x) => !before.has(x.id)).findLast((x) => x.artifacts?.length) : undefined;
    known.current = { cid, turns: new Set(over.map((x) => x.id)) };
    if (made) setShown({ cid, id: made.artifacts!.at(-1)!.id });
  }, [chat, cid]);

  const panel = useStoredWidth('fk-chat-artifact-width', 560, 340, 4000);
  const [row, setRow] = useState(0);
  const watchRow = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const seen = new ResizeObserver(() => setRow(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const room = row || window.innerWidth;
  const max = Math.max(panel.min, room - CONVERSATION_MIN);
  // too narrow for the two: the artifact alone, its close goes back to the conversation
  const alone = wide || room < panel.min + CONVERSATION_MIN;
  const [toCode, setToCode] = useState<{ ask?: string } | null>(null);
  const draft = draftKey(CHATS, cid ?? (isPrivate ? NEW_PRIVATE : undefined));

  // deleted, or a private one that was left
  if (cid && !chat && read.error instanceof PlatformError && read.error.status === 404)
    return <Navigate to="/chat" replace />;
  if (clis.isPending) return <SinopisSkeleton begun={!!cid} />;
  return (
    <SoundProvider enabled>
      <AttachmentsProvider draft={draft}>
        <ArtifactsCtx.Provider value={opener}>
          <div ref={watchRow} className="flex h-svh w-full min-w-0 overflow-hidden">
            {/* kept while an artifact takes all the room: what it is doing goes on */}
            <div
              className={cn('@container/chat flex min-h-0 min-w-0 flex-1 flex-col', open && alone && 'hidden')}
              style={open ? ({ '--bar-end': '0px' } as CSSProperties) : undefined}
            >
              <ChatHeader
                title={
                  <>
                    {inSpace ? (
                      <Link
                        to={`/chat/spaces/${inSpace.id}`}
                        className="flex min-w-0 shrink items-center gap-1.5 font-normal text-muted-foreground hover:text-foreground"
                      >
                        <LookDot accent={inSpace.look?.accent} />
                        <bdi className="truncate">{inSpace.name}</bdi>
                        <span aria-hidden>/</span>
                      </Link>
                    ) : null}
                    <span className="truncate">
                      <bdi>{cid ? chat?.title || t('chat_untitled') : t('chat_new')}</bdi>
                    </span>
                    {isPrivate ? (
                      <span className="flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground">
                        <Ghost aria-hidden className="size-3.5" />
                        {t('chat_private')}
                      </span>
                    ) : null}
                  </>
                }
                actions={
                  <span className="flex items-center gap-1.5">
                    {cid ? (
                      <>
                        {list.length ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-pressed={!!open}
                            title={t('art_title')}
                            className={cn(open && 'bg-accent')}
                            onClick={() => (open ? shut() : show(list.at(-1)!.id))}
                          >
                            <Shapes />
                            <InRoom>{t('art_title')}</InRoom>
                          </Button>
                        ) : null}
                        <Button variant="ghost" size="sm" title={t('chat_to_code')} onClick={() => setToCode({})}>
                          <CodeSimple />
                          <InRoom>{t('chat_to_code')}</InRoom>
                        </Button>
                      </>
                    ) : (
                      <Link
                        to={isPrivate ? '/chat' : `/chat?${NEW_PRIVATE}`}
                        replace
                        aria-current={isPrivate ? 'true' : undefined}
                        title={t(isPrivate ? 'chat_private_off' : 'chat_private_on')}
                        className={buttonClass('ghost', 'sm', isPrivate ? 'bg-accent' : '')}
                      >
                        <Ghost />
                        {t('chat_private')}
                      </Link>
                    )}
                  </span>
                }
              />
              {clis.ready.length ? (
                <Session
                  key={cid ?? (isPrivate ? NEW_PRIVATE : `new${space ?? ''}`)}
                  projectId={CHATS}
                  cid={cid}
                  clis={clis.ready}
                  chat={{
                    draft,
                    private: isPrivate,
                    forgetful: cid ? chat?.forgetful === true : forgetful,
                    ...(cid || isPrivate ? {} : { setForgetful, space: inSpace?.id }),
                    ...(isPrivate ? {} : { look: { project: look, ofSpace, set: setLook } }),
                    onCode: (ask) => setToCode({ ask }),
                    sender,
                  }}
                  asks={asks.filter((x) => x.conversation === cid)}
                  onAsked={answered}
                />
              ) : (
                <main className="flex-1 overflow-y-auto">
                  <Setup clis={clis.data ?? []} />
                </main>
              )}
            </div>
            {open && cid ? (
              <div
                className={cn('relative flex min-h-0 min-w-0 flex-col border-s', alone ? 'flex-1' : 'shrink-0')}
                // beside the conversation, nothing of the bar's start stands over it (D203)
                style={
                  alone ? undefined : ({ width: Math.min(panel.width, max), '--bar-start': '0px' } as CSSProperties)
                }
              >
                {alone ? null : (
                  <ResizeHandle
                    edge="start"
                    width={Math.min(panel.width, max)}
                    min={panel.min}
                    max={max}
                    onResize={panel.setWidth}
                    onReset={panel.reset}
                    label={t('art_resize')}
                    className="start-0 -translate-x-1/2 rtl:translate-x-1/2"
                  />
                )}
                <ArtifactPanel
                  key={cid}
                  cid={cid}
                  list={list}
                  shown={open}
                  onShow={({ id, n }) => show(id, n)}
                  wide={wide}
                  onWide={() => setWide(!wide)}
                  onClose={shut}
                  busy={!!chat?.job}
                  onFix={(text, note) => sender.current?.(text, note)}
                />
              </div>
            ) : null}
          </div>
        </ArtifactsCtx.Provider>
      </AttachmentsProvider>
      {cid ? <ToCodeDialog cid={cid} ask={toCode?.ask} open={!!toCode} onClose={() => setToCode(null)} /> : null}
    </SoundProvider>
  );
}

/** The words of a header's button, only heard where an open artifact leaves the chat no room for them. */
const InRoom = ({ children }: { children: string }) => <span className="sr-only @xl/chat:not-sr-only">{children}</span>;

function ChatRow({ c, on, onRename, onMove }: { c: ConvSummary; on: boolean; onRename(): void; onMove(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useAnimatedSidebar();
  const archive = useArchive();
  const title = c.title || t('chat_untitled');
  const at = `/api/projects/${CHATS}/conversations/${c.id}`;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['conversations', CHATS] });
  const failed = (e: unknown) => toast.error(t(errorKey(e)));
  const leave = () => on && navigate('/chat');
  const unread = useUnread();
  const [dialog, ask] = useConfirm();
  const remove = async () => {
    // with its messages and what was made in it (D202)
    const words = { title: t('ai_conv_delete_title', { title }), lead: t('chat_delete_lead') };
    if (!(await ask({ ...words, yes: t('ai_conv_delete_short') }))) return;
    void api(at, { method: 'DELETE' })
      .then(() => {
        updateDraft(draftKey(CHATS, c.id), () => ({ text: '', items: [] }));
        forgetTyped(c.id);
        void qc.invalidateQueries({ queryKey: ['chat-artifacts'] });
        refresh();
        leave();
      })
      .catch(failed);
  };
  return (
    <li
      className={cn(
        'group flex h-8 items-center rounded-md transition-colors hover:bg-accent/60 has-[[aria-expanded=true]]:bg-accent/60',
        on && 'bg-accent',
      )}
    >
      {dialog}
      <Link
        to={convPath(CHATS, c.id)}
        aria-current={on ? 'page' : undefined}
        title={title}
        onClick={() => isMobile && setOpenMobile(false)}
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md ps-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <bdi className="truncate">{title}</bdi>
        {c.asking ? (
          // its AI waits for an answer (D207)
          <ChatCircleDots
            role="img"
            aria-label={t('atelier_conv_asking')}
            weight="fill"
            className="ms-auto size-3.5 shrink-0 text-warning"
          />
        ) : c.running ? (
          <CircleNotch
            role="img"
            aria-label={t('atelier_conv_running')}
            className="ms-auto size-3.5 shrink-0 text-primary motion-safe:animate-spin"
          />
        ) : unread(CHATS, c) ? (
          <span className="ms-auto flex">{didNotEnd(c) ? <DidNotFinish /> : <Unread />}</span>
        ) : null}
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger>
          <button
            type="button"
            aria-label={t('chat_more', { title })}
            className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
          >
            <DotsThree weight="bold" className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={onRename}>
            <PencilSimple />
            {t('ai_conv_rename_short')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onMove}>
            <CirclesFour />
            {t('space_move')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              void api(at, { method: 'PATCH', body: { pinned: !c.pinned } })
                .then(refresh)
                .catch(failed)
            }
          >
            <BookmarkSimple />
            {t(c.pinned ? 'atelier_unpin' : 'atelier_pin')}
          </DropdownMenuItem>
          {c.running ? null : (
            <DropdownMenuItem
              onSelect={() =>
                c.archived ? archive.back(CHATS, c.id) : void archive.away(CHATS, c).then((done) => done && leave())
              }
            >
              <Archive />
              {t(c.archived ? 'archive_back' : 'archive_do')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => void remove()}>
            <Trash />
            {t('ai_conv_delete_short')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function RenameRow({ c, onDone }: { c: ConvSummary; onDone(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [title, setTitle] = useState(c.title);
  const over = useRef(false);
  const end = (save: boolean) => {
    if (over.current) return;
    over.current = true;
    onDone();
    if (!save || !title.trim() || title.trim() === c.title) return;
    void api(`/api/projects/${CHATS}/conversations/${c.id}`, { method: 'PATCH', body: { title } })
      .catch((e) => toast.error(t(errorKey(e))))
      .finally(() => {
        void qc.invalidateQueries({ queryKey: ['conversations', CHATS] });
        void qc.invalidateQueries({ queryKey: ['conversation', CHATS, c.id] });
      });
  };
  return (
    <li>
      <Input
        autoFocus
        value={title}
        maxLength={120}
        aria-label={t('ai_conv_rename_short')}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => end(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') end(true);
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          end(false);
        }}
      />
    </li>
  );
}

/** Chat's part of the platform's sidebar: a new one, Search, Artifacts, Memory, then the chats by their age. */
export function ChatNav({ cid, pathname }: { cid?: string; pathname: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [moving, setMoving] = useState<ConvSummary | null>(null);
  const [archived, setArchived] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const chats = useQuery({
    queryKey: ['conversations', CHATS],
    // asked for again by News, for every place (D205)
    queryFn: () => api<ConvSummary[]>(`/api/projects/${CHATS}/conversations`),
  });
  const all = useMemo(() => (Array.isArray(chats.data) ? chats.data : []), [chats.data]);
  const q = query.trim().toLowerCase();
  const seen = all.filter((c) => (q ? (c.title || '').toLowerCase().includes(q) : !c.archived));
  const groups: [MessageKey, ConvSummary[]][] = [
    ['chat_pinned', seen.filter((c) => c.pinned)],
    ...(['today', 'week', 'older'] as const).map((age): [MessageKey, ConvSummary[]] => [
      `chat_${age}`,
      seen.filter((c) => !c.pinned && ageOf(c.updatedAt) === age),
    ]),
  ];
  const place = (to: string, label: MessageKey, icon: React.ReactNode) => (
    <AnimatedSidebarMenuItem>
      <AnimatedSidebarMenuButton
        icon={icon}
        href={to}
        navigate={navigate}
        isActive={pathname === to || (to === '/chat/spaces' && pathname.startsWith(`${to}/`))}
      >
        {t(label)}
      </AnimatedSidebarMenuButton>
    </AnimatedSidebarMenuItem>
  );
  return (
    <nav aria-label={t('chat_chats')} className="flex min-h-0 flex-1 flex-col">
      <MoveToSpace c={moving} onClose={() => setMoving(null)} />
      <AnimatedSidebarHeader className="pt-0">
        <AnimatedSidebarMenu>
          {place('/chat', 'chat_new', <NotePencil />)}
          <AnimatedSidebarMenuItem>
            <AnimatedSidebarMenuButton
              icon={<MagnifyingGlass />}
              closeOnSelect={false}
              onSelect={() => {
                setSearching(true);
                requestAnimationFrame(() => box.current?.focus());
              }}
            >
              {t('search')}
            </AnimatedSidebarMenuButton>
          </AnimatedSidebarMenuItem>
          {place('/chat/spaces', 'space_title', <CirclesFour />)}
          {place('/chat/artifacts', 'art_title', <Shapes />)}
          {place('/chat/memory', 'chat_mem_title', <Brain />)}
        </AnimatedSidebarMenu>
        {searching || query ? (
          <Input
            ref={box}
            autoFocus
            icon={<MagnifyingGlass />}
            placeholder={t('chat_search')}
            aria-label={t('chat_search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => !query && setSearching(false)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              setQuery('');
              setSearching(false);
            }}
            className="mt-1"
          />
        ) : null}
      </AnimatedSidebarHeader>
      <AnimatedSidebarContent className="pb-3">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 px-2 pt-2">
          {groups.map(([label, list]) =>
            list.length ? (
              <section key={label} aria-label={t(label)}>
                <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{t(label)}</h3>
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-px">
                  {list.map((c) =>
                    renaming === c.id ? (
                      <RenameRow key={c.id} c={c} onDone={() => setRenaming(null)} />
                    ) : (
                      <ChatRow
                        onMove={() => setMoving(c)}
                        key={c.id}
                        c={c}
                        on={c.id === cid}
                        onRename={() => setRenaming(c.id)}
                      />
                    ),
                  )}
                </ul>
              </section>
            ) : null,
          )}
          {chats.isSuccess && !all.length ? (
            <p className="px-2 text-xs text-pretty text-foreground-subtle">{t('chat_none')}</p>
          ) : null}
          {searching || query ? <MessageHits query={query} where="chat" /> : null}
          {all.some((c) => c.archived) && !q ? (
            <button
              type="button"
              onClick={() => setArchived(true)}
              className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Archive aria-hidden className="size-4" />
              {t('archive_title')}
            </button>
          ) : null}
        </div>
      </AnimatedSidebarContent>
      <ArchivedDialog chats open={archived} onClose={() => setArchived(false)} cid={cid} />
    </nav>
  );
}

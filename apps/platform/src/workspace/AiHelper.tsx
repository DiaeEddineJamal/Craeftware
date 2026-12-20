/*
 * "Help me write this" (BRIEF §6, DECISIONS.md D65–D69, D103–D105): shown only when Claude Code or
 * the Codex CLI is installed and signed in here. It is the Atelier (`/atelier/:id/:conversation`, D115):
 * the project's conversations on one side, the open one on the other, drawn with Rare UI's AI kit.
 * A conversation is the platform's, not a CLI's, so Claude Code and Codex share it: either can take the
 * next turn with everything said before. Turns work on one copy of the project until its changes are
 * applied (only the files ticked and allowed) or discarded.
 */
import {
  Brain,
  DownloadSimple,
  FloppyDisk,
  Browsers,
  ChatCircle,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  SidebarSimple,
  TerminalWindow,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { SIDEBAR_MORPH_TRANSITION } from '@frescokit/ui/motion/animated-sidebar/motion';
import { ProjectSwitcher, rememberAtelierProject } from './Atelier';
import { ContextPanel } from './Context';
import {
  AttachButton,
  AttachmentCards,
  AttachmentsProvider,
  attachedFiles,
  attachmentsText,
  useAttachFiles,
  useAttachments,
} from './Attachments';
import { BrowserPanel, type BrowserCommand } from './Browser';
import { ContextMeter, LimitRows } from './Usage';
import { TerminalDock } from './Terminal';
import { ConnectorsMenu, useActiveConnectors } from './Connectors';
import { AgentMenu, SkillMenu, useAtelierChoice, useModels, useSkillMenu, useSkills } from './Choices';
import { ResizeHandle, useStoredWidth } from '@frescokit/ui/resize-handle';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Button, buttonClass } from '@frescokit/ui/button';
import { Input } from '@frescokit/ui/input';
import { Loader } from '@frescokit/ui/loader';
import { Checkbox } from '@frescokit/ui/motion/checkbox';
import { Crumb, PageHeader } from '@frescokit/ui/page-header';
import { Badge } from '@frescokit/ui/reui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@frescokit/ui/tooltip';
import { AiStatus, type AiStatusState } from '@frescokit/ui/rare/ai-status';
import { DeleteButton } from '@frescokit/ui/rare/delete-button';
import MatrixOrb from '@frescokit/ui/rare/matrix-orb';
import { PromptBox } from '@frescokit/ui/rare/prompt-box';
import { StreamingResponse, type StreamingResponseLabels } from '@frescokit/ui/rare/streaming-response';
import { ImageGeneration, type ImageGenerationMessages } from '@frescokit/ui/motion/image-generation';
import { AgentProgress } from '@frescokit/ui/agents/loading-states/agent-progress';
import { useTheme } from '@frescokit/ui/theme/theme';
import { ThinkingOrb, type OrbState } from 'thinking-orbs';
import { WebSearch, type WebSearchLabels, type WebSource } from '@frescokit/ui/rare/web-search';
import { FRESCOKIT_ACCENT } from '@frescokit/ui/theme/brand';
import { toast } from '@frescokit/ui/toast';
import { cn } from '@frescokit/ui/lib/utils';
import { api, errorKey, PlatformError, type ProjectSummary } from '@/api';
import { relativeTime } from '@/format';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useJob } from '@/jobs';
import { DiffView } from '@/workspace/DiffView';

type CliName = 'claude' | 'codex';
export type Cli = { name: CliName; label: string; version: string; signedIn: boolean; method: string | null };
type Change = { path: string; kind: 'added' | 'changed' | 'deleted'; allowed: boolean; reason?: string; diff: string };
type Outcome = 'working' | 'pending' | 'applied' | 'discarded' | 'failed' | 'stopped';
type Turn = {
  id: string;
  at: string;
  cli: CliName;
  prompt: string;
  web: boolean;
  said: string[];
  actions: string[];
  files: { path: string; kind: Change['kind'] }[];
  outcome: Outcome;
  applied?: string[];
  model?: string;
  effort?: string;
  skill?: string;
  usage?: { input: number; output: number; cost?: number; model?: string; window?: number };
  memory?: string[];
  images?: string[];
};
type Conversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  turns: Turn[];
  run: string | null;
  review: { run: string; changes: Change[] } | null;
  compactedAt?: string;
};
type Summary = { id: string; title: string; createdAt: string; updatedAt: string; turns: number; clis: CliName[] };

const LIST_KEY = 'fk-platform-ai-list';

const CLI_LABEL: Record<CliName, string> = { claude: 'Claude Code', codex: 'Codex CLI' };

/** The run's id, from its first activity line (`run <id>`), for Stop. */
export const runOf = (lines: string[]) => lines.find((l) => l.startsWith('run '))?.slice(4) ?? null;

// a tool line from the server's activity: Claude Code's "<Tool> <path|pattern|query|url>", Codex's
// "<kind> <path>" and "$ <command>"; everything else is the AI talking
const TOOL =
  /^(Read|Edit|MultiEdit|Write|Glob|Grep|LS|WebSearch|WebFetch|TodoWrite|Task|NotebookEdit|ToolSearch|MCP|add|update|delete|edit)(?: (.*))?$/;

export type Activity = {
  /** What the AI said, in order: the streamed answer. */
  text: string;
  /** What it is doing now, from its last tool line. */
  state: 'thinking' | 'researching' | 'analyzing' | 'writing';
  /** The file or address it is on. */
  detail?: string;
  /** Its last web search, and the pages it opened. */
  query?: string;
  pages: string[];
};

/** Reads the activity lines into the thread's parts (D104). */
export function readActivity(lines: string[]): Activity {
  const said: string[] = [];
  const pages: string[] = [];
  let query: string | undefined;
  let state: Activity['state'] = 'thinking';
  let detail: string | undefined;
  for (const line of lines) {
    if (line.startsWith('run ') || line.startsWith('usage {') || line.startsWith('image ')) continue;
    if (line.startsWith('$ ')) {
      state = 'analyzing';
      detail = line.slice(2);
      continue;
    }
    const tool = TOOL.exec(line);
    if (!tool) {
      // memory lines are saved, not shown (D115)
      const text = line
        .split(/\r?\n/)
        .filter((l) => !/^\s*MEMORY:/.test(l))
        .join('\n')
        .trim();
      if (text) said.push(text);
      continue;
    }
    const [, name, arg] = tool as unknown as [string, string, string | undefined];
    detail = arg;
    if (name === 'WebSearch') {
      state = 'researching';
      query = arg;
    } else if (name === 'WebFetch') {
      state = 'researching';
      if (arg && !pages.includes(arg)) pages.push(arg);
    } else if (/^(Read|Glob|Grep|LS)$/.test(name)) state = 'analyzing';
    else state = 'writing';
  }
  return { text: said.join('\n\n'), state, detail, query, pages };
}

/** Today, this week (the last 7 days) or older, for grouping the list. */
export function ageOf(iso: string, now = Date.now()): 'today' | 'week' | 'older' {
  const d = new Date(iso);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (d.getTime() >= start.getTime()) return 'today';
  return now - d.getTime() < 7 * 86_400_000 ? 'week' : 'older';
}

const sourcesOf = (pages: string[]): WebSource[] =>
  pages.map((url) => {
    let title = url;
    try {
      const u = new URL(url);
      title = `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
    } catch {
      /* not a full address: shown as it came */
    }
    return { id: url, title, url };
  });

const useClis = () => {
  const clis = useQuery({ queryKey: ['ai'], queryFn: () => api<Cli[]>('/api/ai'), staleTime: 60_000 });
  return { ...clis, ready: (clis.data ?? []).filter((c) => c.signedIn) };
};

/**
 * The project header's way in (D101, D103–D105, D107): an outline button beside Export, the same
 * height, radius and type, so the row lines up; Rare UI's matrix orb is its icon and wakes (thinks)
 * when the button is pointed at or focused.
 */
export function AiButton({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const { data } = useClis();
  const [wake, setWake] = useState(false);
  // shown once a CLI is installed, signed in or not: the page offers to sign it in (D108)
  if (!data?.length) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline" size="sm" asChild>
          <Link
            to={`/atelier/${projectId}`}
            onPointerEnter={() => setWake(true)}
            onPointerLeave={() => setWake(false)}
            onFocus={() => setWake(true)}
            onBlur={() => setWake(false)}
          >
            {/* icon-sized, drawn closer so its dots still read; the theme's accent */}
            <MatrixOrb size={20} dots={5} zoom={1.25} state={wake ? 'thinking' : 'idle'} showLabel={false} />
            {t('ai_page_title')}
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t('ai_help_hint')}</TooltipContent>
    </Tooltip>
  );
}

/** The page: the project's conversations, and the open one. */
export function AiPage() {
  const { id = '', cid } = useParams();
  const { t } = useI18n();
  const project = useQuery({
    queryKey: ['project', id],
    queryFn: () => api<ProjectSummary>(`/api/projects/${id}`),
  });
  const clis = useClis();
  // the conversation list folds away for a wider thread (D108); the choice is kept for next time
  const [listOpen, setListOpen] = useState(() => localStorage.getItem(LIST_KEY) !== 'closed');
  const [contextOpen, setContextOpen] = useState(false);
  const listWidth = useStoredWidth('fk-atelier-list-width', 288, 220, 440);
  const reduceMotion = useReducedMotion();
  // the terminal and the browser (D115): their state is kept for next time
  const [terminalOpen, setTerminalOpen] = useState(() => localStorage.getItem('fk-atelier-terminal') === 'open');
  const [browserOpen, setBrowserOpen] = useState(() => localStorage.getItem('fk-atelier-browser') === 'open');
  const [browserWide, setBrowserWide] = useState(false);
  const [applied, setApplied] = useState(0);
  // the AI's commands for the browser (D116): they open it, and it carries them out
  const [commands, setCommands] = useState<BrowserCommand[]>([]);
  useEffect(() => {
    if (!id) return;
    const events = new EventSource(`/api/projects/${id}/browser/commands`);
    events.onmessage = (m) => {
      const c = JSON.parse(m.data) as BrowserCommand;
      setCommands((all) => [...all, c]);
      setBrowserOpen((open) => {
        if (!open) localStorage.setItem('fk-atelier-browser', 'open');
        return true;
      });
    };
    return () => events.close();
  }, [id]);
  const flip = (key: string, set: (f: (o: boolean) => boolean) => void) =>
    set((o) => {
      localStorage.setItem(key, o ? 'closed' : 'open');
      return !o;
    });
  const toggleList = () =>
    setListOpen((o) => {
      localStorage.setItem(LIST_KEY, o ? 'closed' : 'open');
      return !o;
    });

  useEffect(() => {
    if (project.data) rememberAtelierProject(project.data.id);
  }, [project.data]);

  if (project.isPending || clis.isPending) return <Loader className="py-24" />;
  if (project.error) return <p className="p-6 text-destructive">{t(errorKey(project.error))}</p>;
  const p = project.data;
  return (
    // exactly one window tall: the thread scrolls, the composer stays in view
    <div className="flex h-svh min-h-0 min-w-0 flex-col overflow-hidden">
      <PageHeader
        crumbs={
          <>
            {/* the project worked on, and the others a click away (D115) */}
            <Crumb>
              <ProjectSwitcher id={p.id} name={p.name} />
            </Crumb>
          </>
        }
        title={t('ai_page_title')}
        actions={
          <span className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={terminalOpen}
              onClick={() => flip('fk-atelier-terminal', setTerminalOpen)}
              className={cn(terminalOpen && 'bg-accent')}
            >
              <TerminalWindow />
              {t('term_title')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={browserOpen}
              onClick={() => {
                // opening the browser folds the list once, for room; its toggle still works
                if (!browserOpen) setListOpen(false);
                flip('fk-atelier-browser', setBrowserOpen);
              }}
              className={cn(browserOpen && 'bg-accent')}
            >
              <Browsers />
              {t('br_title')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setContextOpen(true)}>
              <Brain />
              {t('atelier_context')}
            </Button>
          </span>
        }
      />
      <ContextPanel projectId={p.id} open={contextOpen} onOpenChange={setContextOpen} />
      {clis.ready.length ? (
        <AttachmentsProvider>
          <div className="flex min-h-0 flex-1">
            {/* the list's own toggle, in its header; folded, a slim rail keeps it and New conversation at hand */}
            {browserOpen && browserWide ? null : (
              <motion.div
                className="relative hidden shrink-0 border-e bg-background-subtle md:block"
                style={{ '--list-w': `${listWidth.width}px` } as CSSProperties}
                initial={false}
                animate={{ width: listOpen ? 'var(--list-w)' : '3rem' }}
                transition={reduceMotion ? { duration: 0 } : SIDEBAR_MORPH_TRANSITION}
              >
                <div className="h-full overflow-hidden">
                  {listOpen ? (
                    <ConversationList projectId={p.id} current={cid} onCollapse={toggleList} />
                  ) : (
                    <ListRail projectId={p.id} onExpand={toggleList} />
                  )}
                </div>
                {/* dragged wider or narrower, the width kept for next time (D115) */}
                {listOpen ? (
                  <ResizeHandle
                    width={listWidth.width}
                    min={listWidth.min}
                    max={listWidth.max}
                    onResize={listWidth.setWidth}
                    onReset={listWidth.reset}
                    label={t('ai_list_resize')}
                    title={t('ai_list_resize_hint')}
                    className="end-0 translate-x-1/2 rtl:-translate-x-1/2"
                  />
                ) : null}
              </motion.div>
            )}
            {browserOpen && browserWide ? null : (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {/* a new key for each conversation: its thread, its job and its composer start afresh */}
                <Session
                  key={cid ?? 'new'}
                  projectId={p.id}
                  cid={cid}
                  clis={clis.ready}
                  onApplied={() => {
                    // changes reached the project: an open browser shows them (D115)
                    setApplied((n) => n + 1);
                  }}
                />
                {terminalOpen ? (
                  <TerminalDock
                    projectId={p.id}
                    conversation={cid}
                    onClose={() => flip('fk-atelier-terminal', setTerminalOpen)}
                  />
                ) : null}
              </div>
            )}
            {browserOpen ? (
              <BrowserPanel
                projectId={p.id}
                expanded={browserWide}
                onExpand={() => setBrowserWide((w) => !w)}
                onClose={() => {
                  setBrowserWide(false);
                  flip('fk-atelier-browser', setBrowserOpen);
                }}
                reloadKey={applied}
                commands={commands}
                onHandled={(done) => setCommands((all) => all.filter((x) => x.id !== done))}
              />
            ) : null}
          </div>
        </AttachmentsProvider>
      ) : (
        <main className="flex-1 overflow-y-auto">
          <Setup clis={clis.data ?? []} />
        </main>
      )}
    </div>
  );
}

/** The project's conversations: new, search, rename in place, delete in place (Rare UI's delete button). */
/** An icon button with its tooltip: the list's toggles. */
function IconAction({ label, onClick, children }: { label: string; onClick?(): void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          onClick={onClick}
          className="shrink-0 text-muted-foreground"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The conversation list, folded: reopen it, or start a new conversation. */
function ListRail({ projectId, onExpand }: { projectId: string; onExpand(): void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <nav aria-label={t('ai_conversations')} className="flex h-full w-12 flex-col items-center gap-1 py-3">
      <IconAction label={t('ai_conv_show')} onClick={onExpand}>
        <SidebarSimple className="rtl:-scale-x-100" />
      </IconAction>
      <IconAction label={t('ai_conv_new')} onClick={() => navigate(`/atelier/${projectId}`)}>
        <Plus />
      </IconAction>
    </nav>
  );
}

function ConversationList({
  projectId,
  current,
  onCollapse,
}: {
  projectId: string;
  current?: string;
  onCollapse(): void;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  // the row whose delete is asking to confirm: its title makes room for the panel
  const [confirming, setConfirming] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['conversations', projectId],
    queryFn: () => api<Summary[]>(`/api/projects/${projectId}/conversations`),
  });
  const q = query.trim().toLowerCase();
  const shown = (list.data ?? []).filter((c) => !q || (c.title || t('ai_conv_untitled')).toLowerCase().includes(q));
  const groups = (['today', 'week', 'older'] as const)
    .map((age) => ({ age, items: shown.filter((c) => ageOf(c.updatedAt) === age) }))
    .filter((g) => g.items.length);

  const rename = (c: Summary, title: string) => {
    setRenaming(null);
    if (!title.trim() || title.trim() === c.title) return;
    void api(`/api/projects/${projectId}/conversations/${c.id}`, { method: 'PATCH', body: { title } })
      .then(() => {
        void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
        void qc.invalidateQueries({ queryKey: ['conversation', projectId, c.id] });
      })
      .catch((e) => toast.error(t(errorKey(e))));
  };
  const remove = (c: Summary) =>
    void api(`/api/projects/${projectId}/conversations/${c.id}`, { method: 'DELETE' })
      .then(() => {
        void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
        if (c.id === current) navigate(`/atelier/${projectId}`, { replace: true });
      })
      .catch((e) => toast.error(t(errorKey(e))));

  return (
    <nav aria-label={t('ai_conversations')} className="flex h-full w-full flex-col">
      <div className="grid gap-2 p-3">
        <div className="flex items-center gap-1.5">
          {/* one line at any width: the label shortens (D116) */}
          <Button variant="outline" className="min-w-0 flex-1 justify-start" asChild title={t('ai_conv_new')}>
            <Link to={`/atelier/${projectId}`}>
              <Plus />
              <span className="truncate">{t('ai_conv_new')}</span>
            </Link>
          </Button>
          <IconAction label={t('ai_conv_hide')} onClick={onCollapse}>
            <SidebarSimple className="rtl:-scale-x-100" />
          </IconAction>
        </div>
        <Input
          icon={<MagnifyingGlass />}
          placeholder={t('ai_conv_search')}
          aria-label={t('ai_conv_search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {list.isPending ? (
          <Loader className="py-8" />
        ) : !groups.length ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {q ? t('ai_conv_none_match') : t('ai_conv_none')}
          </p>
        ) : (
          groups.map((g) => (
            <section key={g.age} className="mt-3 first:mt-1">
              <h2 className="px-2 pb-1 text-xs text-foreground-subtle">{t(`ai_conv_${g.age}` as MessageKey)}</h2>
              <ul className="grid gap-0.5">
                {g.items.map((c) => (
                  <li key={c.id} className="group relative">
                    {renaming === c.id ? (
                      <form
                        className="px-1 py-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          rename(c, new FormData(e.currentTarget).get('title') as string);
                        }}
                      >
                        <Input
                          name="title"
                          aria-label={t('ai_conv_rename')}
                          defaultValue={c.title}
                          autoFocus
                          maxLength={120}
                          onBlur={(e) => rename(c, (e.target as unknown as HTMLInputElement).value)}
                          onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                        />
                      </form>
                    ) : (
                      <>
                        <Link
                          to={`/atelier/${projectId}/${c.id}`}
                          aria-current={c.id === current ? 'page' : undefined}
                          className={cn(
                            'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-0.5 rounded-lg py-2 ps-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                            confirming === c.id ? 'pe-28' : 'pe-20',
                            c.id === current
                              ? 'bg-accent text-foreground'
                              : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                          )}
                        >
                          <span className="truncate text-sm">{c.title || t('ai_conv_untitled')}</span>
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <time dateTime={c.updatedAt} className="shrink-0 whitespace-nowrap">
                              {relativeTime(c.updatedAt, locale)}
                            </time>
                            {c.clis.length ? (
                              <>
                                <span aria-hidden>·</span>
                                <span className="truncate">{c.clis.map((x) => CLI_LABEL[x]).join(', ')}</span>
                              </>
                            ) : null}
                          </span>
                        </Link>
                        {/* shown on hover and focus, so the list stays quiet */}
                        <div
                          className={cn(
                            'absolute inset-y-0 end-1 flex items-center gap-0.5 transition-opacity',
                            confirming === c.id
                              ? 'opacity-100'
                              : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
                          )}
                        >
                          {/* while delete asks to confirm, rename steps aside so nothing overlaps */}
                          {confirming === c.id ? null : (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={t('ai_conv_rename_one', { title: c.title || t('ai_conv_untitled') })}
                                  onClick={() => setRenaming(c.id)}
                                  className="grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <PencilSimple className="size-4" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>{t('ai_conv_rename')}</TooltipContent>
                            </Tooltip>
                          )}
                          <DeleteButton
                            onOpenChange={(open) => setConfirming(open ? c.id : null)}
                            onConfirm={() => remove(c)}
                            labels={{
                              delete: t('ai_conv_delete_one', { title: c.title || t('ai_conv_untitled') }),
                              confirm: t('ai_conv_delete_confirm'),
                              cancel: t('cancel'),
                              deleted: t('ai_conv_deleted'),
                              kept: t('ai_conv_kept'),
                            }}
                          />
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </nav>
  );
}

/** Seconds in the interface language: "12 s", "1 min 05 s". */
function useElapsed() {
  const { locale } = useI18n();
  return (seconds: number) => {
    const unit = (n: number, u: 'second' | 'minute') =>
      new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(n);
    return seconds < 60
      ? unit(seconds, 'second')
      : `${unit(Math.floor(seconds / 60), 'minute')} ${unit(seconds % 60, 'second')}`;
  };
}

function useKitLabels() {
  const { t } = useI18n();
  const stream: StreamingResponseLabels = {
    copy: t('ai_copy'),
    copied: t('copied'),
    copyCode: t('copy_code'),
    code: t('code_word'),
    retry: t('ai_retry'),
    good: t('ai_good'),
    bad: t('ai_bad'),
  };
  const web: WebSearchLabels = {
    searching: (query) => (query ? t('ai_web_searching', { query }) : t('ai_web_searching_any')),
    searched: (n) => t('ai_web_searched', { n }),
    more: (n) => t('ai_web_more', { n }),
    showLess: t('ai_web_less'),
  };
  return { stream, web };
}

/** A thinking orb at inline size, in the terracotta accent, on this theme. */
function Orb({ state }: { state: OrbState }) {
  const { dark } = useTheme();
  return <ThinkingOrb state={state} size={20} color={FRESCOKIT_ACCENT} theme={dark ? 'dark' : 'light'} aria-hidden />;
}

/** Tokens (and cost when the CLI says it), short: "1.2k tokens · $0.03". */
function usageText(u: { input: number; output: number; cost?: number }, locale: string) {
  const n = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const cost =
    typeof u.cost === 'number'
      ? new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(u.cost)
      : '';
  return [`${n.format(u.input + u.output)} tokens`, cost].filter(Boolean).join(' · ');
}

/** Under the image being made (D116): beUI's Agent Progress, its words moving through the steps. */
function ImageSteps() {
  const { t } = useI18n();
  const steps = [
    t('ai_img_step_read'),
    t('ai_img_generating'),
    t('ai_img_step_compose'),
    t('ai_img_refining'),
    t('ai_img_step_polish'),
  ];
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setI((n) => Math.min(n + 1, steps.length - 1)), 6000);
    return () => window.clearInterval(id);
  }, [steps.length]);
  return <AgentProgress className="mt-3" label={steps[i]} labels={{ inProgress: t('ai_img_in_progress') }} />;
}

/** Images an AI may add (D114). */
const IMAGE_FILE = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
/** A request for an image, in French, English or Arabic: the generation animation shows while it runs. */
const IMAGE_ASK =
  /\b(image|images|picture|photo|illustration|icon|icône|logo|drawing|draw|dessin|dessine|visuel|banner|bannière|png|svg)\b|صورة|صور|رسم|شعار|أيقونة/i;

function useImageLabels(): Partial<ImageGenerationMessages> {
  const { t } = useI18n();
  return {
    queued: t('ai_img_queued'),
    generating: t('ai_img_generating'),
    refining: t('ai_img_refining'),
    complete: t('ai_img_complete'),
    error: t('ai_img_error'),
    retry: t('ai_retry'),
    labelWithPrompt: '{status}: {prompt}',
    quotedPrompt: '“{prompt}”',
  };
}

/** The images a turn made, shown where beUI's generation animation was (D114). */
function TurnImages({ turn, projectId, run }: { turn: Turn; projectId: string; run: string | null }) {
  const { t } = useI18n();
  const labels = useImageLabels();
  const [saved, setSaved] = useState<Record<string, string>>({});
  const kept = (turn.images ?? []).map((id) => ({
    key: id,
    name: id.slice(9),
    src: `/api/projects/${projectId}/atelier/images/${id}`,
    id,
  }));
  // images the AI put in the project's files because it was asked to
  const inFiles = turn.files
    .filter((f) => f.kind !== 'deleted' && IMAGE_FILE.test(f.path))
    .map((f) => ({
      key: f.path,
      name: f.path,
      src: `/api/projects/${projectId}/ai/image?path=${encodeURIComponent(f.path)}${run ? `&run=${run}` : ''}`,
      id: null as string | null,
    }));
  const images = [...kept, ...inFiles];
  if (!images.length) return null;
  const save = (id: string) =>
    void api<{ path: string }>(`/api/projects/${projectId}/atelier/images/${id}/save`, { body: {} })
      .then((r) => {
        setSaved((x) => ({ ...x, [id]: r.path }));
        toast.success(t('ai_img_saved', { path: r.path }));
      })
      .catch((e) => toast.error(t(errorKey(e))));
  return (
    <div className="grid max-w-md gap-4">
      {images.map((img) => (
        <div key={img.key} className="group relative">
          <ImageGeneration
            status="complete"
            size="fluid"
            // the whole image, never cropped to the frame
            mediaClassName="[&>*]:object-contain [&_img]:object-contain"
            aspectRatio="4 / 3"
            resolution=""
            prompt={img.name}
            labels={labels}
          >
            <a href={img.src} target="_blank" rel="noreferrer" title={t('ai_img_open')}>
              <img alt={img.name} className="size-full object-contain" src={img.src} />
            </a>
          </ImageGeneration>
          <div className="absolute end-2 top-2 flex gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
            <a
              href={img.id ? `${img.src}?download=1` : img.src}
              download={img.name}
              className={buttonClass('outline', 'sm', 'bg-background/90 backdrop-blur')}
            >
              <DownloadSimple />
              {t('ai_img_download')}
            </a>
            {img.id ? (
              <Button
                size="sm"
                variant="outline"
                className="bg-background/90 backdrop-blur"
                disabled={!!saved[img.id]}
                onClick={() => save(img.id!)}
              >
                <FloppyDisk />
                {saved[img.id] ? t('ai_img_saved_short') : t('ai_img_save')}
              </Button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A finished turn, as saved: the request, who answered and how it ended, the pages, the words. */
function SavedTurn({ turn, projectId, run }: { turn: Turn; projectId: string; run: string | null }) {
  const { t, locale } = useI18n();
  const labels = useKitLabels();
  const activity = readActivity(turn.actions);
  const text = turn.said.join('\n\n');
  const ended: Record<Exclude<Outcome, 'working'>, { label: string; tone: string }> = {
    pending: { label: t('ai_out_pending', { n: turn.files.length }), tone: 'text-primary' },
    applied: {
      label: t('ai_out_applied', { n: turn.applied?.length ?? 0 }),
      tone: 'text-[color-mix(in_oklab,var(--success)_60%,black)] dark:text-success',
    },
    discarded: { label: t('ai_out_discarded'), tone: 'text-foreground-subtle' },
    failed: { label: t('ai_st_error_short'), tone: 'text-destructive' },
    stopped: { label: t('ai_out_stopped'), tone: 'text-foreground-subtle' },
  };
  const end = turn.outcome === 'working' ? null : ended[turn.outcome];
  return (
    <article className="grid gap-4" aria-label={turn.prompt}>
      <p className="ms-auto max-w-[85%] rounded-2xl rounded-ee-md bg-muted px-4 py-2.5 text-[15px] whitespace-pre-wrap">
        {turn.prompt}
      </p>
      <p className="flex flex-wrap items-center gap-2 text-xs text-foreground-subtle">
        <TerminalWindow aria-hidden className="size-3.5" />
        <span>{CLI_LABEL[turn.cli]}</span>
        {turn.model ? <span className="font-mono">{turn.model}</span> : null}
        {turn.usage ? (
          <>
            <span aria-hidden>·</span>
            <span
              className="font-mono"
              title={t('ai_usage_detail', { input: turn.usage.input, output: turn.usage.output })}
            >
              {usageText(turn.usage, locale)}
            </span>
          </>
        ) : null}
        {end ? (
          <>
            <span aria-hidden>·</span>
            <span className={end.tone}>{end.label}</span>
          </>
        ) : (
          <>
            <span aria-hidden>·</span>
            <span>{t('ai_st_thinking')}</span>
          </>
        )}
      </p>
      {activity.query || activity.pages.length ? (
        <WebSearch
          sources={sourcesOf(activity.pages)}
          query={activity.query}
          status="done"
          defaultOpen={false}
          labels={labels.web}
        />
      ) : null}
      {text ? <StreamingResponse text={text} status="done" labels={labels.stream} /> : null}
      <TurnImages turn={turn} projectId={projectId} run={run} />
      {turn.memory?.length ? (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Brain aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {t('ai_memory_saved')} {turn.memory.join(' · ')}
          </span>
        </p>
      ) : null}
    </article>
  );
}

function Session({
  projectId,
  cid,
  clis,
  onApplied,
}: {
  projectId: string;
  cid?: string;
  clis: Cli[];
  onApplied?(): void;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const elapsed = useElapsed();
  const labels = useKitLabels();
  const imageLabels = useImageLabels();
  // the CLI that answered last carries on (a new conversation arrives with its first request's)
  const [arrivalCli] = useState(() => (location.state as { live?: { cli?: CliName } } | null)?.live?.cli);
  const [cli, setCli] = useState<CliName>(
    arrivalCli && clis.some((x) => x.name === arrivalCli) ? arrivalCli : clis[0]!.name,
  );
  const [prompt, setPrompt] = useState('');
  // the model and effort per CLI, and a skill picked with / (D115)
  const models = useModels();
  const skills = useSkills(projectId);
  const choices = useAtelierChoice();
  const activeConnectors = useActiveConnectors(projectId);
  const attachments = useAttachments();
  const attachFiles = useAttachFiles(projectId);
  const addFiles = (files: FileList | File[]) => void attachFiles(files).catch((e) => toast.error(t(errorKey(e))));
  // a skill picked from / stays in the text, highlighted, as in Claude; the request starts with it (D116)
  const skillMenu = useSkillMenu(skills.data?.[cli] ?? [], prompt, (name) => setPrompt(`/${name} `));
  const skillNames = new Set((skills.data?.[cli] ?? []).map((x) => x.name));
  const skillIn = (text: string) => {
    const m = /^\/([\w:.-]+)(?=\s|$)/.exec(text);
    return m && skillNames.has(m[1]!) ? m[1]! : undefined;
  };
  // a /skill at the start and @Claude / @Codex anywhere, highlighted in the text (D116)
  const decorate = (text: string) => {
    const name = skillIn(text);
    const parts = text.split(/(@(?:claude|codex)\b)/gi);
    if (!name && parts.length === 1) return null;
    const mark = (k: number, label: string, tone: string) => (
      <mark
        key={k}
        className="rounded-sm"
        style={{ color: tone, background: `color-mix(in oklab, ${tone} 16%, transparent)` }}
      >
        {label}
      </mark>
    );
    let skillLeft = name ? name.length + 1 : 0;
    return parts.map((part, k) => {
      if (/^@(claude|codex)$/i.test(part)) return mark(k, part, /codex/i.test(part) ? '#2f6fde' : '#c96442');
      if (skillLeft && k === 0) {
        const head = part.slice(0, skillLeft);
        skillLeft = 0;
        return (
          <span key={k}>
            {mark(-1, head, 'var(--primary)')}
            {part.slice(head.length)}
          </span>
        );
      }
      return <span key={k}>{part}</span>;
    });
  };
  // typing @ offers the two AIs, as typing / offers the skills
  const mentionMenu = useSkillMenu(
    clis.map((x) => ({ name: x.label.split(' ')[0]!, description: t('ai_mention_hint', { name: x.label }) })),
    /(?:^|\s)@(\w*)$/.exec(prompt) ? `/${/@(\w*)$/.exec(prompt)![1]}` : '',
    (name) => setPrompt(prompt.replace(/@\w*$/, `@${name} `)),
  );
  const choice = choices.all[cli] ?? {};
  type Live = { prompt: string; web: boolean; cli: CliName };
  // a conversation just made for the first request: its job comes along in the navigation
  const [arrival] = useState(() => location.state as { job?: string; live?: Live } | null);
  const [live, setLive] = useState<Live | null>(arrival?.job ? (arrival.live ?? null) : null);
  const [failed, setFailed] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const conversation = useQuery({
    queryKey: ['conversation', projectId, cid],
    queryFn: () => api<Conversation>(`/api/projects/${projectId}/conversations/${cid}`),
    enabled: !!cid,
    // a turn left working (another tab, a reload) is followed until it ends
    refetchInterval: (q) => (q.state.data?.turns.some((x) => x.outcome === 'working') && !live ? 2000 : false),
  });
  const c = conversation.data;
  const lastCli = c?.turns.at(-1)?.cli;
  const cliPicked = useRef(false);
  useEffect(() => {
    if (!cliPicked.current && lastCli && clis.some((x) => x.name === lastCli)) setCli(lastCli);
  }, [lastCli, clis]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['conversation', projectId, cid] });
    void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
  };

  const job = useJob((e) => {
    if (e.type === 'failed') {
      setFailed(true);
      toast.error(t(errorKey(new PlatformError(0, e.error))));
    }
    // the turn is saved by now: the thread shows it from the conversation
    setLive(null);
    setChosen(null);
    refresh();
  });

  useEffect(() => {
    if (arrival?.job) {
      job.follow(arrival.job);
      navigate(location.pathname, { replace: true, state: null });
    }
    // once, on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [c?.turns.length, live, job.lines.length]);

  const send = async (text: string) => {
    // the web and commands are the AI's to use when it needs them, as in Claude and Codex (D115)
    const useWeb = true;
    const next = { prompt: text, web: useWeb, cli };
    setFailed(false);
    setReviewing(false);
    try {
      // the first request makes the conversation
      const id = cid ?? (await api<Conversation>(`/api/projects/${projectId}/conversations`, { body: {} })).id;
      const pointed = attachmentsText(attachments?.items ?? []);
      const skill = skillIn(text);
      const asked = skill ? text.slice(skill.length + 1).trim() : text;
      const r = await api<{ job: string }>(`/api/projects/${projectId}/conversations/${id}/turns`, {
        body: {
          cli,
          prompt: pointed + asked,
          web: useWeb,
          model: choice.model,
          effort: choice.effort,
          skill,
          connectors: activeConnectors.names,
          commands: true,
          choices: choices.all,
          files: attachedFiles(attachments?.items ?? []),
        },
      });
      attachments?.clear();
      if (cid) {
        setLive(next);
        job.follow(r.job);
        void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
      } else {
        void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
        navigate(`/atelier/${projectId}/${id}`, { state: { job: r.job, live: next } });
      }
    } catch (e) {
      setPrompt(text);
      toast.error(t(errorKey(e)));
    }
  };
  const stop = () => {
    const run = runOf(job.lines);
    if (run) void api(`/api/projects/${projectId}/ai/${run}/cancel`, { body: {} });
  };
  const discard = () =>
    void api(`/api/projects/${projectId}/conversations/${cid}/discard`, { body: {} })
      .then(() => {
        setReviewing(false);
        refresh();
      })
      .catch((e) => toast.error(t(errorKey(e))));

  const review = c?.review ?? null;
  const picked = chosen ?? new Set(review?.changes.filter((x) => x.allowed).map((x) => x.path));
  const apply = () =>
    void api<{ applied: string[] }>(`/api/projects/${projectId}/conversations/${cid}/apply`, {
      body: { files: [...picked] },
    })
      .then((r) => {
        toast.success(t('ai_applied', { n: r.applied.length }));
        onApplied?.();
        for (const key of ['files', 'file', 'project', 'modules'])
          void qc.invalidateQueries({ queryKey: [key, projectId] });
        setReviewing(false);
        setChosen(null);
        refresh();
      })
      .catch((e) => toast.error(t(errorKey(e))));

  // review: the files on one side, the chosen file's diff on the other
  if (review && reviewing) {
    const file =
      shown && review.changes.some((x) => x.path === shown)
        ? shown
        : (review.changes.find((x) => x.allowed) ?? review.changes[0])?.path;
    const diff = review.changes.find((x) => x.path === file)?.diff ?? '';
    return (
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b px-6 py-3">
          <Button variant="ghost" size="sm" onClick={() => setReviewing(false)}>
            {t('ai_back_to_conv')}
          </Button>
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">{t('ai_review')}</h2>
            <p className="text-sm text-muted-foreground">{t('ai_review_lead')}</p>
          </div>
          <Button variant="outline" onClick={discard}>
            {t('ai_discard')}
          </Button>
          <Button onClick={apply} disabled={!picked.size}>
            {t('ai_apply', { n: picked.size })}
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <ul className="grid shrink-0 content-start gap-1 border-b p-3 md:w-80 md:overflow-y-auto md:border-e md:border-b-0">
            {review.changes.map((x) => (
              <li key={x.path} className={cn('grid gap-1 rounded-lg px-2 py-2', file === x.path && 'bg-accent')}>
                <div className="flex items-center gap-2">
                  <Checkbox
                    checked={picked.has(x.path)}
                    disabled={!x.allowed}
                    aria-label={x.path}
                    onCheckedChange={(on) => {
                      const n = new Set(picked);
                      if (on) n.add(x.path);
                      else n.delete(x.path);
                      setChosen(n);
                    }}
                  />
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-start font-mono text-xs hover:underline"
                    dir="ltr"
                    aria-pressed={file === x.path}
                    onClick={() => setShown(x.path)}
                  >
                    {x.path}
                  </button>
                  <Badge variant={x.allowed ? 'outline' : 'warning-light'}>
                    {t(`ai_kind_${x.kind}` as MessageKey)}
                  </Badge>
                </div>
                {x.reason ? (
                  <p className="ps-7 text-xs text-muted-foreground">{t(`ai_reason_${x.reason}` as MessageKey)}</p>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="min-w-0 flex-1 overflow-auto p-4">{diff ? <DiffView diff={diff} /> : null}</div>
        </div>
      </main>
    );
  }

  if (cid && conversation.isPending) return <Loader className="flex-1 py-24" />;
  if (cid && conversation.error)
    return <p className="flex-1 p-6 text-destructive">{t(errorKey(conversation.error))}</p>;

  const saved = (c?.turns ?? []).filter((x) => !(live && x.outcome === 'working'));
  // what the conversation used, and by which model (D115)
  const used = (c?.turns ?? []).filter((x) => x.usage);
  const total = used.length
    ? used.reduce(
        (a, x) => ({
          input: a.input + x.usage!.input,
          output: a.output + x.usage!.output,
          cost: (a.cost ?? 0) + (x.usage!.cost ?? 0) || undefined,
        }),
        { input: 0, output: 0, cost: undefined as number | undefined },
      )
    : null;
  const byModel = Object.entries(
    used.reduce<Record<string, number>>((a, x) => {
      const k = x.model ?? x.usage!.model ?? CLI_LABEL[x.cli];
      a[k] = (a[k] ?? 0) + x.usage!.input + x.usage!.output;
      return a;
    }, {}),
  )
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  const lines = failed ? job.lines.slice(0, -1) : job.lines;
  const activity = readActivity(lines);
  const status: AiStatusState = job.running ? activity.state : failed ? 'error' : 'done';
  const empty = !saved.length && !live;

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* the thread scrolls; reachable with the keyboard (axe: scrollable-region-focusable) */}
      <div
        className="flex-1 overflow-y-auto focus-visible:outline-2 focus-visible:outline-ring"
        tabIndex={0}
        aria-label={t('ai_thread')}
      >
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-6 py-10">
          {empty ? (
            // before the first request: the orb, and how it works
            <div className="flex flex-col items-center gap-4 pt-8 text-center">
              <MatrixOrb size={96} dots={11} zoom={1.4} state="thinking" showLabel={false} />
              <div className="grid gap-1.5">
                <h2 className="text-xl font-medium tracking-tight">{t('ai_help')}</h2>
                <p className="max-w-lg text-pretty text-muted-foreground">{t('ai_lead_conv')}</p>
              </div>
            </div>
          ) : null}
          {saved.map((x) => (
            <SavedTurn key={x.id} turn={x} projectId={projectId} run={c?.review?.run ?? c?.run ?? null} />
          ))}
          {live ? (
            <article className="grid gap-4" aria-label={live.prompt}>
              <p className="ms-auto max-w-[85%] rounded-2xl rounded-ee-md bg-muted px-4 py-2.5 text-[15px] whitespace-pre-wrap">
                {live.prompt}
              </p>
              <AiStatus
                state={status}
                detail={job.running ? activity.detail : undefined}
                formatTime={elapsed}
                // libraries.dev's thinking orbs, in the accent, while the AI works (D114): its own sign
                states={{
                  thinking: { label: t('ai_st_thinking'), icon: <Orb state="working" /> },
                  researching: { label: t('ai_st_researching'), icon: <Orb state="searching" /> },
                  analyzing: { label: t('ai_st_analyzing'), icon: <Orb state="solving" /> },
                  writing: { label: t('ai_st_writing'), icon: <Orb state="composing" /> },
                  done: { label: (time) => (time ? t('ai_st_done', { time }) : t('ai_st_done_short')) },
                  error: { label: (time) => (time ? t('ai_st_error', { time }) : t('ai_st_error_short')) },
                }}
              />
              {/* an image asked for: beUI's generation animation until the turn ends (D114) */}
              {job.running && IMAGE_ASK.test(live.prompt) ? (
                // the same frame as the finished image (TurnImages): it appears where the animation was
                <div className="grid max-w-md">
                  <ImageGeneration
                    status={activity.state === 'writing' ? 'refining' : 'generating'}
                    size="fluid"
                    aspectRatio="4 / 3"
                    prompt={live.prompt}
                    resolution=""
                    labels={imageLabels}
                    showStatus={false}
                  />
                  <ImageSteps />
                </div>
              ) : null}
              {live.web && (activity.query || activity.pages.length) ? (
                <WebSearch
                  sources={sourcesOf(activity.pages)}
                  query={activity.query}
                  status={job.running && activity.state === 'researching' ? 'searching' : 'done'}
                  labels={labels.web}
                />
              ) : null}
              {activity.text || job.running ? (
                <StreamingResponse
                  text={activity.text}
                  status={job.running ? 'streaming' : failed ? 'stopped' : 'done'}
                  actions={false}
                  labels={labels.stream}
                />
              ) : null}
            </article>
          ) : null}
          {review && !live && review.changes.length ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
              <p className="min-w-0 flex-1 text-sm">
                {review.changes.length ? t('ai_changes_ready', { n: review.changes.length }) : t('ai_no_changes')}
                <span className="block text-xs text-muted-foreground">{t('ai_followup_hint')}</span>
              </p>
              {review.changes.length ? (
                <Button size="sm" onClick={() => setReviewing(true)}>
                  {t('ai_review_open')}
                </Button>
              ) : (
                <Button size="sm" variant="outline" onClick={discard}>
                  {t('ai_discard')}
                </Button>
              )}
            </div>
          ) : null}
          <div ref={bottom} />
        </div>
      </div>

      {/* the composer stays at the bottom, as in a chat; follow-ups carry on the same working copy */}
      <div className="relative mx-auto w-full max-w-2xl px-6 pb-6">
        <SkillMenu menu={skillMenu} />
        <SkillMenu menu={mentionMenu} prefix="@" />
        <AttachmentCards />
        <PromptBox
          value={prompt}
          onValueChange={setPrompt}
          decorate={decorate}
          onSubmit={(text) => void send(text)}
          status={job.running ? 'streaming' : 'idle'}
          onStop={stop}
          placeholder={empty ? t('ai_placeholder') : t('ai_placeholder_followup')}
          efforts={[{ id: 'send', label: t('ai_start'), color: FRESCOKIT_ACCENT }]}
          labels={{ send: t('ai_start'), sendHold: t('ai_start'), stop: t('ai_stop') }}
          inputProps={{
            'aria-label': t('ai_prompt'),
            autoFocus: true,
            maxLength: 4000,
            onKeyDown: (e) => {
              mentionMenu.onKeyDown(e);
              if (!e.defaultPrevented) skillMenu.onKeyDown(e);
            },
            // an image pasted into the box is attached, as in Claude
            onPaste: (e) => {
              const files = Array.from(e.clipboardData.files);
              if (files.length) {
                e.preventDefault();
                addFiles(files);
              }
            },
          }}
          actions={
            <>
              <AttachButton label={t('ai_attach')} onFiles={addFiles} />
              {/* the AI, its model and its effort in one menu; web search and commands are theirs to use, as in Claude and Codex (D115) */}
              <AgentMenu
                clis={clis.map((x) => ({ name: x.name, label: x.label }))}
                cli={cli}
                onCli={(v) => {
                  cliPicked.current = true;
                  setCli(v);
                }}
                models={models.data ?? {}}
                choices={choices}
                footer={(name) => <LimitRows cli={name} />}
              />
              <ConnectorsMenu active={activeConnectors} />
            </>
          }
        />
        <SignInHint />
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          {c && c.turns.length ? (
            <p className="flex items-center gap-1.5 text-xs text-foreground-subtle">
              <ChatCircle aria-hidden className="size-3.5" />
              {t('ai_shared_context')}
              {total ? (
                <>
                  <span aria-hidden>·</span>
                  <span className="font-mono" title={byModel}>
                    {usageText(total, locale)}
                  </span>
                </>
              ) : null}
            </p>
          ) : null}
          {/* context used by the selected model, Compact, the provider's limits (D116) */}
          <ContextMeter
            projectId={projectId}
            cid={cid}
            cli={cli}
            last={[...(c?.turns ?? [])].reverse().find((x) => x.cli === cli && x.usage)?.usage}
            // the picked model's window first
            models={(models.data?.[cli] ?? []).filter((m) => !choice.model || m.id === choice.model)}
            compacted={c?.compactedAt}
          />
        </div>
      </div>
    </main>
  );
}

const INSTALL: Record<CliName, string> = {
  claude: 'npm install -g @anthropic-ai/claude-code',
  codex: 'npm install -g @openai/codex',
};

/** Signs a CLI in with its own browser login (D108), then reads the CLIs again. */
export function SignInButton({ cli, size = 'sm' }: { cli: Cli; size?: 'sm' | 'xs' }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const job = useJob((e) => {
    void qc.invalidateQueries({ queryKey: ['ai'] });
    if (e.type === 'failed') toast.error(t(errorKey(new PlatformError(0, e.error))));
    else if ((e.result as { signedIn: boolean }).signedIn) toast.success(t('ai_signed_in_now', { cli: cli.label }));
    else toast.error(t('ai_sign_in_not_done', { cli: cli.label }));
  });
  const start = () =>
    void api<{ job: string }>(`/api/ai/${cli.name}/login`, { body: {} })
      .then((r) => job.follow(r.job))
      .catch((e) => toast.error(t(errorKey(e))));
  // the CLI prints an address to open when it cannot open the browser itself
  const link = job.lines
    .map((l) => /https:\/\/\S+/.exec(l)?.[0])
    .filter(Boolean)
    .at(-1);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button size={size} variant={size === 'xs' ? 'link' : 'default'} onClick={start} disabled={job.running}>
        {job.running ? t('ai_signing_in') : t('ai_sign_in', { cli: cli.label })}
      </Button>
      {job.running && link ? (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-primary-ink underline-offset-4 hover:underline"
        >
          {t('ai_open_sign_in')}
        </a>
      ) : null}
    </span>
  );
}

/** When no CLI is signed in: each one, signed out (sign in) or missing (how to install it). */
function Setup({ clis }: { clis: Cli[] }) {
  const { t } = useI18n();
  const all: CliName[] = ['claude', 'codex'];
  return (
    <div className="mx-auto grid w-full max-w-xl gap-6 px-6 py-14">
      <div className="flex flex-col items-center gap-4 text-center">
        <MatrixOrb size={80} dots={11} zoom={1.4} state="thinking" showLabel={false} />
        <div className="grid gap-1.5">
          <h2 className="text-xl font-medium tracking-tight">{t('ai_setup_title')}</h2>
          <p className="text-pretty text-muted-foreground">{t('ai_setup_lead')}</p>
        </div>
      </div>
      <ul className="grid gap-3">
        {all.map((name) => {
          const cli = clis.find((c) => c.name === name);
          return (
            <li key={name} className="grid gap-2 rounded-xl border bg-card p-4">
              <p className="flex items-center gap-2 font-medium">
                <TerminalWindow aria-hidden className="size-4 text-muted-foreground" />
                {CLI_LABEL[name]}
                <span className="ms-auto text-xs font-normal text-muted-foreground">
                  {!cli ? t('ai_not_installed') : cli.signedIn ? t('ai_ready') : t('ai_signed_out')}
                </span>
              </p>
              {!cli ? (
                <>
                  <p className="text-sm text-muted-foreground">{t('ai_install_lead')}</p>
                  <code dir="ltr" className="rounded-md bg-muted px-3 py-2 font-mono text-xs">
                    {INSTALL[name]}
                  </code>
                </>
              ) : cli.signedIn ? null : (
                <>
                  <p className="text-sm text-muted-foreground">{t('ai_sign_in_lead')}</p>
                  <div>
                    <SignInButton cli={cli} />
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Under the composer: a CLI installed here but signed out can be signed in without leaving. */
function SignInHint() {
  const { t } = useI18n();
  const { data } = useClis();
  const out = (data ?? []).filter((c) => !c.signedIn);
  if (!out.length) return null;
  return (
    <p className="mt-2 flex flex-wrap items-center justify-center gap-x-1.5 text-xs text-muted-foreground">
      {out.map((c) => (
        <span key={c.name} className="inline-flex items-center gap-1">
          {t('ai_cli_signed_out', { cli: c.label })}
          <SignInButton cli={c} size="xs" />
        </span>
      ))}
    </p>
  );
}

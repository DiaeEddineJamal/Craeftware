/*
 * "Help me write this" (BRIEF §6, DECISIONS.md D65–D69, D103–D105): shown only when Claude Code or
 * the Codex CLI is installed and signed in here. It is the Atelier (`/atelier/:id/:conversation`, D115):
 * the project's conversations on one side, the open one on the other, drawn with Rare UI's AI kit.
 * A conversation is the platform's, not a CLI's, so Claude Code and Codex share it: either can take the
 * next turn with everything said before. Turns work on one copy of the project until its changes are
 * applied (only the files ticked and allowed) or discarded.
 */
import {
  ArrowCounterClockwise,
  Brain,
  DownloadSimple,
  FloppyDisk,
  Browsers,
  ChatCircle,
  MagnifyingGlass,
  Plus,
  SidebarSimple,
  TerminalWindow,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { SIDEBAR_MORPH_TRANSITION } from '@frescokit/ui/motion/animated-sidebar/motion';
import { ProjectSwitcher, ProjectTree, rememberAtelierProject } from './Atelier';
import { ContextPanel } from './Context';
import { ProviderIcon } from './ProviderIcons';
import {
  AttachmentCards,
  DropOverlay,
  useFileDrop,
  AttachmentsProvider,
  attachedFiles,
  SentFiles,
  sentAttachments,
  type SentFile,
  attachmentsText,
  useAttachFiles,
  useAttachments,
  uploadAttachments,
  type NewAttachment,
} from './Attachments';
import { ImageViewer, type ViewedImage } from './ImageViewer';
import { BrowserPanel, type BrowserCommand } from './Browser';
import { ContextMeter, LimitRows } from './Usage';
import { TerminalDock } from './Terminal';
import { Asks, type Ask } from './Asks';
import { ComposerMenu } from './ComposerMenu';
import { useActiveConnectors } from './Connectors';
import {
  AgentMenu,
  SkillMenu,
  useAtelierChoice,
  useAtelierPermission,
  useModels,
  useSkillMenu,
  useSkills,
} from './Choices';
import { ResizeHandle, useStoredWidth } from '@frescokit/ui/resize-handle';
import { PanelSplit } from './PanelSplit';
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
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Button, buttonClass } from '@frescokit/ui/button';
import { Input } from '@frescokit/ui/input';
import { Loader } from '@frescokit/ui/loader';
import { Checkbox } from '@frescokit/ui/motion/checkbox';
import { Crumb, PageHeader } from '@frescokit/ui/page-header';
import { Badge } from '@frescokit/ui/reui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@frescokit/ui/tooltip';
import { AiStatus, type AiStatusState } from '@frescokit/ui/rare/ai-status';
import MatrixOrb from '@frescokit/ui/rare/matrix-orb';
import { PromptBox } from '@frescokit/ui/rare/prompt-box';
import { StreamingResponse, type StreamingResponseLabels } from '@frescokit/ui/rare/streaming-response';
import { GridReveal } from '@frescokit/ui/rare/grid-reveal';
import { AgentProgress } from '@frescokit/ui/agents/loading-states/agent-progress';
import { TodoList, type TodoItemStatus } from '@frescokit/ui/agents/todo-list';
import { MessageScroller } from '@frescokit/ui/agents/message-scroller';
import { ToolResult, ToolResultOutput } from '@frescokit/ui/agents/tool-result';
import { useTheme } from '@frescokit/ui/theme/theme';
import { ThinkingOrb, type OrbState } from 'thinking-orbs';
import { WebSearch, type WebSearchLabels, type WebSource } from '@frescokit/ui/rare/web-search';
import { FRESCOKIT_ACCENT } from '@frescokit/ui/theme/brand';
import { toast } from '@frescokit/ui/toast';
import { cn } from '@frescokit/ui/lib/utils';
import { api, errorKey, PlatformError, type ProjectSummary } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useJob } from '@/jobs';
import { DiffView } from '@/workspace/DiffView';

type CliName = 'claude' | 'codex';
export type Cli = { name: CliName; label: string; version: string; signedIn: boolean; method: string | null };
type Change = { path: string; kind: 'added' | 'changed' | 'deleted'; allowed: boolean; reason?: string; diff: string };
/** 'imported': done outside Forge, in a CLI session brought in (D127); no Apply or Discard. */
type Outcome = 'working' | 'pending' | 'applied' | 'discarded' | 'failed' | 'stopped' | 'imported';
type Turn = {
  id: string;
  at: string;
  cli: CliName;
  attached?: SentFile[];
  prompt: string;
  web: boolean;
  said: string[];
  actions: string[];
  files: { path: string; kind: Change['kind'] }[];
  outcome: Outcome;
  applied?: string[];
  /** Stopped or failed with its work kept for review (D129). */
  kept?: boolean;
  /** Its Apply was undone (D129). */
  undone?: boolean;
  model?: string;
  effort?: string;
  skill?: string;
  usage?: { input: number; output: number; cost?: number; model?: string; window?: number; context?: number };
  memory?: string[];
  images?: string[];
  todos?: { text: string; status: string }[];
  tools?: { command: string; output: string; exit: number | null }[];
  steered?: string[];
};
type Conversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  turns: Turn[];
  run: string | null;
  review: { run: string; changes: Change[] } | null;
  /** The last Apply, while it can be undone (D129). */
  undo?: { id: string; at: string; files: string[]; turns: string[] } | null;
  compactedAt?: string;
  /** Brought in from a CLI's own session (D127). */
  imported?: { cli: CliName; session: string; at: string };
};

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
  /** Its to-do list as it last stood (D116). */
  todos?: { text: string; status: string }[];
  /** The commands it ran, with their output (D116). */
  tools: { command: string; output: string; exit: number | null }[];
  /** Waiting for a free slot, other runs being at the platform's cap (D130). */
  queued: boolean;
};

/** Reads the activity lines into the thread's parts (D104). */
export function readActivity(lines: string[]): Activity {
  const said: string[] = [];
  const pages: string[] = [];
  let query: string | undefined;
  let state: Activity['state'] = 'thinking';
  let detail: string | undefined;
  let todos: Activity['todos'];
  const tools: Activity['tools'] = [];
  let queued = false;
  for (const line of lines) {
    // waiting for a slot until its run starts (D130)
    if (line === 'queued') {
      queued = true;
      continue;
    }
    if (line.startsWith('run ')) queued = false;
    if (line.startsWith('tool {')) {
      try {
        const x = JSON.parse(line.slice(5));
        tools.push(x);
        state = 'analyzing';
        detail = x.command;
      } catch {
        /* not a command */
      }
      continue;
    }
    if (
      line.startsWith('run ') ||
      line.startsWith('usage {') ||
      line.startsWith('image ') ||
      /^context \d+$/.test(line)
    )
      continue;
    if (line.startsWith('todos [')) {
      try {
        todos = JSON.parse(line.slice(6));
      } catch {
        /* not a list */
      }
      continue;
    }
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
  return { text: said.join('\n\n'), state, detail, query, pages, todos, tools, queued };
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
  const listWidth = useStoredWidth('fk-atelier-list-width', 256, 208, 360);
  const panel = useStoredWidth('fk-atelier-browser-width', 520, 380, 1200);
  const reduceMotion = useReducedMotion();
  // the terminal and the browser (D115): their state is kept for next time
  const [terminalOpen, setTerminalOpen] = useState(() => localStorage.getItem('fk-atelier-terminal') === 'open');
  const [browserOpen, setBrowserOpen] = useState(() => localStorage.getItem('fk-atelier-browser') === 'open');
  const [browserWide, setBrowserWide] = useState(false);
  const [applied, setApplied] = useState(0);
  // the AI's commands for the browser (D116): they open it, and it carries them out
  const [commands, setCommands] = useState<BrowserCommand[]>([]);
  const [asks, setAsks] = useState<Ask[]>([]);
  useEffect(() => {
    if (!id) return;
    const events = new EventSource(`/api/projects/${id}/browser/commands`);
    events.onmessage = (m) => {
      const c = JSON.parse(m.data) as BrowserCommand;
      if (c.action === 'ask' || c.action === 'approve') {
        setAsks((all) => [...all, c as Ask]);
        return;
      }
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
  // a folder that went: one message, not every panel failing on its own (D126)
  if (!p.found) return <p className="p-6 text-destructive">{t('error_project_missing')}</p>;
  return (
    // exactly one window tall: the thread scrolls, the composer stays in view
    <div className="flex h-svh min-h-0 min-w-0 overflow-hidden">
      {/* the whole window's height, beside the header too (D122); its own toggle, in its header; folded, a slim rail keeps it and New conversation at hand */}
      {!clis.ready.length || (browserOpen && browserWide) ? null : (
        <motion.div
          className="relative hidden h-full shrink-0 border-e bg-background-subtle md:block"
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
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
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
              {browserOpen && browserWide ? null : (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                  {/* a new key for each conversation: its thread, its job and its composer start afresh */}
                  <Session
                    key={cid ?? 'new'}
                    projectId={p.id}
                    scratch={p.kind === 'scratch'}
                    cid={cid}
                    clis={clis.ready}
                    asks={asks}
                    onAsked={(done) => setAsks((all) => all.filter((x) => x.id !== done))}
                    onApplied={() => {
                      // changes reached the project: an open browser shows them (D115)
                      setApplied((n) => n + 1);
                    }}
                  />
                </div>
              )}
              {/* the right panel: the browser and the terminal, stacked when both are open (D116) */}
              {browserOpen || terminalOpen ? (
                <div
                  className={cn(
                    'relative flex min-h-0 min-w-0 flex-col border-s',
                    browserOpen && browserWide ? 'flex-1' : 'shrink-0',
                  )}
                  style={
                    browserOpen && browserWide
                      ? undefined
                      : { width: Math.max(panel.min, Math.min(panel.width, window.innerWidth - 700)) }
                  }
                >
                  {browserOpen && browserWide ? null : (
                    <ResizeHandle
                      edge="start"
                      width={panel.width}
                      min={panel.min}
                      max={panel.max}
                      onResize={panel.setWidth}
                      onReset={panel.reset}
                      label={t('br_resize')}
                      className="start-0 -translate-x-1/2 rtl:translate-x-1/2"
                    />
                  )}
                  {(() => {
                    const browser = browserOpen ? (
                      <BrowserPanel
                        projectId={p.id}
                        scratch={p.kind === 'scratch'}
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
                    ) : null;
                    const terminal = terminalOpen ? (
                      <TerminalDock
                        projectId={p.id}
                        conversation={cid}
                        fill={!browserOpen}
                        onClose={() => flip('fk-atelier-terminal', setTerminalOpen)}
                      />
                    ) : null;
                    // always the split, the closed pane as null: neither pane remounts when the other
                    // opens or closes; both open, a handle between them shares the height (D118)
                    return <PanelSplit top={browser} bottom={terminal} />;
                  })()}
                </div>
              ) : null}
            </div>
          </AttachmentsProvider>
        ) : (
          <main className="flex-1 overflow-y-auto">
            <Setup clis={clis.data ?? []} />
          </main>
        )}
      </div>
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
  const { t } = useI18n();
  const [query, setQuery] = useState('');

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
      {/* the projects as folders, each with its conversations (D116) */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <ProjectTree projectId={projectId} cid={current} query={query} />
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
    codeWriting: t('code_writing'),
    codeReady: t('code_ready'),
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

/** A sent message with @Claude and @Codex in their colours (D116). */
const withMentions = (text: string) =>
  text.split(/(@(?:claude|codex)\b)/gi).map((part, i) =>
    /^@(claude|codex)$/i.test(part) ? (
      <span key={i} className="font-medium" style={{ color: /codex/i.test(part) ? '#2f6fde' : '#c96442' }}>
        {part}
      </span>
    ) : (
      part
    ),
  );

/** The AI's to-do list, as Claude's desktop app shows it (D116): beUI's Todo List. */
function Todos({ items, open }: { items: { text: string; status: string }[]; open?: boolean }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <TodoList
      items={items.map((x, i) => ({ id: String(i), title: x.text, status: x.status as TodoItemStatus }))}
      defaultOpen={open}
      collapseOnComplete
      labels={{
        title: t('ai_todos'),
        label: t('ai_todos'),
        progress: t('ai_todos_progress'),
        empty: t('ai_todos_empty'),
        pending: t('ai_todo_pending'),
        inProgress: t('ai_todo_in_progress'),
        completed: t('ai_todo_completed'),
        cancelled: t('ai_todo_cancelled'),
      }}
    />
  );
}

/** The commands the AI ran, as beUI's Tool Results (D116): folded, the output inside. */
function Commands({ items }: { items: { command: string; output: string; exit: number | null }[] }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
      {items.map((x, i) => (
        <ToolResult
          key={i}
          tool={t('ai_tool_terminal')}
          title={<span className="font-mono">{x.command}</span>}
          kind="terminal"
          status={x.exit === null ? 'success' : x.exit === 0 ? 'success' : 'error'}
          meta={x.exit !== null && x.exit !== 0 ? t('ai_tool_exit', { code: x.exit }) : undefined}
          defaultOpen={false}
          copyText={x.output}
        >
          <ToolResultOutput>{x.output || t('ai_tool_no_output')}</ToolResultOutput>
        </ToolResult>
      ))}
    </div>
  );
}

/** A message sent while the AI worked (D116): under the request, marked as such. */
function SteerBubble({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <div className="ms-auto grid max-w-[85%] justify-items-end gap-1">
      <span className="text-[11px] text-foreground-subtle">{t('ai_steered')}</span>
      <p className="rounded-2xl rounded-ee-md border bg-muted/60 px-4 py-2 text-[15px] whitespace-pre-wrap">
        {withMentions(text)}
      </p>
    </div>
  );
}

/** Images an AI may add (D114). */
const IMAGE_FILE = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
/** A request for an image, in French, English or Arabic: the generation animation shows while it runs. */
const IMAGE_ASK =
  /\b(image|images|picture|photo|illustration|icon|icône|logo|drawing|draw|dessin|dessine|visuel|banner|bannière|png|svg)\b|صورة|صور|رسم|شعار|أيقونة/i;

/** Pictures whose reveal has played on this page: going back to a conversation does not play it again. */
const REVEALED = new Set<string>();
/**
 * Turns this page saw at work, until they ended (review fix D128): their pictures play Rare UI's Grid
 * Reveal; the others are simply shown. Watching, rather than a time since the turn started, means a long
 * turn still reveals its picture, and a conversation opened later does not replay one.
 */
const WATCHED = new Set<string>();
export const watchTurn = (id: string) => void WATCHED.add(id);

/**
 * A picture the AI made, in its own proportions (D123). Freshly made, Rare UI's Grid Reveal resolves
 * into it, at its own ratio; then, as for older pictures, the picture itself, which a click opens.
 */
export function MadeImage({
  src,
  name,
  turnId,
  onOpen,
}: {
  src: string;
  name: string;
  turnId: string;
  onOpen(): void;
}) {
  const { t } = useI18n();
  const [done, setDone] = useState(() => REVEALED.has(src) || !WATCHED.has(turnId));
  const [ratio, setRatio] = useState<number | null>(null);
  // the picture's own ratio first, so the grid has its frame
  useEffect(() => {
    if (done) return;
    const img = new Image();
    img.onload = () => setRatio(img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1);
    img.onerror = () => setDone(true);
    img.src = src;
  }, [src, done]);
  if (!done)
    return (
      <GridReveal
        src={ratio ? src : null}
        aspect={ratio ?? 4 / 3}
        alt={name}
        caption={t('ai_img_generating')}
        // as wide as the picture will be: at most the column, at most 28rem tall
        style={{ width: `min(28rem, ${28 * (ratio ?? 4 / 3)}rem)` }}
        className="max-w-full"
        onRevealComplete={() => {
          REVEALED.add(src);
          setDone(true);
        }}
        onError={() => setDone(true)}
      />
    );
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t('ai_img_open_name', { name })}
      className="block max-w-full cursor-zoom-in overflow-hidden rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <img alt={name} src={src} className="block h-auto max-h-[28rem] w-auto max-w-full min-w-16" />
    </button>
  );
}

/** The images a turn made (D114), each opening full screen with its editing tools (D123). */
function TurnImages({
  turn,
  projectId,
  run,
  onRequest,
  busy,
}: {
  turn: Turn;
  projectId: string;
  run: string | null;
  onRequest?(text: string, files: File[], note: string): Promise<void>;
  busy?: boolean;
}) {
  const { t } = useI18n();
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<ViewedImage | null>(null);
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
    <div className="grid max-w-md justify-items-start gap-4">
      {images.map((img) => (
        <figure key={img.key} className="grid max-w-full gap-2">
          {/* the buttons sit on the picture itself, whatever its width */}
          <div className="group relative w-fit max-w-full">
            <MadeImage
              src={img.src}
              name={img.name}
              turnId={turn.id}
              onOpen={() => setOpen({ src: img.src, name: img.name })}
            />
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
          <figcaption className="truncate text-xs text-muted-foreground">{img.name}</figcaption>
        </figure>
      ))}
      <ImageViewer image={open} onClose={() => setOpen(null)} onRequest={onRequest} busy={busy} />
    </div>
  );
}

/** A finished turn, as saved: the request, who answered and how it ended, the pages, the words. */
function SavedTurn({
  turn,
  projectId,
  run,
  onImageRequest,
  busy,
}: {
  turn: Turn;
  projectId: string;
  run: string | null;
  onImageRequest?(text: string, files: File[], note: string): Promise<void>;
  busy?: boolean;
}) {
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
    failed: {
      label: turn.kept ? t('ai_out_failed_kept', { n: turn.files.length }) : t('ai_st_error_short'),
      tone: 'text-destructive',
    },
    stopped: {
      label: turn.kept ? t('ai_out_stopped_kept', { n: turn.files.length }) : t('ai_out_stopped'),
      tone: turn.kept ? 'text-primary' : 'text-foreground-subtle',
    },
    imported: { label: t('ai_out_imported'), tone: 'text-foreground-subtle' },
  };
  const settled = turn.outcome === 'working' ? null : ended[turn.outcome];
  // an Apply undone says so beside what it wrote (D129)
  const end = settled && turn.undone ? { ...settled, label: `${settled.label} · ${t('ai_out_undone')}` } : settled;
  return (
    <article className="grid min-w-0 gap-4" aria-label={turn.prompt}>
      {turn.attached?.length ? <SentFiles files={turn.attached} projectId={projectId} /> : null}
      {/* data-slot and data-from as on beUI's Message rows: the scroller's rail lists and previews them (D122) */}
      <p
        data-slot="message"
        data-from="user"
        className="ms-auto max-w-[85%] rounded-2xl rounded-ee-md bg-muted px-4 py-2.5 text-[15px] whitespace-pre-wrap"
      >
        {withMentions(turn.prompt)}
      </p>
      {(turn.steered ?? []).map((x, i) => (
        <SteerBubble key={i} text={x} />
      ))}
      <div data-slot="message" data-from="assistant" className="grid min-w-0 gap-4">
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
        {turn.todos?.length ? <Todos items={turn.todos} open={false} /> : null}
        {turn.tools?.length ? <Commands items={turn.tools} /> : null}
        {activity.query || activity.pages.length ? (
          <WebSearch
            sources={sourcesOf(activity.pages)}
            query={activity.query}
            status="done"
            defaultOpen={false}
            labels={labels.web}
          />
        ) : null}
        {text ? (
          <div data-slot="message-content" className="min-w-0">
            <StreamingResponse text={text} status="done" labels={labels.stream} />
          </div>
        ) : null}
        <TurnImages turn={turn} projectId={projectId} run={run} onRequest={onImageRequest} busy={busy} />
        {turn.memory?.length ? (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Brain aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {t('ai_memory_saved')} {turn.memory.join(' · ')}
            </span>
          </p>
        ) : null}
      </div>
    </article>
  );
}

function Session({
  projectId,
  cid,
  clis,
  onApplied,
  asks = [],
  onAsked,
  scratch = false,
}: {
  projectId: string;
  /** A project from scratch (D126): no FrescoKit core, so the texts say nothing of one. */
  scratch?: boolean;
  cid?: string;
  clis: Cli[];
  onApplied?(): void;
  asks?: Ask[];
  onAsked?(id: string): void;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const elapsed = useElapsed();
  const labels = useKitLabels();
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
  const permission = useAtelierPermission();
  const activeConnectors = useActiveConnectors(projectId);
  const attachments = useAttachments();
  const attachFiles = useAttachFiles(projectId);
  const addFiles = (files: FileList | File[]) => void attachFiles(files).catch((e) => toast.error(t(errorKey(e))));
  const drop = useFileDrop(addFiles);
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
  /** `until`: the job has ended; the turns saved before it, the only ones shown until the conversation is read again. */
  type Live = { prompt: string; web: boolean; cli: CliName; attached?: SentFile[]; until?: Set<string> };
  // a conversation just made for the first request: its job comes along in the navigation
  const [arrival] = useState(() => location.state as { job?: string; live?: Live } | null);
  const [live, setLive] = useState<Live | null>(arrival?.job ? (arrival.live ?? null) : null);
  const [failed, setFailed] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  // files the project changed since the copy was made, where the AI's changes clash with them (D129)
  const [conflicts, setConflicts] = useState<string[] | null>(null);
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
  // a turn seen at work here (this tab's job, or one followed from another tab) reveals its pictures (D128)
  useEffect(() => {
    for (const x of c?.turns ?? []) if (x.outcome === 'working') watchTurn(x.id);
  }, [c]);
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
    // the turn is saved by now: the thread shows it from the conversation once that is read again. Until
    // then the live turn stays, its image grid included, so nothing blinks out between the two (D128)
    setChosen(null);
    const key = ['conversation', projectId, cid];
    const until = new Set(
      (qc.getQueryData<Conversation>(key)?.turns ?? []).filter((x) => x.outcome !== 'working').map((x) => x.id),
    );
    setLive((l) => (l ? { ...l, until } : l));
    void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
    void qc.refetchQueries({ queryKey: key }).finally(() => {
      // the turns this job made: this page watched them, so their pictures are revealed
      for (const x of qc.getQueryData<Conversation>(key)?.turns ?? []) if (!until.has(x.id)) watchTurn(x.id);
      // after the conversation's new turns have rendered (hidden while `until` holds)
      setTimeout(() => setLive(null), 0);
    });
  });

  useEffect(() => {
    if (arrival?.job) {
      job.follow(arrival.job);
      navigate(location.pathname, { replace: true, state: null });
    }
    // once, on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // a new message, or a reply saved: to the end; while the AI works, the Message Scroller follows it (D122)
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [c?.turns.length, live]);

  // messages sent while it works (steering, D116): shown under the request, answered in the run
  const [steered, setSteered] = useState<string[]>([]);
  /**
   * The request, with the attachments waiting in the composer and any given here (an image's marks, D123).
   * `from.viewer`: sent from the image viewer, which keeps its marks and words and shows the error itself
   * when this fails, so the composer is left alone and the error is thrown back (review fix D128).
   */
  const send = async (text: string, extra: NewAttachment[] = [], from: { note?: string; viewer?: boolean } = {}) => {
    const items = [...(attachments?.items ?? []), ...extra];
    const failed = (e: unknown) => {
      if (from.viewer) throw e;
      setPrompt(text);
      toast.error(t(errorKey(e)));
    };
    if (job.running && cid) {
      if (!from.viewer) setPrompt('');
      try {
        const r = await api<{ mode: 'live' | 'queued' }>(`/api/projects/${projectId}/conversations/${cid}/steer`, {
          body: { text },
        });
        setSteered((x) => [...x, text]);
        if (r.mode === 'queued') toast(t('ai_steer_queued'));
      } catch (e) {
        failed(e);
      }
      return;
    }
    setSteered([]);
    // the web and commands are the AI's to use when it needs them, as in Claude and Codex (D115)
    const useWeb = true;
    const sentFiles = sentAttachments(items);
    const next = { prompt: text, web: useWeb, cli, ...(sentFiles.length ? { attached: sentFiles } : {}) };
    setFailed(false);
    setReviewing(false);
    try {
      // the first request makes the conversation
      const id = cid ?? (await api<Conversation>(`/api/projects/${projectId}/conversations`, { body: {} })).id;
      // read by the AI before the request, kept out of the person's bubble (D124, D123; review fix D128)
      const note = attachmentsText(items) + (from.note ? `${from.note}\n\n` : '');
      const skill = skillIn(text);
      const asked = skill ? text.slice(skill.length + 1).trim() : text;
      const r = await api<{ job: string }>(`/api/projects/${projectId}/conversations/${id}/turns`, {
        body: {
          cli,
          prompt: asked,
          ...(note ? { note } : {}),
          web: useWeb,
          model: choice.model,
          effort: choice.effort,
          speed: choice.speed,
          ultracode: choice.ultracode === true,
          permission: permission.permission,
          skill,
          connectors: activeConnectors.names,
          commands: true,
          choices: choices.all,
          files: attachedFiles(items),
          attachments: sentFiles.map(({ upload, name, size }) => ({ upload, name, size })),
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
      failed(e);
    }
  };
  // a change asked from the image viewer: its marked copy and mask go up as attachments, then the request
  const requestImageChange = async (text: string, files: File[], note: string) => {
    const added = await uploadAttachments(projectId, files);
    await send(text, added, { note, viewer: true });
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
  // a core change waits for a deliberate tick (D116): it is allowed, but an upgrade replaces it
  const picked =
    chosen ?? new Set(review?.changes.filter((x) => x.allowed && x.reason !== 'file_core').map((x) => x.path));
  const apply = (force = false) =>
    void api<{ applied: string[]; merged: string[] }>(`/api/projects/${projectId}/conversations/${cid}/apply`, {
      body: { files: [...picked], force },
    })
      .then((r) => {
        setConflicts(null);
        toast.success(t('ai_applied', { n: r.applied.length }), {
          description: r.merged.length ? t('ai_applied_merged', { n: r.merged.length }) : undefined,
        });
        onApplied?.();
        for (const key of ['files', 'file', 'project', 'modules'])
          void qc.invalidateQueries({ queryKey: [key, projectId] });
        setReviewing(false);
        setChosen(null);
        refresh();
      })
      .catch((e) => {
        if (e instanceof PlatformError && e.code === 'ai_apply_conflict') setConflicts(e.details.files ?? []);
        else toast.error(t(errorKey(e)));
      });
  // the last Apply put back as it was (D129), when nothing changed its files since
  const undo = () =>
    void api<{ restored: string[] }>(`/api/projects/${projectId}/conversations/${cid}/undo`, { body: {} })
      .then((r) => {
        toast.success(t('ai_undone', { n: r.restored.length }));
        onApplied?.();
        for (const key of ['files', 'file', 'project', 'modules'])
          void qc.invalidateQueries({ queryKey: [key, projectId] });
        refresh();
      })
      .catch((e) => {
        if (e instanceof PlatformError && e.code === 'ai_undo_changed')
          toast.error(t('error_ai_undo_changed'), { description: (e.details.files ?? []).join(', ') });
        else toast.error(t(errorKey(e)));
      });
  const conflictDialog = (
    <AlertDialog open={!!conflicts} onOpenChange={(o) => !o && setConflicts(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('ai_conflict_title', { n: conflicts?.length ?? 0 })}</AlertDialogTitle>
          <AlertDialogDescription>{t('ai_conflict_lead')}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="grid max-h-48 gap-1 overflow-y-auto rounded-lg border bg-muted/40 p-2">
          {(conflicts ?? []).map((f) => (
            <li key={f} dir="ltr" className="truncate text-start font-mono text-xs">
              {f}
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('ai_conflict_keep')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => apply(true)}>
            {t('ai_conflict_force')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  // review: the files on one side, the chosen file's diff on the other
  if (review && reviewing) {
    const file =
      shown && review.changes.some((x) => x.path === shown)
        ? shown
        : (review.changes.find((x) => x.allowed) ?? review.changes[0])?.path;
    const diff = review.changes.find((x) => x.path === file)?.diff ?? '';
    return (
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {conflictDialog}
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
          <Button onClick={() => apply()} disabled={!picked.size}>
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

  const saved = (c?.turns ?? []).filter(
    (x) => !live || (x.outcome !== 'working' && (!live.until || live.until.has(x.id))),
  );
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
    // files can be dropped anywhere on the conversation (D116)
    <main className="relative flex min-h-0 min-w-0 flex-1 flex-col" {...drop.bind}>
      <DropOverlay show={drop.dragging} />
      {/* the thread: beUI's Message Scroller (D122) follows the reply while the reader stays at the end,
          and offers a way back once they scroll up; reachable with the keyboard (axe: scrollable-region-focusable) */}
      <MessageScroller
        className="flex-1"
        viewportClassName="overflow-x-hidden"
        viewportProps={{ tabIndex: 0 }}
        contentClassName="mx-auto flex w-full max-w-2xl min-w-0 flex-col gap-8 px-6 py-10 [&>*]:min-w-0"
        label={t('ai_thread')}
        busy={job.running}
        // beUI's rail on the inline end: a tick per message, its preview on hover or focus, a click jumps to it
        navigation="rail"
        navigationLabel={t('ai_rail_label')}
        labels={{
          label: t('ai_thread'),
          jumpToLatest: t('ai_jump_latest'),
          navigationLabel: t('ai_rail_label'),
          preview: t('ai_rail_preview'),
          goToUser: t('ai_rail_user'),
          goToAssistant: t('ai_rail_assistant'),
          goToMessage: t('ai_rail_message'),
        }}
      >
        {empty ? (
          // before the first request: the orb, and how it works
          <div className="flex flex-col items-center gap-4 pt-8 text-center">
            <MatrixOrb size={96} dots={11} zoom={1.4} state="thinking" showLabel={false} />
            <div className="grid gap-1.5">
              <h2 className="text-xl font-medium tracking-tight">{t('ai_help')}</h2>
              <p className="max-w-lg text-pretty text-muted-foreground">
                {t(scratch ? 'ai_lead_conv_scratch' : 'ai_lead_conv')}
              </p>
            </div>
          </div>
        ) : null}
        {c?.imported ? (
          // where an imported conversation came from (D127)
          <p className="flex items-center justify-center gap-1.5 text-xs text-foreground-subtle">
            <ProviderIcon cli={c.imported.cli} className="size-3.5" />
            {t('ai_import_from', {
              cli: CLI_LABEL[c.imported.cli],
              date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(c.imported.at)),
            })}
          </p>
        ) : null}
        {saved.map((x) => (
          <SavedTurn
            key={x.id}
            turn={x}
            projectId={projectId}
            run={c?.review?.run ?? c?.run ?? null}
            onImageRequest={requestImageChange}
            busy={job.running}
          />
        ))}
        {live ? (
          <article className="grid min-w-0 gap-4" aria-label={live.prompt}>
            {live.attached?.length ? <SentFiles files={live.attached} projectId={projectId} /> : null}
            <p
              data-slot="message"
              data-from="user"
              className="ms-auto max-w-[85%] rounded-2xl rounded-ee-md bg-muted px-4 py-2.5 text-[15px] whitespace-pre-wrap"
            >
              {withMentions(live.prompt)}
            </p>
            {steered.map((x, i) => (
              <SteerBubble key={i} text={x} />
            ))}
            <div data-slot="message" data-from="assistant" className="grid min-w-0 gap-4">
              {activity.todos?.length ? <Todos items={activity.todos} open /> : null}
              {activity.tools.length ? <Commands items={activity.tools} /> : null}
              <AiStatus
                state={status}
                detail={job.running ? activity.detail : undefined}
                formatTime={elapsed}
                // libraries.dev's thinking orbs, in the accent, while the AI works (D114): its own sign
                states={{
                  thinking: {
                    label: activity.queued ? t('ai_st_queued') : t('ai_st_thinking'),
                    icon: <Orb state="working" />,
                  },
                  researching: { label: t('ai_st_researching'), icon: <Orb state="searching" /> },
                  analyzing: { label: t('ai_st_analyzing'), icon: <Orb state="solving" /> },
                  writing: { label: t('ai_st_writing'), icon: <Orb state="composing" /> },
                  done: { label: (time) => (time ? t('ai_st_done', { time }) : t('ai_st_done_short')) },
                  error: { label: (time) => (time ? t('ai_st_error', { time }) : t('ai_st_error_short')) },
                }}
              />
              {/* an image asked for: the grid reveal's tiles until the turn ends (D114, D123) */}
              {(job.running || live.until) && IMAGE_ASK.test(live.prompt) ? (
                // where the finished image appears (TurnImages), in the same grid
                <div className="grid max-w-md">
                  <GridReveal src={null} aspect={4 / 3} caption={t('ai_img_generating')} />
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
                <div data-slot="message-content" className="min-w-0">
                  <StreamingResponse
                    text={activity.text}
                    status={job.running ? 'streaming' : failed ? 'stopped' : 'done'}
                    actions={false}
                    labels={labels.stream}
                  />
                </div>
              ) : null}
            </div>
          </article>
        ) : null}
        {/* the AI waits on the person: its question or its permission request (D116) */}
        <Asks projectId={projectId} asks={asks} onDone={(id) => onAsked?.(id)} />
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
        {/* the last Apply can be undone while nothing changed its files since (D129) */}
        {c?.undo && !review && !live ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
            <p className="min-w-0 flex-1 text-sm">
              {t('ai_undo_lead', { n: c.undo.files.length })}
              <span className="block text-xs text-muted-foreground">{t('ai_undo_hint')}</span>
            </p>
            <Button size="sm" variant="outline" onClick={undo}>
              <ArrowCounterClockwise />
              {t('ai_undo')}
            </Button>
          </div>
        ) : null}
        <div ref={bottom} />
      </MessageScroller>

      {/* the composer stays at the bottom, as in a chat; follow-ups carry on the same working copy */}
      <div className="relative mx-auto w-full max-w-2xl px-6 pb-6">
        <SkillMenu menu={skillMenu} />
        <SkillMenu menu={mentionMenu} prefix="@" />
        <PromptBox
          // what is attached sits inside the box, above the text, as in Claude (D116)
          header={attachments?.items.length ? <AttachmentCards /> : undefined}
          value={prompt}
          onValueChange={setPrompt}
          decorate={decorate}
          onSubmit={(text) => void send(text)}
          status={job.running ? 'streaming' : 'idle'}
          onStop={stop}
          placeholder={empty ? t(scratch ? 'ai_placeholder_scratch' : 'ai_placeholder') : t('ai_placeholder_followup')}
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
              {/* the + : files, a folder, slash commands, connectors and permissions, as in Claude (D116) */}
              <ComposerMenu
                onFiles={addFiles}
                onSlash={() => setPrompt('/')}
                connectors={activeConnectors}
                permission={permission}
              />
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
                permission={permission}
                footer={(name) => <LimitRows cli={name} />}
              />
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

/*
 * "Help me write this" (BRIEF §6, DECISIONS.md D65–D69, D103–D105): shown only when Claude Code or
 * the Codex CLI is installed and signed in here. It is Forge (`/atelier/:id/:conversation`, D115): the
 * project's conversations on one side, the open one on the other, on beUI's Chat App (D132, D133): the
 * thread's turns in `Thread.tsx`, the composer beUI's Prompt Input.
 * A conversation is the platform's, not a CLI's, so Claude Code and Codex share it: either can take the
 * next turn with everything said before. Turns work on one copy of the project until its changes are
 * applied (only the files ticked and allowed) or discarded.
 */
import {
  ArrowLeft,
  Browsers,
  ChatCircle,
  FileCode,
  ListChecks,
  NotePencil,
  Pulse,
  SidebarSimple,
  TerminalWindow,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageMarker, MessageScroller } from '@frescokit/ui/agents/message';
import { PromptInput, type PromptCommand } from '@frescokit/ui/agents/prompt-input';
import { AnimatedSidebarTrigger, useAnimatedSidebar } from '@frescokit/ui/motion/animated-sidebar';
import { setSoundsMuted, SoundProvider } from '@frescokit/ui/lib/sound';
import { ProjectCrumb, rememberAtelierProject } from './Atelier';
import { Activity, ActivityPanel } from './Activity';
import { ProviderIcon } from './ProviderIcons';
import {
  AttachmentCards,
  DropOverlay,
  useFileDrop,
  AttachmentsProvider,
  attachedFiles,
  sentAttachments,
  isPasted,
  type SentFile,
  attachmentsText,
  useAttachFiles,
  useAttachments,
  uploadAttachments,
  type Attachment,
  type NewAttachment,
} from './Attachments';
import { FromGitHub, FromMark, type From } from './FromGitHub';
import { BrowserPanel, localVisit, type BrowserCommand, type Visit } from './Browser';
import { ContextMeter, LimitRows } from './Usage';
import { TerminalDock } from './Terminal';
import { Asks, type Ask } from './Asks';
import { ComposerMenu } from './ComposerMenu';
import { useActiveConnectors } from './Connectors';
import { draftKey, putBack, readDraft, updateDraft, useDraft } from './drafts';
import { useVoice, VoiceButton, VoiceDialog, VoiceGlow } from '@/speech/Voice';
import { SinopisSkeleton, ThreadSkeleton } from '@/Skeletons';
import { useForgeMigration, useForgeSettings } from './forge-settings';
import { notify } from './notify';
import {
  AgentMenu,
  SkillMenu,
  useAtelierChoice,
  useAtelierPermission,
  useModels,
  useSkills,
  type CliName,
} from './Choices';
import { CLI_LABEL, LiveTurn, readActivity, SavedTurn, usageText, watchTurn, type Steered, type Turn } from './Thread';
import { ResizeHandle, useStoredWidth } from '@frescokit/ui/resize-handle';
import { PanelSplit } from './PanelSplit';
import { AgainNote, FromChat, type Origin } from './Again';
import { ArchivedNote } from './Archived';
import { AuditButton, AuditCard, FindingCard, useAudit, whereOf, type Audit } from './Audit';
import { PlanBar } from './PlanBar';
import { ConversationProposals } from './Proposals';
import { TasksRunning } from './Helpers';
import { helpersIn, settled, TasksCtx, useTasks, type LiveTasks, type Shown } from './tasks';
import { TasksPanel } from './TasksPanel';
import { FileName, FilesProvider } from './FileName';
import { FilesPanel, type AskedFile } from './FilesPanel';
import { Segmented } from '@frescokit/ui/segmented';
import { useMentions } from './Mentions';
import { QuoteButton } from './Quote';
import { ChatStart } from './ChatStart';
import { convPath } from './chats';
import { NeedsProject } from './ToCode';
import { secretIn, WentBack } from './secrets';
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
import { Checkbox } from '@frescokit/ui/motion/checkbox';
import { Crumb, PageHeader } from '@frescokit/ui/page-header';
import { Badge } from '@frescokit/ui/reui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@frescokit/ui/tooltip';
import MatrixOrb from '@frescokit/ui/rare/matrix-orb';
import { toast } from '@frescokit/ui/toast';
import { cn } from '@frescokit/ui/lib/utils';
import { api, errorKey, PlatformError, type ProjectSummary } from '@/api';
import { useConfirm } from '@/Confirm';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useJob } from '@/jobs';
import { NextStep } from './NextStep';
import { PullCard, type HandOff } from './PullFollow';
import { PullButton, type Pull } from './PullRequest';
import { ChecksBar } from './Checks';
import { AppliedCard, type Undo } from './Commit';
import { LimitCard, type Limited } from '@/workspace/Limit';
import { FileViewer } from './FileViewer';
import { isLargePaste, MAX_MESSAGE, PasteDialog, pasteFile } from '@/workspace/Paste';
import { useTryVersion, VersionButton } from '@/workspace/Version';
import { NotedDiff, NotesBar, useDiffNotes } from '@/workspace/DiffNotes';

export type Cli = { name: CliName; label: string; version: string; signedIn: boolean; method: string | null };
type Change = { path: string; kind: 'added' | 'changed' | 'deleted'; allowed: boolean; reason?: string; diff: string };
type Conversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  turns: Turn[];
  run: string | null;
  /** Put away then (D188). */
  archived?: string;
  /** The conversation it was started again from (D190). */
  again?: Origin;
  /** The chat it carries on (D198). */
  chat?: { cid: string; title: string };
  /** What another AI found in the changes that wait (D189), and whether one is reading them. */
  audit?: Audit;
  auditing?: boolean;
  review: { run: string; changes: Change[] } | null;
  /** Git could not list what its copy holds, which is kept (D202). */
  unread?: boolean;
  undo?: Undo | null;
  pull?: Pull | null;
  /** The request its AI's usage limit stopped (D154). */
  limited?: Limited;
  compactedAt?: string;
  /** At work now (D139): its job, and the first turn that job made. */
  job?: { id: string; turn: string };
  /** Brought in from a CLI's own session (D127). */
  /** The issue or pull request it was started from (D185). */
  from?: From;
  imported?: { cli: CliName; session: string; at: string };
};

/** The narrowest the conversation gets beside the browser (D175). */
const CONVERSATION_MIN = 360;
/**
 * The column of the thread and of the box under it, one for both, so their edges meet at any width (D192). The
 * margins hold the rail of the messages on one side, and as much on the other.
 */
const COLUMN = 'mx-auto w-full max-w-[44rem] px-10';

/** The run's id, from its first activity line (`run <id>`), for Stop. */
export const runOf = (lines: string[]) => lines.find((l) => l.startsWith('run '))?.slice(4) ?? null;

/** Today, this week (the last 7 days) or older, for grouping the list. */
export function ageOf(iso: string, now = Date.now()): 'today' | 'week' | 'older' {
  const d = new Date(iso);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (d.getTime() >= start.getTime()) return 'today';
  return now - d.getTime() < 7 * 86_400_000 ? 'week' : 'older';
}

export const useClis = () => {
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

/** Opening the browser folds the platform's sidebar once, for room (D108, D177); its toggle still works. */
export function FoldWhen({ signal }: { signal: number }) {
  const { setOpen } = useAnimatedSidebar();
  // once for each signal: setOpen is a new one at every render of the sidebar, and folding draws it again
  const done = useRef(0);
  useEffect(() => {
    if (signal === done.current) return;
    done.current = signal;
    setOpen(false);
  }, [signal, setOpen]);
  return null;
}

/**
 * The page (D132, D177): the header, the open conversation and the right panel; its conversations are in the
 * platform's sidebar (`SinopisNav`). beUI's sounds are on here only (Luzi's answer, D131): the platform mutes
 * them everywhere else.
 */
export function AiPage() {
  const { id = '', cid } = useParams();
  const { t } = useI18n();
  const project = useQuery({
    queryKey: ['project', id],
    queryFn: () => api<ProjectSummary>(`/api/projects/${id}`),
  });
  const clis = useClis();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  useEffect(() => {
    navigateRef.current = navigate;
  });
  // the picks a browser kept before D134 go to the platform's settings, once
  useForgeMigration();
  // Chat App's sounds, on unless Forge's settings turn them off (D134; Luzi: on)
  const forge = useForgeSettings().effective;
  const sounds = forge.sounds;
  useEffect(() => setSoundsMuted(!sounds), [sounds]);
  // system notifications (D136), read by the commands' stream without restarting it
  const notifyRef = useRef<{ on: boolean; t: typeof t }>({ on: false, t });
  useEffect(() => {
    notifyRef.current = { on: forge.notifications, t };
  });
  const [fold, setFold] = useState(0);
  const panel = useStoredWidth('fk-atelier-browser-width', 520, 380, 4000);
  // the browser and the terminal take all the row but what the conversation needs to stay usable (D175)
  const [row, setRow] = useState(0);
  const watchRow = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const seen = new ResizeObserver(() => setRow(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const panelMax = Math.max(panel.min, (row || window.innerWidth) - CONVERSATION_MIN);
  const panelWidth = Math.min(panel.width, panelMax);
  // the terminal and the browser (D115): their state is kept for next time
  const [terminalOpen, setTerminalOpen] = useState(() => localStorage.getItem('fk-atelier-terminal') === 'open');
  const [browserOpen, setBrowserOpen] = useState(() => localStorage.getItem('fk-atelier-browser') === 'open');
  const [browserWide, setBrowserWide] = useState(false);
  // the files (D188) share the browser's place, one of the two shown
  const [filesOpen, setFilesOpen] = useState(false);
  // the browser, the files and the tasks share one place, one of them in front
  const [front, setFront] = useState<'browser' | 'files' | 'tasks' | 'activity'>('browser');
  // what stands behind the conversation (D196); a project's start page has it already
  const [activityOpen, setActivityOpen] = useState(false);
  // what the AI's helpers and commands did (D195)
  const [tasksOpen, setTasksOpen] = useState(false);
  const [task, setTask] = useState<{ of?: string; shown: Shown | null }>({ shown: null });
  const [atWork, setAtWork] = useState<LiveTasks | null>(null);
  const tasks = useMemo(
    () => ({
      open: (shown?: Shown) => {
        setTask({ of: cid, shown: shown ?? null });
        setTasksOpen(true);
        setFront('tasks');
        setBrowserWide(false);
      },
      publish: setAtWork,
    }),
    [cid],
  );
  const [asked, setAsked] = useState<AskedFile | null>(null);
  const openBrowser = () => {
    localStorage.setItem('fk-atelier-browser', 'open');
    setBrowserOpen(true);
    setFront('browser');
  };
  const openFile = useCallback((name: string) => {
    setAsked({ name, at: Date.now() });
    setFilesOpen(true);
    setFront('files');
    setBrowserWide(false);
  }, []);
  const opened = [
    ...(filesOpen ? (['files'] as const) : []),
    ...(tasksOpen ? (['tasks'] as const) : []),
    ...(activityOpen && cid ? (['activity'] as const) : []),
    ...(browserOpen ? (['browser'] as const) : []),
  ];
  const inFront = opened.includes(front) ? front : opened[0];
  // a link to a local address opens beside the conversation, not in a tab of the person's browser (D184)
  const [visit, setVisit] = useState<Visit | null>(null);
  const followLink = (e: React.MouseEvent) => {
    const where = localVisit(e);
    if (!where) return;
    e.preventDefault();
    setVisit({ ...where, at: Date.now() });
    openBrowser();
  };
  const [applied, setApplied] = useState(0);
  // the AI's commands for the browser (D116): they open it, and it carries them out
  const [commands, setCommands] = useState<BrowserCommand[]>([]);
  const [asks, setAsks] = useState<Ask[]>([]);
  // the AI's commands go to one page only, the one that shows its conversation
  const [view] = useState(() => Math.random().toString(36).slice(2));
  const shows = useRef(() => {});
  useEffect(() => {
    shows.current = () =>
      void api(`/api/projects/${id}/browser/view`, { body: { view, conversation: cid ?? '' } }).catch(() => {});
    if (id) shows.current();
  }, [id, cid, view]);
  useEffect(() => {
    if (!id) return;
    const events = new EventSource(`/api/projects/${id}/browser/commands?view=${view}`);
    events.onopen = () => shows.current();
    // the sidebar's mark on the conversation that waits (D139)
    const mark = () => void qc.invalidateQueries({ queryKey: ['conversations', id] });
    events.onmessage = (m) => {
      const e = JSON.parse(m.data) as BrowserCommand | { type: 'asks'; asks: Ask[] } | { type: 'settled'; id: string };
      // on connecting, all that wait: a page reloaded or reconnected shows them again (D139)
      if ('type' in e) {
        if (e.type === 'asks') setAsks(e.asks);
        else setAsks((all) => all.filter((x) => x.id !== e.id));
        return mark();
      }
      const c = e;
      if (c.action === 'ask' || c.action === 'approve') {
        const ask = c as Ask;
        setAsks((all) => [...all.filter((x) => x.id !== ask.id), ask]);
        mark();
        // with Forge in the background, a system notification when the person is turned on to it (D136)
        const n = notifyRef.current;
        if (n.on)
          void notify({
            title: n.t(c.action === 'ask' ? 'forge_notify_ask' : 'forge_notify_approve', { name: c.agent }),
            body: c.action === 'ask' ? String(c.args.question ?? '').slice(0, 200) : undefined,
            tag: `forge-ask-${c.id}`,
            open: () => ask.conversation && navigateRef.current(`/atelier/${id}/${ask.conversation}`),
          });
        return;
      }
      setCommands((all) => [...all, c]);
      // the AI looks at its page: a page hidden behind the files has nothing to look at
      setFront('browser');
      setBrowserOpen((open) => {
        if (!open) localStorage.setItem('fk-atelier-browser', 'open');
        return true;
      });
    };
    return () => {
      events.close();
      setAsks([]);
    };
  }, [id, qc, view]);
  const flip = (key: string, set: (f: (o: boolean) => boolean) => void) =>
    set((o) => {
      localStorage.setItem(key, o ? 'closed' : 'open');
      return !o;
    });

  useEffect(() => {
    if (project.data) rememberAtelierProject(project.data.id);
  }, [project.data]);

  if (project.isPending || clis.isPending) return <SinopisSkeleton begun={!!cid} />;
  if (project.error) return <p className="p-6 text-destructive">{t(errorKey(project.error))}</p>;
  const p = project.data;
  // a folder that went: one message, not every panel failing on its own (D126)
  if (!p.found) return <p className="p-6 text-destructive">{t('error_project_missing')}</p>;
  return (
    <SoundProvider enabled>
      {/* exactly one window tall: the thread scrolls, the composer stays in view */}
      <div className="flex h-svh w-full min-w-0 flex-col overflow-hidden">
        <FoldWhen signal={fold} />
        <PageHeader
          crumbs={
            <>
              {/* on a phone the sidebar is a drawer: its way in */}
              <AnimatedSidebarTrigger
                title={t('toggle_sidebar')}
                className={buttonClass('ghost', 'icon-sm', '-ms-2 text-muted-foreground md:hidden')}
              >
                <SidebarSimple className="size-4 rtl:-scale-x-100" />
              </AnimatedSidebarTrigger>
              <Crumb>
                <ProjectCrumb project={p} />
              </Crumb>
            </>
          }
          title={t('ai_page_title')}
          actions={
            <span className="flex flex-wrap items-center gap-1.5">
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
                  // opening the browser folds the column once, for room; its toggle still works
                  if (!browserOpen) setFold((n) => n + 1);
                  setFront('browser');
                  flip('fk-atelier-browser', setBrowserOpen);
                }}
                className={cn(browserOpen && 'bg-accent')}
              >
                <Browsers />
                {t('br_title')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-pressed={filesOpen}
                onClick={() => {
                  setFilesOpen(!filesOpen);
                  setFront('files');
                  if (!filesOpen) setBrowserWide(false);
                }}
                className={cn(filesOpen && 'bg-accent')}
              >
                <FileCode />
                {t('files_title')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-pressed={tasksOpen}
                onClick={() => (tasksOpen ? setTasksOpen(false) : tasks.open())}
                className={cn(tasksOpen && 'bg-accent')}
              >
                <ListChecks />
                {t('tasks_title')}
              </Button>
              {cid ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={activityOpen}
                  onClick={() => {
                    setActivityOpen(!activityOpen);
                    setFront('activity');
                    if (!activityOpen) setBrowserWide(false);
                  }}
                  className={cn(activityOpen && 'bg-accent')}
                >
                  <Pulse />
                  {t('act_title')}
                </Button>
              ) : null}
            </span>
          }
        />
        {clis.ready.length ? (
          <AttachmentsProvider draft={draftKey(p.id, cid)}>
            <FilesProvider projectId={p.id} cid={cid} onOpen={openFile}>
              <TasksCtx.Provider value={tasks}>
                <div ref={watchRow} className="flex min-h-0 flex-1">
                  {browserOpen && browserWide ? null : (
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col" onClick={followLink}>
                      {/* a new key for each conversation: its thread, its job and its composer start afresh */}
                      <Session
                        key={cid ?? 'new'}
                        projectId={p.id}
                        scratch={p.kind === 'scratch'}
                        cid={cid}
                        clis={clis.ready}
                        // each question in the conversation whose AI asked it (D139)
                        asks={asks.filter((x) => !x.conversation || x.conversation === cid)}
                        onAsked={(done) => setAsks((all) => all.filter((x) => x.id !== done))}
                        onApplied={() => {
                          // changes reached the project: an open browser shows them (D115)
                          setApplied((n) => n + 1);
                        }}
                        onBrowser={openBrowser}
                      />
                    </div>
                  )}
                  {/* the right panel: the browser and the terminal, stacked when both are open (D116) */}
                  {opened.length || terminalOpen ? (
                    <div
                      className={cn(
                        'relative flex min-h-0 min-w-0 flex-col border-s',
                        browserOpen && browserWide ? 'flex-1' : 'shrink-0',
                      )}
                      style={browserOpen && browserWide ? undefined : { width: panelWidth }}
                    >
                      {browserOpen && browserWide ? null : (
                        <ResizeHandle
                          edge="start"
                          width={panelWidth}
                          min={panel.min}
                          max={panelMax}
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
                            cid={cid}
                            scratch={p.kind === 'scratch'}
                            expanded={browserWide}
                            onExpand={() => {
                              // the whole row for it: the sidebar folds once, as when it opens
                              if (!browserWide) setFold((n) => n + 1);
                              setBrowserWide((w) => !w);
                            }}
                            onClose={() => {
                              setBrowserWide(false);
                              flip('fk-atelier-browser', setBrowserOpen);
                            }}
                            reloadKey={applied}
                            commands={commands}
                            visit={visit}
                            onVisited={() => setVisit(null)}
                            onHandled={(done) => setCommands((all) => all.filter((x) => x.id !== done))}
                          />
                        ) : null;
                        const terminal = terminalOpen ? (
                          <TerminalDock
                            projectId={p.id}
                            conversation={cid}
                            fill={!opened.length}
                            onClose={() => flip('fk-atelier-terminal', setTerminalOpen)}
                          />
                        ) : null;
                        // the browser and the files keep what they show while the other is in front (D188)
                        const top = opened.length ? (
                          <>
                            {opened.length > 1 ? (
                              <Segmented
                                className="m-2 mb-0 self-start"
                                label={t('panel_shows')}
                                value={inFront!}
                                onChange={(v) => setFront(v)}
                                options={opened.map((value) => ({
                                  value,
                                  label: t(
                                    (
                                      {
                                        files: 'files_title',
                                        tasks: 'tasks_title',
                                        activity: 'act_title',
                                        browser: 'br_title',
                                      } as const
                                    )[value],
                                  ),
                                }))}
                              />
                            ) : null}
                            {filesOpen ? (
                              <div className={cn('flex min-h-0 flex-1 flex-col', inFront !== 'files' && 'hidden')}>
                                <FilesPanel
                                  key={`files:${cid ?? 'new'}`}
                                  projectId={p.id}
                                  cid={cid}
                                  asked={asked}
                                  onAsked={() => setAsked(null)}
                                  onClose={() => setFilesOpen(false)}
                                />
                              </div>
                            ) : null}
                            {tasksOpen ? (
                              <div className={cn('flex min-h-0 flex-1 flex-col', inFront !== 'tasks' && 'hidden')}>
                                <TasksPanel
                                  projectId={p.id}
                                  cid={cid}
                                  live={atWork}
                                  // what was open of another conversation is not this one's
                                  shown={task.of === cid ? task.shown : null}
                                  onShow={(shown) => setTask({ of: cid, shown })}
                                  onClose={() => setTasksOpen(false)}
                                />
                              </div>
                            ) : null}
                            {activityOpen && cid ? (
                              <div className={cn('flex min-h-0 flex-1 flex-col', inFront !== 'activity' && 'hidden')}>
                                <ActivityPanel projectId={p.id} cid={cid} onClose={() => setActivityOpen(false)} />
                              </div>
                            ) : null}
                            {browser ? (
                              <div className={cn('flex min-h-0 flex-1 flex-col', inFront !== 'browser' && 'hidden')}>
                                {browser}
                              </div>
                            ) : null}
                          </>
                        ) : null;
                        // always the split, the closed pane as null: neither pane remounts when the other
                        // opens or closes; both open, a handle between them shares the height (D118)
                        return <PanelSplit top={top} bottom={terminal} />;
                      })()}
                    </div>
                  ) : null}
                </div>
              </TasksCtx.Provider>
            </FilesProvider>
          </AttachmentsProvider>
        ) : (
          <main className="flex-1 overflow-y-auto">
            <Setup clis={clis.data ?? []} />
          </main>
        )}
      </div>
    </SoundProvider>
  );
}

type ChatOptions = {
  /** Where what is written is kept: a private one's own. */
  draft: string;
  private: boolean;
  /** Without the memory; it can be changed before the first message. */
  forgetful: boolean;
  setForgetful?(on: boolean): void;
  /** What its AI would need a project for. */
  onCode(ask: string): void;
};

/** The open conversation: the thread, the review, and the composer (exported for tests). */
export function Session({
  projectId,
  cid,
  clis,
  onApplied,
  onBrowser = () => {},
  asks = [],
  onAsked,
  scratch = false,
  chat,
}: {
  projectId: string;
  /** A project from scratch (D126): no FrescoKit core, so the texts say nothing of one. */
  scratch?: boolean;
  /** A chat, with no project (D198): nothing to review or apply, and what it makes is shown beside it. */
  chat?: ChatOptions;
  cid?: string;
  clis: Cli[];
  onApplied?(): void;
  /** Opens Sinopis's browser, where the AI's version shows (D151). */
  onBrowser?(): void;
  asks?: Ask[];
  onAsked?(id: string): void;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  // the CLI that answered last carries on (a new conversation arrives with its first request's)
  const [arrivalCli] = useState(() => (location.state as { live?: { cli?: CliName } } | null)?.live?.cli);
  const [cli, setCli] = useState<CliName>(
    arrivalCli && clis.some((x) => x.name === arrivalCli) ? arrivalCli : clis[0]!.name,
  );
  // what is written and not sent, kept per conversation (D140)
  const draft = chat?.draft ?? draftKey(projectId, cid);
  const prompt = useDraft(draft).text;
  const setPrompt = (text: string) => updateDraft(draft, () => ({ text }));
  const notes = useDiffNotes(draft);
  // the model and effort per CLI, and a skill picked with / (D115)
  const models = useModels();
  const skills = useSkills(projectId);
  // the model, effort, permission and connectors: the project's in Forge's settings (D134)
  const forge = useForgeSettings(projectId);
  const choices = useAtelierChoice(projectId);
  const permission = useAtelierPermission(projectId);
  const activeConnectors = useActiveConnectors(projectId);
  const attachments = useAttachments();
  const attachFiles = useAttachFiles(projectId);
  const addFiles = (files: FileList | File[]) => void attachFiles(files).catch((e) => toast.error(t(errorKey(e))));
  const drop = useFileDrop(addFiles);
  const attachPaste = (pasted: string) => {
    const n = (attachments?.items.filter((a) => a.kind === 'file' && a.pasted).length ?? 0) + 1;
    void uploadAttachments(projectId, [pasteFile(pasted, n)])
      .then(([a]) => a?.kind === 'file' && attachments?.add({ ...a, pasted: true }))
      .catch((e) => {
        // not lost: in the box after all, as far as it goes
        updateDraft(draft, (d) => ({ text: (d.text + pasted).slice(0, MAX_MESSAGE) }));
        toast.error(t(errorKey(e)));
      });
  };
  /** What waits for the person's word because it looks like it holds a secret (D158): its kind, and what to do. */
  const [secret, setSecret] = useState<{ kind: MessageKey; go(): void; back?(): void } | null>(null);
  const guard = (text: string, go: () => void) => {
    const kind = secretIn(text);
    if (kind) setSecret({ kind, go });
    else go();
  };
  /** The same for a request whose sender waits: it throws when the person goes back. */
  const guarded = (text: string) =>
    new Promise<void>((go, no) => {
      const kind = secretIn(text);
      if (kind) setSecret({ kind, go, back: () => no(new WentBack()) });
      else go();
    });
  /** The person's last message here: one just sent, one added while the AI worked, or a turn's. */
  const lastSaid = () => {
    const words = (s?: Steered) => (typeof s === 'string' ? s : s?.text);
    const turn = c?.turns.at(-1);
    return words(steered.at(-1)) ?? live?.prompt ?? words(turn?.steered?.at(-1)) ?? turn?.prompt ?? '';
  };
  const quote = (words: string) => {
    updateDraft(draft, (d) => ({
      text: (d.text.trim() ? `${d.text.trimEnd()}\n\n${words}` : words).slice(0, MAX_MESSAGE),
    }));
    requestAnimationFrame(() => {
      const input = box.current;
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    });
  };
  /** The pasted text open to be read (D152). */
  const [opened, setOpened] = useState<Attachment | null>(null);
  // the skills, as Prompt Input's slash commands (D133): a skill picked from / stays in the text, highlighted,
  // as in Claude; the request starts with it (D116)
  const skillCommands: PromptCommand[] = (skills.data?.[cli] ?? []).map((x) => ({
    value: x.name,
    label: x.name,
    description: x.description,
  }));
  const box = useRef<HTMLTextAreaElement>(null);
  // dictation into the box (D193)
  const voice = useVoice({ draft, box, max: MAX_MESSAGE });
  const [mic, setMic] = useState<HTMLElement | null>(null);
  const skillNames = new Set((skills.data?.[cli] ?? []).map((x) => x.name));
  const skillIn = (text: string) => {
    const m = /^\/([\w:.-]+)(?=\s|$)/.exec(text);
    return m && skillNames.has(m[1]!) ? m[1]! : undefined;
  };
  // a /skill at the start and @Claude / @Codex anywhere, highlighted in the text (D116)
  const decorate = (text: string) => {
    const name = skillIn(text);
    const parts = text.split(/(@(?:claude|codex)\b(?![./\\-]\w)|(?<=^|\s)@(?:"[^"\n]+"|[^\s@"]*[./][^\s@"]*\w))/gi);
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
      if (/^@/.test(part) && k % 2) {
        if (!/^@(claude|codex)$/i.test(part)) return mark(k, part, 'var(--primary)');
        return mark(k, part, /codex/i.test(part) ? '#2f6fde' : '#c96442');
      }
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
  // typing @ offers the two AIs, as typing / offers the skills, and the project's files (D156)
  const mentionMenu = useMentions(
    projectId,
    clis.map((x) => ({ name: x.label.split(' ')[0]!, description: t('ai_mention_hint', { name: x.label }) })),
    prompt,
    setPrompt,
  );
  const choice = choices.all[cli] ?? {};
  /** `until`: the job has ended; the turns saved before it, the only ones shown until the conversation is read again. */
  type Live = {
    prompt: string;
    web: boolean;
    cli: CliName;
    model?: string;
    attached?: SentFile[];
    until?: Set<string>;
    /** Taken up again on opening (D139): the job's first turn, shown live from there on. */
    from?: string;
  };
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
    refetchInterval: (q) => {
      if (live) return false;
      if (q.state.data?.auditing || q.state.data?.turns.some((x) => x.outcome === 'working')) return 2000;
      // a request that goes on by itself (D154), or a pull request that is watched (D191): seen as it happens
      const { limited, pull } = q.state.data ?? {};
      return limited?.at || pull?.watch?.fix || pull?.watch?.land ? 5000 : false;
    },
  });
  const c = conversation.data;
  // a turn seen at work here (this tab's job, or one followed from another tab) reveals its pictures (D128)
  useEffect(() => {
    for (const x of c?.turns ?? []) if (x.outcome === 'working') watchTurn(x.id);
  }, [c]);
  const lastCli = c?.turns.at(-1)?.cli;
  // the one that made the changes that wait, when it is still here
  const author = lastCli && clis.some((x) => x.name === lastCli) ? lastCli : undefined;
  // a plan that waits for the person's word (D189): what they write meanwhile changes it
  const planned = c?.turns.at(-1);
  const waits = planned?.plan && !planned.plan.approved && !['working', 'failed', 'stopped'].includes(planned.outcome);
  const plan = !live && waits ? planned : null;
  const asksPlan = useDraft(draft).plan ?? !!plan;
  const planFirst = asksPlan && !chat;
  const cliPicked = useRef(false);
  useEffect(() => {
    if (!cliPicked.current && lastCli && clis.some((x) => x.name === lastCli)) setCli(lastCli);
  }, [lastCli, clis]);
  // a new conversation starts with the AI Forge's settings name (D134), when it is signed in
  const defaultCli = forge.data ? forge.effective.cli : undefined;
  useEffect(() => {
    if (cliPicked.current || cid || arrivalCli || !defaultCli) return;
    if (clis.some((x) => x.name === defaultCli)) setCli(defaultCli);
  }, [defaultCli, cid, arrivalCli, clis]);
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
    const known = qc.getQueryData<Conversation>(key)?.turns ?? [];
    const first = live?.from ? known.findIndex((x) => x.id === live.from) : -1;
    const until = new Set(known.filter((x, i) => x.outcome !== 'working' && (first < 0 || i < first)).map((x) => x.id));
    setLive((l) => (l ? { ...l, until } : l));
    void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
    // what it noted, or proposes to
    void qc.invalidateQueries({ queryKey: ['atelier-context'] });
    if (chat) for (const key of ['chat-artifacts', 'chat-memory']) void qc.invalidateQueries({ queryKey: [key] });
    void qc.refetchQueries({ queryKey: key }).finally(() => {
      // the turns this job made: this page watched them, so their pictures are revealed
      const turns = qc.getQueryData<Conversation>(key)?.turns ?? [];
      for (const x of turns) if (!until.has(x.id)) watchTurn(x.id);
      // a message that waited for a step which failed or was stopped never ran: back in the box (D140)
      const lost = queued.current.filter((q) => !turns.some((x) => !until.has(x.id) && x.prompt === q.text));
      queued.current = [];
      for (const q of [...lost].reverse()) putBack(draft, q.text, q.items);
      if (lost.length) toast(t('ai_steer_back'));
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

  // messages sent while it works (steering, D116): shown under the request, answered in the run
  const [steered, setSteered] = useState<Steered[]>([]);
  /** Messages waiting for the AI's current step to end (Codex): put back in the box if they never run (D140). */
  const queued = useRef<{ text: string; items: Attachment[] }[]>([]);
  // a request on its way, before its run exists (D133): nothing else is sent until it starts or fails, so a
  // message typed meanwhile waits in the box instead of being refused as a second request
  const [sending, setSending] = useState(false);
  const preparing = useRef(false);
  // its helpers and commands, for the Tasks panel beside (D195)
  const publish = useTasks()?.publish;
  const working = useMemo<LiveTasks | null>(() => {
    if (!live) return null;
    const said = sending ? [] : job.lines;
    const { tools, state, detail } = readActivity(said);
    const helpers = helpersIn(said);
    return {
      helpers: job.running ? helpers : settled(helpers),
      commands: tools,
      ...(job.running && state === 'running' && detail ? { doing: detail } : {}),
    };
  }, [live, sending, job.running, job.lines]);
  useEffect(() => publish?.(working), [publish, working]);
  useEffect(() => () => publish?.(null), [publish]);
  // a conversation at work, opened again after a reload or from another one: its job is followed, so its
  // words, Stop and steering are all there (D139)
  const followed = useRef<string | null>(null);
  const atWork = c?.job;
  useEffect(() => {
    if (!atWork || live || job.running || sending || followed.current === atWork.id) return;
    followed.current = atWork.id;
    const first = c?.turns.find((x) => x.id === atWork.turn);
    if (!first) return;
    const { prompt: asked, web, cli: by, model, attached } = first;
    setLive({ prompt: asked, web, cli: by, model, attached, from: first.id });
    setSteered(first.steered ?? []);
    job.follow(atWork.id);
    // when the conversation read again names a job this page does not follow
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atWork?.id]);

  // a new message, or a reply saved: to the end; while the AI works, the Message Scroller follows it (D122)
  useEffect(() => {
    if (!aimed.current) bottom.current?.scrollIntoView({ block: 'end' });
  }, [c?.turns.length, live]);
  // a message found by a search (D155): its conversation opens at it, and it is focused and tinted a moment
  const aim = /^#t-([0-9a-f]+)$/.exec(location.hash)?.[1];
  const aimed = useRef(!!aim);
  const [found, setFound] = useState<string | null>(null);
  const loaded = !!c;
  useEffect(() => {
    const at = aim && loaded ? document.getElementById(`t-${aim}`) : null;
    aimed.current = !!at;
    if (!at) return;
    // after the thread has gone to its end, as it does when it opens
    const go = setTimeout(() => {
      at.scrollIntoView({ block: 'start' });
      at.focus({ preventScroll: true });
      setFound(aim!);
    }, 50);
    const done = setTimeout(() => {
      aimed.current = false;
      setFound(null);
    }, 2500);
    return () => {
      clearTimeout(go);
      clearTimeout(done);
    };
    // the same result picked again goes there again
  }, [aim, loaded, location.key]);

  /**
   * The request, with the attachments waiting in the composer and any given here (an image's marks, D123).
   * `from.viewer`: sent from the image viewer, which keeps its marks and words and shows the error itself
   * when this fails, so the composer is left alone and the error is thrown back (review fix D128).
   * `from.alone`: a request of the pull request's card, for the AI picked and without what waits in the composer.
   */
  const send = async (
    text: string,
    extra: NewAttachment[] = [],
    from: {
      note?: string;
      viewer?: boolean;
      merge?: boolean;
      alone?: boolean;
      /** The AI that takes it, when it is not the one picked (D189). */
      cli?: CliName;
      /** A plan first, or the word that starts one. */
      plan?: 'ask' | 'approve';
    } = {},
  ) => {
    const by = from.cli ?? cli;
    const how = choices.all[by] ?? {};
    // GitHub is being read for the pull request's card, whose request goes next
    if (preparing.current && !from.alone) throw new PlatformError(0, 'ai_busy');
    const waiting = from.alone ? [] : (attachments?.items ?? []);
    const items = [...waiting, ...extra];
    const failed = (e: unknown) => {
      if (from.viewer) {
        updateDraft(draft, (d) => ({ items: [...waiting, ...d.items] }));
        throw e;
      }
      // above what was typed meanwhile, which stays too (D140)
      putBack(draft, text, waiting);
      // sent again, it still wants its plan
      if (from.plan === 'ask') updateDraft(draft, () => ({ plan: true }));
      toast.error(t(errorKey(e)));
    };
    // read by the AI before the request, kept out of the person's bubble (D124, D123; review fix D128)
    const note = attachmentsText(items) + (from.note ? `${from.note}\n\n` : '');
    const sentFiles = sentAttachments(items);
    const attached = sentFiles.map(({ upload, name, size }) => ({ upload, name, size }));
    // what goes leaves the composer as the message shows in the thread, at once (D174); a failure puts it back
    attachments?.remove(...waiting.map((x) => x.id));
    if (job.running && cid) {
      if (!from.viewer) setPrompt('');
      const added: Steered = { text, attached: sentFiles };
      setSteered((x) => [...x, added]);
      try {
        const r = await api<{ mode: 'live' | 'queued' }>(`/api/projects/${projectId}/conversations/${cid}/steer`, {
          // what is attached goes with it, as with a request (D140)
          body: {
            text,
            ...(note ? { note } : {}),
            ...(attached.length ? { files: attachedFiles(items), attachments: attached } : {}),
          },
        });
        if (r.mode === 'queued') {
          queued.current.push({ text, items: waiting });
          toast(t('ai_steer_queued'));
        }
      } catch (e) {
        setSteered((x) => x.filter((m) => m !== added));
        failed(e);
      }
      return;
    }
    setSteered([]);
    // the web and commands are the AI's to use when it needs them (D115), as far as Forge's settings
    // allow for the project (D134): the server applies them
    const useWeb = forge.effective.web;
    const next: Live = {
      prompt: text,
      web: useWeb,
      cli: by,
      ...(how.model ? { model: how.model } : {}),
      ...(sentFiles.length ? { attached: sentFiles } : {}),
    };
    setFailed(false);
    setReviewing(false);
    if (by !== cli) {
      cliPicked.current = true;
      setCli(by);
    }
    // said for this request: the next starts from what the conversation is at
    updateDraft(draft, () => ({ plan: undefined }));
    setSending(true);
    // in the thread at once, before the platform has answered (D174)
    setLive(next);
    const here = window.location.pathname;
    try {
      // the first request makes the conversation
      const id =
        cid ??
        (
          await api<Conversation>(`/api/projects/${projectId}/conversations`, {
            body: chat ? { private: chat.private, forgetful: chat.forgetful } : {},
          })
        ).id;
      const skill = skillIn(text);
      const asked = skill ? text.slice(skill.length + 1).trim() : text;
      const r = await api<{ job: string }>(`/api/projects/${projectId}/conversations/${id}/turns`, {
        body: {
          cli: by,
          prompt: asked,
          ...(from.plan === 'ask' ? { plan: true } : {}),
          ...(from.plan === 'approve' ? { approve: true } : {}),
          ...(note ? { note } : {}),
          // with the files of its pull request that clash (D183)
          ...(from.merge ? { merge: true } : {}),
          ...(from.alone ? { alone: true } : {}),
          model: how.model,
          effort: how.effort,
          speed: how.speed,
          ultracode: how.ultracode === true,
          // an approved plan is to be carried out, which reading alone cannot do
          permission: from.plan === 'approve' && permission.permission === 'read' ? 'edit' : permission.permission,
          skill,
          connectors: activeConnectors.names,
          choices: choices.all,
          files: attachedFiles(items),
          attachments: attached,
        },
      });
      if (cid) {
        job.follow(r.job);
        void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
      } else {
        void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
        // what was written while it left goes along to the conversation just made
        const rest = readDraft(draft);
        updateDraft(draftKey(projectId, id), () => rest);
        updateDraft(draft, () => ({ text: '', items: [] }));
        // unless the person went elsewhere meanwhile: it is in the list
        if (window.location.pathname === here) navigate(convPath(projectId, id), { state: { job: r.job, live: next } });
      }
    } catch (e) {
      setLive(null);
      failed(e);
    } finally {
      setSending(false);
    }
  };
  // a change asked from the image viewer: its marked copy and mask go up as attachments, then the request
  const requestImageChange = async (text: string, files: File[], note: string) => {
    await guarded(text);
    const added = await uploadAttachments(projectId, files);
    await send(text, added, { note, viewer: true });
  };
  // the notes written on the proposal's lines, as one request (D150)
  const sendNotes = async (text: string, note: string) => {
    await guarded([text, ...notes.notes.map((n) => n.text)].join('\n'));
    try {
      await send(text, [], { note, viewer: true });
      setReviewing(false);
    } catch (e) {
      setReviewing(true);
      toast.error(t(errorKey(e)));
      throw e;
    }
  };
  // what another AI found, handed to the one that made the changes (D189)
  const audits = useAudit({
    projectId,
    cid,
    elsewhere: c?.auditing === true,
    choiceOf: (name) => ({ model: choices.all[name]?.model, effort: choices.all[name]?.effort }),
    onFix: async (text, note) => {
      try {
        await send(text, [], { note, viewer: true, alone: true, cli: author });
        setReviewing(false);
      } catch (e) {
        setReviewing(true);
        toast.error(t(errorKey(e)));
        throw e;
      }
    },
  });
  // what its pull request needs, handed to the AI (D183): files that say where they come from, or its clashes
  const askForPull = async (text: string, more: (() => Promise<HandOff>) | 'merge') => {
    if (job.running || sending) throw new PlatformError(0, 'ai_busy');
    if (more === 'merge') return send(text, [], { merge: true, viewer: true, alone: true });
    // nothing else leaves while GitHub is read; Stop ends it there
    setSending(true);
    preparing.current = true;
    try {
      const { files, note } = await more();
      const list = files.map((f) => new File([f.text], f.name, { type: 'text/plain' }));
      const added = await uploadAttachments(projectId, list);
      if (!preparing.current) throw new PlatformError(0, 'ai_stopped');
      await send(text, added, { note, viewer: true, alone: true });
    } finally {
      preparing.current = false;
      setSending(false);
    }
  };
  const stop = () => {
    preparing.current = false;
    // by its conversation: a request that waits for its turn has no run yet
    if (cid) void api(`/api/projects/${projectId}/conversations/${cid}/stop`, { body: {} });
  };
  const [discardDialog, askDiscard] = useConfirm();
  const discard = async () => {
    // beside Apply, and with no way back (D202); an answer that changed nothing has nothing to lose
    const n = c?.review?.changes.length ?? 0;
    const ask = { title: t('ai_discard_title', { n }), lead: t('ai_discard_lead'), yes: t('ai_discard') };
    if (n && !(await askDiscard(ask))) return;
    void api(`/api/projects/${projectId}/conversations/${cid}/discard`, { body: {} })
      .then(() => {
        setReviewing(false);
        refresh();
      })
      .catch((e) => toast.error(t(errorKey(e))));
  };

  const version = useTryVersion(projectId, cid, onBrowser);
  const review = c?.review ?? null;
  // it carries on a pull request (D185): what the AI changes goes there
  const carried = c?.pull?.carries ? c.pull : null;
  // a core change waits for a deliberate tick (D116): it is allowed, but an upgrade replaces it
  const picked =
    chosen ?? new Set(review?.changes.filter((x) => x.allowed && x.reason !== 'file_core').map((x) => x.path));
  const apply = (force = false) =>
    void api<{ applied: string[]; merged: string[]; unread?: boolean }>(
      `/api/projects/${projectId}/conversations/${cid}/apply`,
      {
        body: { files: [...picked], force },
      },
    )
      .then((r) => {
        setConflicts(null);
        toast.success(t('ai_applied', { n: r.applied.length }), {
          description: r.merged.length ? t('ai_applied_merged', { n: r.merged.length }) : undefined,
        });
        if (r.unread) toast.error(t('ai_applied_unread'));
        onApplied?.();
        for (const key of ['files', 'file', 'project', 'modules'])
          void qc.invalidateQueries({ queryKey: [key, projectId] });
        setReviewing(false);
        setChosen(null);
        refresh();
      })
      .catch((e) => {
        if (e instanceof PlatformError && e.code === 'ai_apply_conflict') setConflicts(e.details.files ?? []);
        else if (e instanceof PlatformError && e.code === 'ai_apply_write')
          toast.error(t('error_ai_apply_write'), { description: (e.details.files ?? []).join(', ') });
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
  const committed = () => {
    void qc.invalidateQueries({ queryKey: ['project', projectId] });
    refresh();
  };
  const secretDialog = (
    <AlertDialog
      open={!!secret}
      onOpenChange={(o) => {
        if (o) return;
        // after Send this changes nothing: the answer was given
        secret?.back?.();
        setSecret(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('secret_title')}</AlertDialogTitle>
          <AlertDialogDescription>{t('secret_lead', { kind: secret ? t(secret.kind) : '' })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('secret_back')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              secret?.go();
              setSecret(null);
            }}
          >
            {t('secret_send')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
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
        {secretDialog}
        {discardDialog}
        {version.dialog}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-b px-6 py-3">
          <Button variant="ghost" size="sm" className="-ms-2" onClick={() => setReviewing(false)}>
            <ArrowLeft className="rtl:-scale-x-100" />
            {t('ai_back_to_conv')}
          </Button>
          {/* a row of its own when the panel beside leaves too little (D187) */}
          <div className="min-w-0 flex-[1_1_18rem]">
            <h2 className="font-medium">{t('ai_review')}</h2>
            <p className="text-sm text-muted-foreground">
              {carried ? t('gh_review_lead', { n: carried.number }) : t('ai_review_lead')}
            </p>
          </div>
          <VersionButton version={version} onOpen={onBrowser} />
          <AuditButton
            orders={audits}
            clis={clis.map((x) => x.name)}
            author={author}
            disabled={job.running || sending}
          />
          <Button variant="outline" onClick={discard}>
            {t('ai_discard')}
          </Button>
          {cid ? (
            <PullButton
              projectId={projectId}
              cid={cid}
              files={[...picked]}
              pull={c?.pull}
              disabled={!picked.size}
              variant={carried ? 'default' : 'outline'}
              onDone={refresh}
            />
          ) : null}
          {carried ? null : (
            <Button onClick={() => apply()} disabled={!picked.size}>
              {t('ai_apply', { n: picked.size })}
            </Button>
          )}
        </div>
        {/* the project's checks in this copy, before Apply (D135), once a check command is set */}
        {forge.effective.checkCommand && cid ? (
          <ChecksBar projectId={projectId} cid={cid} command={forge.effective.checkCommand} />
        ) : null}
        <AuditCard
          audit={c?.audit}
          orders={audits}
          onShow={(f) => {
            if (review.changes.some((x) => x.path === f.file)) setShown(f.file);
            else return void toast(t('audit_elsewhere', { where: whereOf(f) }), { description: f.why });
            // once its file is drawn
            setTimeout(() => {
              const at = document.getElementById(`finding-${f.id}`);
              at?.scrollIntoView({ block: 'center' });
            }, 50);
          }}
        />
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <ul className="grid shrink-0 content-start gap-1 border-b p-3 md:w-[min(20rem,38%)] md:overflow-y-auto md:border-e md:border-b-0">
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
                  {notes.notes.some((n) => n.file === x.path) ? (
                    <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground tabular-nums">
                      <NotePencil aria-hidden className="size-3.5" />
                      {notes.notes.filter((n) => n.file === x.path).length}
                      <span className="sr-only">{t('ai_notes_here')}</span>
                    </span>
                  ) : null}
                  {x.kind === 'deleted' ? null : (
                    <FileName name={x.path}>
                      <FileCode aria-label={t('file_open_named', { name: x.path })} className="size-4" />
                    </FileName>
                  )}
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
          <div className="min-w-0 flex-1 overflow-auto p-4">
            {diff && file ? (
              <NotedDiff
                key={file}
                file={file}
                diff={diff}
                store={notes}
                findings={c?.audit && !c.audit.old ? c.audit.findings.filter((f) => f.file === file) : []}
                drawFinding={(f, place) => <FindingCard finding={f} by={c!.audit!.cli} orders={audits} place={place} />}
              />
            ) : null}
          </div>
        </div>
        <NotesBar store={notes} onSend={sendNotes} />
      </main>
    );
  }

  if (cid && conversation.isPending && !live) return <ThreadSkeleton />;
  if (cid && conversation.error)
    return <p className="flex-1 p-6 text-destructive">{t(errorKey(conversation.error))}</p>;

  // a job taken up again shows its own turns live, the ones it already ended included
  const own = live?.from && !live.until ? (c?.turns ?? []).findIndex((x) => x.id === live.from) : -1;
  const saved = (c?.turns ?? []).filter(
    (x, i) => !live || (x.outcome !== 'working' && (!live.until || live.until.has(x.id)) && (own < 0 || i < own)),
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
  // until its run starts, a request has said nothing: what is there is the last run's
  const lines = sending ? [] : failed ? job.lines.slice(0, -1) : job.lines;
  const empty = !saved.length && !live;
  const needs = chat && !live ? c?.turns.at(-1)?.needs : undefined;
  const last = c?.turns.at(-1);
  // a stopped or failed turn asks nothing any more, and one waiting on a limit has its own card
  const next =
    last && !needs && ['pending', 'applied', 'discarded', 'answered'].includes(last.outcome) && !c?.limited
      ? last.next
      : undefined;

  return (
    // files can be dropped anywhere on the conversation (D116)
    <main className="relative flex min-h-0 min-w-0 flex-1 flex-col" {...drop.bind}>
      <DropOverlay show={drop.dragging} />
      {c?.archived && cid && !live ? <ArchivedNote projectId={projectId} cid={cid} /> : null}
      {/* the thread: beUI's Message Scroller (D122) follows the reply while the reader stays at the end,
          and offers a way back once they scroll up; reachable with the keyboard (axe: scrollable-region-focusable) */}
      <MessageScroller
        className="flex-1"
        viewportClassName="overflow-x-hidden"
        viewportProps={{ tabIndex: 0 }}
        contentClassName={`${COLUMN} flex min-w-0 flex-col gap-8 py-10 [&>*]:min-w-0`}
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
        {chat && empty ? (
          <ChatStart
            isPrivate={chat.private}
            onPick={(text) => {
              setPrompt(text);
              requestAnimationFrame(() => {
                box.current?.focus();
                box.current?.setSelectionRange(text.length, text.length);
              });
            }}
          />
        ) : !cid && !live ? (
          // a project's start page: its activity (D196), then what a first request can start from
          <div className="grid gap-8 pt-6">
            <div className="grid gap-1.5 px-2">
              <h2 className="text-xl font-medium tracking-tight">{t('act_title')}</h2>
              <p className="max-w-lg text-pretty text-muted-foreground">
                {t(scratch ? 'ai_lead_conv_scratch' : 'ai_lead_conv')}
              </p>
            </div>
            <Activity projectId={projectId} />
            <FromGitHub projectId={projectId} />
          </div>
        ) : empty ? (
          // before the first request: the orb, and how it works
          <div className="flex flex-col items-center gap-4 pt-8 text-center">
            <MatrixOrb size={96} dots={11} zoom={1.4} state="thinking" showLabel={false} />
            <div className="grid gap-1.5">
              <h2 className="text-xl font-medium tracking-tight">{t('ai_help')}</h2>
              <p className="max-w-lg text-pretty text-muted-foreground">
                {carried
                  ? t('gh_lead_conv', { n: carried.number })
                  : t(scratch ? 'ai_lead_conv_scratch' : 'ai_lead_conv')}
              </p>
            </div>
          </div>
        ) : null}
        {c?.from ? <FromMark from={c.from} /> : null}
        {c?.imported ? (
          // where an imported conversation came from (D127): beUI's Message Marker
          <MessageMarker>
            <ProviderIcon cli={c.imported.cli} className="size-3.5" />
            {t('ai_import_from', {
              cli: CLI_LABEL[c.imported.cli],
              date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(c.imported.at)),
            })}
          </MessageMarker>
        ) : null}
        {c?.again ? <AgainNote projectId={projectId} from={c.again} /> : null}
        {c?.chat ? <FromChat chat={c.chat} /> : null}
        {saved.map((x) => (
          <SavedTurn
            key={x.id}
            turn={x}
            projectId={projectId}
            run={c?.review?.run ?? c?.run ?? null}
            onImageRequest={requestImageChange}
            busy={job.running}
            found={found === x.id}
            cid={cid}
          />
        ))}
        {live ? (
          <LiveTurn
            prompt={live.prompt}
            attached={live.attached}
            steered={steered}
            cli={live.cli}
            model={live.model}
            lines={lines}
            live={sending ? '' : job.live}
            running={job.running || sending}
            failed={failed}
            ended={!!live.until}
            answered={!asks.length}
            projectId={projectId}
          />
        ) : null}
        {/* the AI waits on the person: its question or its permission request (D116) */}
        <Asks projectId={projectId} asks={asks} onDone={(id) => onAsked?.(id)} />
        {c?.limited && cid && !live ? (
          <LimitCard
            busy={sending}
            projectId={projectId}
            cid={cid}
            limited={c.limited}
            clis={clis}
            onChanged={refresh}
            onStarted={(id, by) => {
              const asked = c.turns.find((x) => x.id === c.limited!.turn);
              setFailed(false);
              setSteered([]);
              setLive({ prompt: asked?.prompt ?? '', web: asked?.web ?? false, cli: by, attached: asked?.attached });
              job.follow(id);
              void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
            }}
          />
        ) : null}
        {c?.unread && !live ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
            <p className="min-w-0 flex-1 text-sm text-pretty">{t('error_ai_changes_unread')}</p>
            <Button size="sm" variant="outline" onClick={refresh}>
              {t('retry')}
            </Button>
          </div>
        ) : null}
        {review && !live && review.changes.length ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
            <p className="min-w-0 flex-1 text-sm">
              {review.changes.length
                ? t(carried ? 'ai_changes_ready_pull' : 'ai_changes_ready', { n: review.changes.length })
                : t('ai_no_changes')}
              <span className="block text-xs text-muted-foreground">{t('ai_followup_hint')}</span>
            </p>
            {review.changes.length ? (
              <>
                <VersionButton size="sm" version={version} onOpen={onBrowser} />
                <Button size="sm" onClick={() => setReviewing(true)}>
                  {t('ai_review_open')}
                </Button>
              </>
            ) : (
              <Button size="sm" variant="outline" onClick={discard}>
                {t('ai_discard')}
              </Button>
            )}
          </div>
        ) : null}
        {/* its pull request (D179), with the way to it; while a switch has the AI at work too, to turn it off (D191) */}
        {c?.pull && cid && (!live || c.pull.watch?.fix || c.pull.watch?.land) ? (
          <PullCard projectId={projectId} cid={cid} pull={c.pull} onAsk={askForPull} onChanged={refresh} />
        ) : null}
        {/* the last Apply can be undone while nothing changed its files since (D129) */}
        {c?.undo && cid && !review && !live ? (
          <AppliedCard
            projectId={projectId}
            cid={cid}
            undo={c.undo}
            pull={c.pull}
            onUndo={undo}
            onCommitted={committed}
          />
        ) : null}
        {/* what comes next, as the AI that answered last sees it (D180) */}
        {cid && !live && !chat ? <ConversationProposals projectId={projectId} cid={cid} /> : null}
        {needs ? <NeedsProject why={needs} onGo={() => chat!.onCode(needs)} /> : null}
        {plan && cid ? (
          <PlanBar
            by={plan.cli}
            clis={clis.map((x) => x.name)}
            busy={sending || job.running}
            onApprove={(name) => void send(t('plan_go'), [], { cli: name, alone: true, plan: 'approve' })}
          />
        ) : null}
        {next && !live && !sending ? (
          <NextStep
            next={next}
            cli={last!.cli}
            quiet={!!review?.changes.length}
            onAnswer={(answer) =>
              void send(answer, [], { note: `(You asked: "${next.ask}" This is the person's answer.)\n\n` })
            }
          />
        ) : null}
        <div ref={bottom} />
        {version.dialog}
      </MessageScroller>

      {/* what is attached, as it will be sent (D201) */}
      <FileViewer
        projectId={projectId}
        file={opened && !isPasted(opened) ? opened : null}
        onClose={() => setOpened(null)}
      />
      {opened && isPasted(opened) ? (
        <PasteDialog
          projectId={projectId}
          upload={opened.upload}
          name={opened.name}
          room={MAX_MESSAGE - prompt.length - 1}
          onClose={() => setOpened(null)}
          onRemove={() => {
            attachments?.remove(opened.id);
            setOpened(null);
          }}
          onText={(pasted) => {
            updateDraft(draft, (d) => ({ text: d.text.trim() ? `${d.text}\n${pasted}` : pasted }));
            attachments?.remove(opened.id);
            setOpened(null);
            requestAnimationFrame(() => box.current?.focus());
          }}
        />
      ) : null}
      <QuoteButton onQuote={quote} />
      {secretDialog}
      {/* the composer stays at the bottom, as in a chat; follow-ups carry on the same working copy */}
      <div className={`${COLUMN} relative pb-6`}>
        <TasksRunning helpers={working?.helpers ?? []} />
        {/* typing @ offers the two AIs, above the box (D116) */}
        <SkillMenu menu={mentionMenu} prefix="@" label={t('ai_mentions')} />
        {/* beUI's Prompt Input (D133): Enter sends, Shift+Enter breaks the line, / lists the skills; its
            send sound plays (Chat App's sounds are on in Forge, D131) */}
        <div className="relative">
          <PromptInput
            textareaRef={box}
            // what is attached sits inside the box, above the text, as in Claude (D116)
            header={attachments?.items.length ? <AttachmentCards onOpen={setOpened} /> : undefined}
            value={voice.shown?.value ?? prompt}
            onValueChange={setPrompt}
            decorate={voice.shown?.decorate ?? decorate}
            // while the person speaks, the words are the microphone's
            readOnly={voice.on}
            onSubmit={(text) => {
              if (sending && !job.running) return;
              const go = (said: string) =>
                guard(said, () => {
                  // send() puts the text back if the request fails
                  setPrompt('');
                  void send(said, [], planFirst ? { plan: 'ask' } : {});
                });
              // Send while the person speaks: the last words first
              if (voice.on) voice.finish(go);
              else go(text);
            }}
            // while the AI works, a message steers it (D116); Stop when the box is empty
            loading={job.running || sending}
            steer
            onStop={stop}
            commands={skillCommands}
            minRows={1}
            className="shadow-sm"
            placeholder={
              voice.on
                ? t('dict_listening')
                : plan
                  ? t('plan_placeholder')
                  : empty
                    ? t(chat ? 'chat_placeholder' : scratch ? 'ai_placeholder_scratch' : 'ai_placeholder')
                    : t('ai_placeholder_followup')
            }
            aria-label={t('ai_prompt')}
            autoFocus
            maxLength={MAX_MESSAGE}
            onKeyDown={(e) => {
              // Enter ends the dictation, to be read first; the next one sends
              if (voice.on) {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  voice.finish();
                }
                return;
              }
              mentionMenu.onKeyDown(e);
              // Up in an empty box: the last message again (D158)
              if (e.defaultPrevented || e.key !== 'ArrowUp' || prompt || e.shiftKey || e.ctrlKey || e.altKey) return;
              const before = lastSaid();
              if (!before) return;
              e.preventDefault();
              setPrompt(before);
              const input = e.currentTarget;
              requestAnimationFrame(() => input.setSelectionRange(before.length, before.length));
            }}
            // an image pasted into the box is attached, as in Claude
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files);
              if (files.length) {
                e.preventDefault();
                return addFiles(files);
              }
              // a large text is attached, to stay out of the way (D152)
              const pasted = e.clipboardData.getData('text/plain').replace(/\r\n/g, '\n');
              if (isLargePaste(pasted)) {
                e.preventDefault();
                guard(pasted, () => attachPaste(pasted));
              }
            }}
            labels={{
              label: t('ai_prompt'),
              send: t('ai_start'),
              stop: t('ai_stop'),
              commands: t('ai_skills'),
              addToPrompt: t('ai_add_menu'),
            }}
            leadingAction={
              <>
                {/* the + : files, a folder, slash commands, connectors and permissions, as in Claude (D116) */}
                <ComposerMenu
                  onFiles={addFiles}
                  onSlash={() => {
                    setPrompt('/');
                    requestAnimationFrame(() => box.current?.focus());
                  }}
                  connectors={activeConnectors}
                  {...(chat
                    ? { memory: chat.setForgetful && { on: !chat.forgetful, set: (on) => chat.setForgetful!(!on) } }
                    : { permission, plan: { on: planFirst, set: (on) => updateDraft(draft, () => ({ plan: on })) } })}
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
                  permission={chat ? undefined : permission}
                  footer={(name) => <LimitRows cli={name} />}
                />
              </>
            }
            trailingAction={<VoiceButton voice={voice} place={setMic} />}
          />
          <VoiceGlow voice={voice} target={mic} />
        </div>
        <VoiceDialog voice={voice} />
        <SignInHint />
        <div className="@container mt-2 flex items-center justify-center gap-x-3">
          {c && c.turns.length ? (
            <p className="flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-foreground-subtle">
              {/* on one line always, so the box above does not move (D187) */}
              <ChatCircle aria-hidden className="size-3.5 shrink-0 @max-xl:hidden" />
              <span className="@max-xl:hidden">{t('ai_shared_context')}</span>
              {total ? (
                <>
                  <span aria-hidden className="@max-xl:hidden">
                    ·
                  </span>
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
            models={(models.data?.[cli] ?? []).filter((m) => !choice.model || [m.id, m.alias].includes(choice.model))}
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

/**
 * Signs a CLI in with its own browser login (D108), then reads the CLIs again. `again`: one already signed
 * in, signed in afresh (Forge's settings, D134).
 */
export function SignInButton({ cli, size = 'sm', again = false }: { cli: Cli; size?: 'sm' | 'xs'; again?: boolean }) {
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
      <Button
        size={size}
        variant={size === 'xs' ? 'link' : again ? 'outline' : 'default'}
        onClick={start}
        disabled={job.running}
      >
        {job.running ? t('ai_signing_in') : again ? t('forge_sign_in_again') : t('ai_sign_in', { cli: cli.label })}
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
export function Setup({ clis }: { clis: Cli[] }) {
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

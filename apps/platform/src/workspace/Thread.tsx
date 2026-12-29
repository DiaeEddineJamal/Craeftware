/*
 * Forge's thread on beUI's Chat App parts (DECISIONS.md D133), as beUI's Chat App demo composes them: each
 * turn a Message Group, the person's request a Message with a Message Bubble (the files sent with it, the
 * @mentions in their colours, the messages sent while the AI worked), the AI's turn a Message with its header
 * (the CLI's mark and name, the model, the time), Agent Activity for what it read, edited and looked up, the
 * Todo List, Tool Results for its commands, Streaming Response for its words (drawn by ReplyMarkdown, tables
 * included) with the web pages it opened as Citations, its pictures, what it remembered, and a footer with how
 * the turn ended and what it used. While it works: the thinking orbs (D114) and beUI's Thinking Shimmer.
 */
import {
  Brain,
  Browser,
  ChatCircle,
  Check,
  CheckCircle,
  CloudArrowDown,
  Copy,
  DownloadSimple,
  FloppyDisk,
  Globe,
  ListMagnifyingGlass,
  Play,
  Trash,
  WarningCircle,
  Wrench,
} from '@phosphor-icons/react';
import { Fragment, memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AgentActivity,
  type AgentActivityItem,
  type AgentActivityMessages,
} from '@craeftware/ui/agents/agent-activity';
import type { CitationItem } from '@craeftware/ui/agents/citations';
import { ThinkingShimmer } from '@craeftware/ui/agents/loading-states/thinking-shimmer';
import { AgentProgress } from '@craeftware/ui/agents/loading-states/agent-progress';
import {
  Message,
  MessageAvatar,
  MessageBubble,
  MessageBubbleContent,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from '@craeftware/ui/agents/message';
import { ReplyMarkdown, ReplySources, type ReplyMarkdownLabels } from '@craeftware/ui/agents/reply-markdown';
import { StreamingResponse, type StreamingResponseStatus } from '@craeftware/ui/agents/streaming-response';
import { TodoList, type TodoItemStatus } from '@craeftware/ui/agents/todo-list';
import { bareCommand, Commands } from './Commands';
import { FileName } from './FileName';
import { HelperCards } from './Helpers';
import { helpersIn, OF_HELPER, settled as allOver, useElapsed, useNow, type Helper } from './tasks';
import { Button, buttonClass } from '@craeftware/ui/button';
import { GridReveal } from '@craeftware/ui/rare/grid-reveal';
import { CRAEFTWARE_ACCENT } from '@craeftware/ui/theme/brand';
import { useCopy } from '@craeftware/ui/lib/hooks/use-copy';
import { useTheme } from '@craeftware/ui/theme/theme';
import { toast } from '@craeftware/ui/toast';
import { ThinkingOrb, type OrbState } from 'thinking-orbs';
import { api, errorKey } from '@/api';
import { cn } from '@craeftware/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';
import { AgainButton, QUIET } from './Again';
import { SentFiles, type SentFile } from './Attachments';
import { modelName, type CliName } from './Choices';
import { ImageViewer, type ViewedImage } from './ImageViewer';
import { useWhy, type Why } from './Limit';
import type { Next } from './NextStep';
import { AI_MENTION } from './Mentions';
import { TurnChanges, type Changed } from './TurnChanges';
import { ArtifactCards } from './Artifacts';
import { CHATS } from './chats';
import { ProviderIcon } from './ProviderIcons';

type ChangeKind = 'added' | 'changed' | 'deleted';
/** 'imported': done outside Forge, in a CLI session brought in (D127); no Apply or Discard. */
export type Outcome = 'working' | 'pending' | 'applied' | 'discarded' | 'failed' | 'stopped' | 'imported' | 'answered';
/** Lines of a reply that are not part of it: a note for the memory (D115), the choice it ends with (D180). */
const ASIDE = /^[ \t>*_`#-]*(MEMORY(?: FOR ALL)?|NEXT|NEEDS PROJECT|CONVERSATION TITLE)[*_`]*:/;

export type Turn = {
  /** Its answer is a plan (D189); `approved`: it was carried out, by whom. */
  plan?: { approved?: CliName };
  /** In a chat (D198): what it forgot, what it made, and what it would need a project for. */
  forgot?: string[];
  artifacts?: { id: string; n: number }[];
  needs?: string;
  /** Asked by the platform, for files that could not be made (D199). */
  fix?: string[];
  /** Asked by the platform too: what the project's checks found (D209). */
  retry?: number;
  checks?: { passed: boolean; why?: 'tries' | 'same' | 'missing' | 'timeout' };
  /** The choice it ended with (D180). */
  next?: Next;
  id: string;
  at: string;
  cli: CliName;
  attached?: SentFile[];
  /** Said in a chat, before it went on here. */
  chat?: true;
  prompt: string;
  web: boolean;
  said: string[];
  actions: string[];
  files: { path: string; kind: ChangeKind }[];
  outcome: Outcome;
  /** The pull request its changes were sent to (D185). */
  sent?: number;
  applied?: string[];
  /** Stopped or failed with its work kept for review (D129). */
  kept?: boolean;
  /** Its Apply was undone (D129). */
  undone?: boolean;
  /** What this turn alone changed (D158). */
  changed?: Changed;
  /** Its AI's usage limit stopped it (D154). */
  limit?: boolean;
  /** Why it failed (D205). */
  why?: Why;
  /** The web pages behind its answer, and what its CLI refused to do (D207). */
  sources?: Source[];
  denied?: { tool: string; what: string; why?: string }[];
  model?: string;
  effort?: string;
  skill?: string;
  usage?: { input: number; output: number; cost?: number; model?: string; window?: number; context?: number };
  memory?: string[];
  images?: string[];
  todos?: { text: string; status: string }[];
  /** `setup`: the project's setup command, run by Forge before the AI (D135). */
  tools?: { command: string; output: string; exit: number | null; setup?: boolean; whole?: string }[];
  steered?: Steered[];
  /** The helpers its AI started (D195). */
  helpers?: Helper[];
};

export const CLI_LABEL: Record<CliName, string> = { claude: 'Claude Code', codex: 'Codex CLI' };

// a tool line from the server's activity: Claude Code's "<Tool> <path|pattern|query|url>", Codex's
// "<kind> <path>" and "$ <command>"; everything else is the AI talking
const TOOL =
  /^(Read|Edit|MultiEdit|Write|Glob|Grep|LS|WebSearch|WebFetch|TodoWrite|Task|NotebookEdit|ToolSearch|Skill|ExitPlanMode|Bash|MCP|add|update|delete|edit)(?: (.*))?$/;

/** Sinopis's own tools, said in words (D187): the project's two, its browser, its question. */
type Own = 'pull' | 'run' | 'browser' | 'ask';
const OWN: Record<string, Own> = {
  project_pull: 'pull',
  project_run: 'run',
  project_try: 'run',
  ask_person: 'ask',
  ask_secret: 'ask',
};
/** The tool of an "MCP …" line: ours, or a connector's with its name made readable. */
export function toolOf(arg = ''): { own: Own } | { name: string } {
  const [, server = '', tool = ''] = /^mcp__(.+?)__(.+)$/.exec(arg) ?? /^(\S+)(?: (.*))?$/.exec(arg) ?? [];
  if (server === 'atelier-browser') return { own: OWN[tool] ?? 'browser' };
  const words = [server.replace(/^claude_ai_/, ''), tool].map((x) => x.replace(/[_-]+/g, ' ').trim());
  return { name: words.filter(Boolean).join(' · ') };
}

export type Activity = {
  /** What the AI said, in order: the streamed answer. */
  text: string;
  /** What it is doing now, from its last tool line. */
  state: 'thinking' | 'researching' | 'analyzing' | 'writing' | 'running' | 'using';
  /** One of Sinopis's own tools (D187). */
  own?: Own;
  /** The file, address, command or tool it is on. */
  detail?: string;
  /** Its last web search, and the pages it opened. */
  query?: string;
  pages: string[];
  /** Its to-do list as it last stood (D116). */
  todos?: { text: string; status: string }[];
  /** The commands it ran, with their output (D116); Forge's setup command first, when it ran (D135). */
  tools: { command: string; output: string; exit: number | null; setup?: boolean; whole?: string }[];
  /** Waiting for a free slot, other runs being at the platform's cap (D130). */
  queued: boolean;
  /** Forge setting up the new working copy, before the AI starts (D135). */
  setup: boolean;
  /** The project's checks are running (D209). */
  checking: boolean;
  /** Its service does not answer, and it tries again (D207), until its next word. */
  retry?: { n: number; of: number; busy: boolean };
  /** The pages its searches found, with their titles. */
  found: Source[];
};

/** A web page, and its title when it is known. */
export type Source = { url: string; title?: string };

/** Reads the activity lines into the thread's parts (D104). */
export function readActivity(lines: string[]): Activity {
  const said: string[] = [];
  const pages: string[] = [];
  let query: string | undefined;
  let state: Activity['state'] = 'thinking';
  let detail: string | undefined;
  let own: Own | undefined;
  const using = (arg?: string) => {
    const x = toolOf(arg);
    [state, own, detail] = ['using', 'own' in x ? x.own : undefined, 'name' in x ? x.name : undefined];
  };
  let todos: Activity['todos'];
  const tools: Activity['tools'] = [];
  let queued = false;
  let setup = false;
  let checking = false;
  let retry: Activity['retry'];
  const found: Source[] = [];
  for (const line of lines) {
    // what a helper does is not the conversation's (D195)
    if (OF_HELPER.test(line)) continue;
    if (/^(retry \{|pages \[|denied \[)/.test(line)) {
      try {
        const x = JSON.parse(line.slice(line.indexOf(' ') + 1));
        // `{}`: it answers again
        if (line.startsWith('retry')) retry = x.n ? x : undefined;
        else if (line.startsWith('pages'))
          for (const { gone, ...p } of x as (Source & { gone?: true })[])
            if (!gone) found.push(p);
            else if (pages.includes(p.url)) pages.splice(pages.indexOf(p.url), 1);
      } catch {
        /* not ours */
      }
      continue;
    }
    retry = undefined;
    // the setup command at work (D135), until its result comes as a command
    // the project's checks at work, once the AI is done (D209)
    if (line.startsWith('checks {')) {
      checking = true;
      [state, own, detail] = ['thinking', undefined, undefined];
      continue;
    }
    if (line.startsWith('setup {')) {
      setup = true;
      try {
        detail = JSON.parse(line.slice(6)).command;
      } catch {
        /* not ours */
      }
      continue;
    }
    // waiting for a slot until its run starts (D130)
    if (line === 'queued') {
      queued = true;
      checking = false;
      continue;
    }
    if (line.startsWith('run ')) queued = checking = false;
    // what it is at now, until its result comes (D187)
    if (line.startsWith('doing {')) {
      try {
        const x = JSON.parse(line.slice(6));
        if (x.tool) using(x.tool);
        else [state, own, detail] = ['running', undefined, bareCommand(String(x.command))];
      } catch {
        /* not ours */
      }
      continue;
    }
    if (line.startsWith('tool {')) {
      try {
        const x = JSON.parse(line.slice(5));
        tools.push(x);
        if (x.setup) setup = false;
        // it ended: the AI reads what it gave
        [state, own, detail] = ['thinking', undefined, undefined];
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
      [state, own, detail] = ['running', undefined, line.slice(2)];
      continue;
    }
    const tool = TOOL.exec(line);
    if (!tool) {
      // memory lines are saved, not shown (D115)
      const text = line
        .split(/\r?\n/)
        .filter((l) => !ASIDE.test(l))
        .join('\n')
        .trim();
      if (text) said.push(text);
      continue;
    }
    const [, name, arg] = tool as unknown as [string, string, string | undefined];
    own = undefined;
    detail = arg;
    if (name === 'MCP') using(arg);
    else if (name === 'ToolSearch') [state, detail] = ['thinking', undefined];
    else if (name === 'WebSearch') {
      state = 'researching';
      query = arg;
    } else if (name === 'WebFetch') {
      state = 'researching';
      if (arg && !pages.includes(arg)) pages.push(arg);
    } else if (/^(Read|Glob|Grep|LS)$/.test(name)) state = 'analyzing';
    else state = 'writing';
  }
  return {
    text: said.join('\n\n'),
    state,
    own,
    detail,
    query,
    pages,
    todos,
    tools,
    queued,
    setup,
    checking,
    retry,
    found,
  };
}

/**
 * One step of what the AI did, for beUI's Agent Activity (D133): a file it read, edited or wrote; a search
 * in the project's files, a folder listed, a file deleted, a sub-task or another tool; a web search with the
 * pages it opened after it (a page opened without one is a step of its own). Commands are not steps here:
 * they are Tool Results, with their output. Exported for tests.
 */
export type Step =
  | { id: string; kind: 'read' | 'edit' | 'write'; target: string }
  | { id: string; kind: 'grep' | 'list' | 'delete' | 'task' | 'tool' | 'page'; target?: string }
  | { id: string; kind: 'own'; target: Own }
  | { id: string; kind: 'web'; query: string; pages: string[] };

/** The activity lines as steps, in order; the same step twice in a row counts once. */
export function stepsOf(lines: string[]): Step[] {
  const steps: Step[] = [];
  let web: Extract<Step, { kind: 'web' }> | null = null;
  const add = (step: Step) => {
    const last = steps.at(-1);
    if (last && last.kind === step.kind && 'target' in last && 'target' in step && last.target === step.target) return;
    steps.push(step);
  };
  for (const line of lines) {
    const tool = TOOL.exec(line);
    if (!tool) continue;
    const name = tool[1]!;
    const arg = tool[2]?.trim();
    const id = `s${steps.length}`;
    if (name === 'WebSearch') {
      web = { id, kind: 'web', query: arg ?? '', pages: [] };
      steps.push(web);
    } else if (name === 'WebFetch') {
      if (!arg) continue;
      if (web) {
        if (!web.pages.includes(arg)) web.pages.push(arg);
      } else add({ id, kind: 'page', target: arg });
    } else if (name === 'Read') add({ id, kind: 'read', target: arg ?? '' });
    else if (name === 'Write' || name === 'add') add({ id, kind: 'write', target: arg ?? '' });
    else if (/^(Edit|MultiEdit|NotebookEdit|update|edit)$/.test(name)) add({ id, kind: 'edit', target: arg ?? '' });
    else if (name === 'delete') add({ id, kind: 'delete', target: arg });
    else if (name === 'Glob' || name === 'Grep') add({ id, kind: 'grep', target: arg });
    else if (name === 'LS') add({ id, kind: 'list', target: arg });
    else if (name === 'Task') add({ id, kind: 'task', target: arg });
    else if (name === 'MCP') {
      const x = toolOf(arg);
      add('own' in x ? { id, kind: 'own', target: x.own } : { id, kind: 'tool', target: x.name });
    }
    // looking a tool up is no step of the work
    else if (name !== 'TodoWrite' && name !== 'ToolSearch') add({ id, kind: 'tool', target: arg });
  }
  return steps;
}

/** An address shown short: its host and path. */
const shortUrl = (url: string) => {
  try {
    const u = new URL(url);
    return { host: u.hostname.replace(/^www\./, ''), path: u.pathname === '/' ? '' : u.pathname };
  } catch {
    return { host: url, path: '' };
  }
};

/** A page's address as compared: what only follows visits, or shows a place in it, makes no other page (D207). */
const pageKey = (url: string) => {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`;
  } catch {
    return url;
  }
};
/** The pages the AI opened, and those it found and links to, as beUI's Citations (D133), by their titles (D207). */
export const sourcesOf = (pages: string[], known: Source[] = []): CitationItem[] => {
  const titles = new Map(known.map((x) => [pageKey(x.url), x.title]));
  const all = new Map([...pages, ...known.map((x) => x.url)].map((url) => [pageKey(url), url]));
  return [...all].map(([key, url]) => {
    const { host, path } = shortUrl(url);
    const title = titles.get(key) || `${host}${path}`;
    return { id: url, title, domain: host, url: /^https?:/i.test(url) ? url : undefined };
  });
};

const OWN_ICON = { pull: CloudArrowDown, run: Play, browser: Browser, ask: ChatCircle };

function useStepItems(steps: Step[]): AgentActivityItem[] {
  const { t } = useI18n();
  const trace = (id: string, label: string, icon: ReactNode, detail?: string): AgentActivityItem => ({
    id,
    type: 'trace',
    kind: 'tool',
    label,
    detail,
    icon,
  });
  return steps.map((s) => {
    switch (s.kind) {
      case 'read':
      case 'edit':
      case 'write':
        return {
          ...{ id: s.id, type: 'tool', action: s.kind },
          target: (
            <FileName name={s.target}>
              <span dir="ltr">{s.target}</span>
            </FileName>
          ),
        };
      case 'web':
        return {
          id: s.id,
          type: 'search',
          query: s.query || t('ai_web_searching_any'),
          results: s.pages.map((url) => {
            const { host, path } = shortUrl(url);
            return { id: url, title: `${host}${path}`, domain: host, url: /^https?:/i.test(url) ? url : undefined };
          }),
        };
      case 'page':
        return trace(s.id, t('ai_act_opened'), <Globe className="size-4" />, s.target);
      case 'grep':
        return trace(s.id, t('ai_act_searched'), <ListMagnifyingGlass className="size-4" />, s.target);
      case 'list':
        return trace(s.id, t('ai_act_listed'), <ListMagnifyingGlass className="size-4" />, s.target);
      case 'delete':
        return trace(s.id, t('ai_act_deleted'), <Trash className="size-4" />, s.target);
      case 'own': {
        const Icon = OWN_ICON[s.target];
        return trace(s.id, t(`ai_own_${s.target}`), <Icon className="size-4" />);
      }
      case 'task':
        return trace(s.id, t('ai_act_task'), <Wrench className="size-4" />, s.target);
      default:
        return trace(s.id, t('ai_act_tool'), <Wrench className="size-4" />, s.target);
    }
  });
}

/** What the steps add up to, for the folded activity: "Read 3 files · Edited 1 file · 1 web search". */
function useStepSummary(steps: Step[]) {
  const { t } = useI18n();
  const files = (kinds: Step['kind'][]) =>
    new Set(steps.flatMap((s) => (kinds.includes(s.kind) && 'target' in s ? [s.target] : []))).size;
  const read = files(['read']);
  const edited = files(['edit', 'write', 'delete']);
  const searched = steps.filter((s) => s.kind === 'grep' || s.kind === 'list').length;
  const web = steps.filter((s) => s.kind === 'web').length;
  const pages = steps.reduce((n, s) => n + (s.kind === 'web' ? s.pages.length : s.kind === 'page' ? 1 : 0), 0);
  const other = steps.filter((s) => s.kind === 'task' || s.kind === 'tool').length;
  const own = [...new Set(steps.flatMap((s) => (s.kind === 'own' ? [s.target] : [])))];
  return [
    ...own.map((o) => t(`ai_own_${o}`)),
    read ? t('ai_act_sum_read', { n: read }) : null,
    edited ? t('ai_act_sum_edit', { n: edited }) : null,
    searched ? t('ai_act_sum_search', { n: searched }) : null,
    web ? t('ai_act_sum_web', { n: web }) : null,
    pages ? t('ai_act_sum_pages', { n: pages }) : null,
    other ? t('ai_act_sum_other', { n: other }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function useActivityLabels(): Partial<AgentActivityMessages> {
  const { t } = useI18n();
  return {
    read: t('ai_act_read'),
    edit: t('ai_act_edit'),
    write: t('ai_act_write'),
    run: t('ai_act_run'),
    moreResults: t('ai_act_more'),
  };
}

export function useReplyLabels(): ReplyMarkdownLabels {
  const { t } = useI18n();
  return {
    code: t('code_word'),
    writing: t('code_writing'),
    ready: t('code_ready'),
    copy: t('copy_code'),
    copied: t('copied'),
  };
}

/** A thinking orb at inline size, in the terracotta accent, on this theme (D114). */
function Orb({ state }: { state: OrbState }) {
  const { dark } = useTheme();
  return <ThinkingOrb state={state} size={20} color={CRAEFTWARE_ACCENT} theme={dark ? 'dark' : 'light'} aria-hidden />;
}

/** Tokens (and cost when the CLI says it), short: "1.2k tokens · $0.03". */
export function usageText(
  u: { input: number; output: number; cost?: number },
  { t, locale }: Pick<ReturnType<typeof useI18n>, 't' | 'locale'>,
) {
  const n = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const cost =
    typeof u.cost === 'number'
      ? new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(u.cost)
      : '';
  return [t('ai_tokens', { n: n.format(u.input + u.output) }), cost].filter(Boolean).join(' · ');
}

/** A sent message with @Claude and @Codex in their colours (D116). */
export const withMentions = (text: string) =>
  text.split(AI_MENTION).map((part, i) =>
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
      className="w-full"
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

/** Images an AI may add (D114). */
const IMAGE_FILE = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
/**
 * Whether a request is for a picture to be made, in English, French or Arabic: "draw a logo", not "make the logo
 * bigger" nor "a page with an image" (D205). Missing one shows the usual line instead, which is the lesser mistake.
 */
const PICTURE_ASK = new RegExp(
  [
    // to make
    '(?<!\\p{L})(?:create|generate|draw|design|paint|make|produce|render|cr[ée]e[rz]?|g[ée]n[èe]re[rz]?|dessine[rz]?|fais|faites|faire|produis)',
    // for whom, then one not known yet: a, some, three
    '(?:[ -](?:me|moi|us|nous))?\\s+(?:an?|some|new|une?|des|two|three|four|deux|trois|quatre|\\d+)\\s+',
    // two words at most before it, none that leads to another thing
    '(?:(?!(?:the|le|la|les|du|with|avec|than|que|for|pour|of|de|in|dans|on|sur|and|et)\\s)[\\p{L}\\d-]+\\s+){0,2}',
    '(?:images?|pictures?|photos?|illustrations?|icons?|icônes?|logos?|drawings?|dessins?|visuels?|banners?|bannières?|posters?|affiches?)(?!\\p{L})',
    '|(?:ارسم|صمم|صمّم|أنشئ|انشئ|ولّد|ولد|اصنع)\\s+(?:لي\\s+)?(?:صور|رسم|شعار|أيقون)',
  ].join(''),
  'iu',
);
/** Only Codex makes pictures, asked itself or by the other AI. */
export const asksPicture = (prompt: string, cli: CliName) =>
  (cli === 'codex' || /@codex\b/i.test(prompt)) && PICTURE_ASK.test(prompt);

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

type ImageRequest = (text: string, files: File[], note: string) => Promise<void>;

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
  onRequest?: ImageRequest;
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
              {img.id && projectId !== CHATS ? (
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

/** A message sent while the AI worked (D116), with the files attached to it when there were any (D140). */
export type Steered = string | { text: string; attached: SentFile[] };

/** Copies one of the person's own messages; quiet until the message is looked at. */
function CopyMine({ text }: { text: string }) {
  const { t } = useI18n();
  const { copied, copy } = useCopy({ text });
  const words = t(copied ? 'copied' : 'ai_copy_mine');
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      aria-label={words}
      title={words}
      onClick={() => void copy()}
      className={QUIET}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  );
}

/** The person's side of a turn: the files sent, the request, and what they sent while the AI worked (D116). */
function Request({
  prompt,
  attached,
  steered,
  projectId,
  again,
  mine = true,
}: {
  prompt: string;
  attached?: SentFile[];
  steered: Steered[];
  projectId: string;
  /** Beside the message: start again from before it (D190). */
  again?: ReactNode;
  /** The person's own words, not the platform's request to correct a file (D199). */
  mine?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Message from="user" labels={{ user: t('ai_msg_user') }}>
      <MessageContent className="gap-2">
        {attached?.length ? <SentFiles files={attached} projectId={projectId} /> : null}
        <MessageBubble>
          <MessageBubbleContent dir="auto" className="text-[15px] whitespace-pre-wrap">
            {withMentions(prompt)}
          </MessageBubbleContent>
        </MessageBubble>
        {mine || again ? (
          <div className="flex items-center gap-0.5">
            {mine ? <CopyMine text={prompt} /> : null}
            {again}
          </div>
        ) : null}
        {steered.map((x, i) => {
          // a message sent while the AI worked: under the request, marked as such
          const { text, attached: files } = typeof x === 'string' ? { text: x, attached: [] } : x;
          return (
            <Fragment key={i}>
              {files.length ? <SentFiles files={files} projectId={projectId} /> : null}
              <MessageBubble variant="outline" className="gap-1">
                <MessageHeader>{t('ai_steered')}</MessageHeader>
                <MessageBubbleContent dir="auto" className="text-[15px] whitespace-pre-wrap">
                  {withMentions(text)}
                </MessageBubbleContent>
              </MessageBubble>
              <CopyMine text={text} />
            </Fragment>
          );
        })}
      </MessageContent>
    </Message>
  );
}

/** How the project's checks went once it was done (D209); what fails and went back to it has its own turn. */
function Checked({ checks }: { checks: NonNullable<Turn['checks']> }) {
  const { t } = useI18n();
  const Icon = checks.passed ? CheckCircle : WarningCircle;
  return (
    <p className="flex items-start gap-1.5 text-sm text-pretty">
      <Icon
        aria-hidden
        weight="fill"
        className={cn('mt-0.5 size-4 shrink-0', checks.passed ? 'text-success' : 'text-warning')}
      />
      {t(checks.passed ? 'until_passed' : checks.why ? `until_${checks.why}` : 'until_failed')}
    </p>
  );
}

/** The AI's side of a turn: its mark beside it, its header, then what it did and said (D133). */
function Answer({
  cli,
  model,
  at,
  children,
  animateIn,
}: {
  cli: CliName;
  model?: string;
  at?: string;
  children: ReactNode;
  animateIn?: boolean;
}) {
  const { t, locale } = useI18n();
  return (
    <Message
      from="assistant"
      animateIn={animateIn}
      labels={{ assistant: t('ai_msg_assistant', { cli: CLI_LABEL[cli] }) }}
    >
      {/* its own mark, bare and a little larger than the text */}
      <MessageAvatar className="overflow-visible rounded-none bg-transparent text-foreground [&_svg]:size-5">
        <ProviderIcon cli={cli} />
      </MessageAvatar>
      {/* not "message-content": the scroller's rail previews the reply's words alone (D122), marked below */}
      <MessageContent data-slot="message-column" className="gap-3 [&>*]:max-w-full">
        <MessageHeader className="min-h-7 flex-wrap">
          <span className="font-medium text-foreground">{CLI_LABEL[cli]}</span>
          {model ? <span className="font-mono">{modelName(model)}</span> : null}
          {at ? (
            <>
              <span aria-hidden>·</span>
              <time dateTime={at}>
                {new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(at))}
              </time>
            </>
          ) : null}
        </MessageHeader>
        {children}
      </MessageContent>
    </Message>
  );
}

const NO_PAGES: Source[] = [];
/** The reply's words: beUI's Streaming Response, drawn by ReplyMarkdown, the pages opened as its sources. */
function Reply({
  text,
  status,
  pages,
  known = NO_PAGES,
}: {
  text: string;
  status: StreamingResponseStatus;
  pages: string[];
  /** Those of a finished answer; while it writes, all it found so far. */
  known?: Source[];
}) {
  const { t } = useI18n();
  const reply = useReplyLabels();
  const sources = sourcesOf(pages, status === 'streaming' ? [] : known);
  // a link after a sentence, to a page it did open or find, is that sentence's source
  const titleOf = useMemo(() => {
    const titles = new Map<string, string>([
      ...pages.map((url) => [pageKey(url), ''] as const),
      ...known.map((x) => [pageKey(x.url), x.title ?? ''] as const),
    ]);
    return (url: string) => titles.get(pageKey(url)) ?? null;
  }, [pages, known]);
  const count = t('ai_sources', { n: sources.length });
  return (
    // data-slot as on beUI's Message content: the scroller's rail previews these words (D122)
    <div data-slot="message-content" className="w-full min-w-0">
      <StreamingResponse
        status={status}
        contentStyles={false}
        rating={false}
        copyText={status === 'streaming' ? undefined : text}
        sources={status === 'streaming' ? [] : sources}
        contentClassName="text-[15px] leading-7 text-foreground"
        labels={{ copy: t('ai_copy'), copied: t('copied'), source: count, sources: count }}
      >
        <ReplySources value={titleOf}>
          <ReplyMarkdown text={text} streaming={status === 'streaming'} labels={reply} />
        </ReplySources>
      </StreamingResponse>
    </div>
  );
}

/** What its CLI did not let it do (D207), folded: which action, and why when it said so. */
function Denied({ items }: { items: NonNullable<Turn['denied']> }) {
  const { t } = useI18n();
  return (
    <details className="group/denied text-xs text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {t('denied_title', { n: items.length })}
      </summary>
      <ul className="mt-1.5 grid gap-1.5 border-s ps-3">
        {items.map((x, i) => (
          <li key={i}>
            <span dir="ltr" className="block truncate text-start font-mono text-foreground">
              {[x.tool, x.what].filter(Boolean).join(' ')}
            </span>
            {x.why ? <span dir="auto">{x.why}</span> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The folded steps of a finished turn: beUI's Agent Activity. */
export function Steps({ steps }: { steps: Step[] }) {
  const items = useStepItems(steps);
  const summary = useStepSummary(steps);
  const labels = useActivityLabels();
  if (!steps.length) return null;
  return <AgentActivity items={items} status="complete" summary={summary} labels={labels} />;
}

/** A finished turn, as saved: the request, then who answered, what it did and said, and how it ended. */
// drawn again only when something of its own changes (D205), not at each word of the turn at work below it
export const SavedTurn = memo(function SavedTurn({
  turn,
  projectId,
  run,
  onImageRequest,
  busy,
  found,
  cid,
  carded,
}: {
  turn: Turn;
  projectId: string;
  cid?: string;
  run: string | null;
  onImageRequest?: ImageRequest;
  busy?: boolean;
  found?: boolean;
  /** Why it failed is on the card under the thread. */
  carded?: boolean;
}) {
  const { t, locale } = useI18n();
  const reason = useWhy();
  const activity = readActivity(turn.actions);
  const text = turn.said.join('\n\n');
  const ended: Record<Exclude<Outcome, 'working'>, { label: string; tone: string } | null> = {
    pending: { label: t('ai_out_pending', { n: turn.files.length }), tone: 'text-primary' },
    applied: {
      label: turn.sent ? t('ai_out_sent', { n: turn.sent }) : t('ai_out_applied', { n: turn.applied?.length ?? 0 }),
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
    imported: { label: t(turn.chat ? 'ai_out_chat' : 'ai_out_imported'), tone: 'text-foreground-subtle' },
    answered: null,
  };
  const why = turn.why && !carded ? reason(turn.why) : null;
  const settled = turn.outcome === 'working' ? null : ended[turn.outcome];
  // what an answer changed is a chat's artifacts, shown as they are
  const inProject = !!cid && projectId !== CHATS;
  const stopped = turn.outcome === 'failed' || turn.outcome === 'stopped';
  const plan = turn.plan
    ? {
        label: turn.plan.approved ? t('plan_approved', { name: CLI_LABEL[turn.plan.approved] }) : t('plan_label'),
        tone: 'text-muted-foreground',
      }
    : null;
  // an answer that changed nothing says nothing of the copy (D187)
  const end =
    !settled || (turn.outcome === 'pending' && !plan && !turn.files.length)
      ? null
      : // what became of a plan is not what became of the files beside it (D189)
        plan && !stopped
        ? plan
        : // an Apply undone says so beside what it wrote (D129)
          turn.undone
          ? { ...settled, label: `${settled.label} · ${t('ai_out_undone')}` }
          : turn.limit && !turn.kept
            ? { label: t('ai_out_limit'), tone: 'text-foreground-subtle' }
            : settled;
  return (
    <MessageGroup
      spacing="default"
      role="group"
      aria-label={turn.prompt}
      id={`t-${turn.id}`}
      tabIndex={-1}
      // reached from a search (D155): tinted for a moment
      data-found={found || undefined}
      className="min-w-0 group/turn scroll-mt-6 rounded-xl outline-none transition-shadow duration-200 motion-reduce:transition-none data-found:bg-primary/5 data-found:shadow-[0_0_0_10px_color-mix(in_oklab,var(--primary)_5%,transparent)]"
    >
      <Request
        prompt={
          turn.fix
            ? t('chat_fix', { names: turn.fix.join(', ') })
            : turn.retry
              ? t('until_retry', { n: turn.retry })
              : turn.prompt
        }
        attached={turn.attached}
        steered={turn.steered ?? []}
        projectId={projectId}
        mine={!turn.fix && !turn.retry}
        again={cid && turn.outcome !== 'working' ? <AgainButton {...{ projectId, cid, turn }} before /> : null}
      />
      <Answer cli={turn.cli} model={turn.model} at={turn.at}>
        <Steps steps={stepsOf(turn.actions)} />
        {turn.todos?.length ? <Todos items={turn.todos} open={false} /> : null}
        {turn.helpers?.length ? (
          <HelperCards helpers={turn.outcome === 'working' ? turn.helpers : allOver(turn.helpers)} />
        ) : null}
        {turn.tools?.length ? <Commands items={turn.tools} /> : null}
        {text ? (
          <Reply text={text} status={stopped ? 'error' : 'complete'} pages={activity.pages} known={turn.sources} />
        ) : null}
        {turn.denied?.length ? <Denied items={turn.denied} /> : null}
        {turn.checks ? <Checked checks={turn.checks} /> : null}
        <TurnImages turn={turn} projectId={projectId} run={run} onRequest={onImageRequest} busy={busy} />
        {turn.artifacts?.length ? <ArtifactCards made={turn.artifacts} /> : null}
        {turn.forgot?.length ? (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Brain aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {t('chat_forgot')} {turn.forgot.join(' · ')}
            </span>
          </p>
        ) : null}
        {turn.memory?.length ? (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Brain aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {t('ai_memory_saved')} {turn.memory.join(' · ')}
            </span>
          </p>
        ) : null}
        {why ? (
          <p className="text-sm text-pretty text-muted-foreground">
            {why.text}
            {/* Claude Code may have said it in its answer already */}
            {why.said && !text.includes(why.said) ? (
              <span dir="auto" className="block text-xs [overflow-wrap:anywhere]">
                {why.said}
              </span>
            ) : null}
          </p>
        ) : null}
        {/* how the turn ended, and what it used */}
        <MessageFooter className="flex-wrap gap-x-2 text-xs">
          {end ? (
            <span className={end.tone}>{end.label}</span>
          ) : turn.outcome !== 'working' ? null : (
            <ThinkingShimmer>{t('ai_st_thinking')}</ThinkingShimmer>
          )}
          {turn.changed && inProject ? (
            <>
              {end || turn.outcome === 'working' ? <span aria-hidden>·</span> : null}
              <TurnChanges projectId={projectId} cid={cid!} turn={turn.id} changed={turn.changed} />
            </>
          ) : null}
          {turn.usage ? (
            <>
              {end || turn.outcome === 'working' || (turn.changed && inProject) ? <span aria-hidden>·</span> : null}
              <span
                className="font-mono text-foreground-subtle"
                title={t('ai_usage_detail', { input: turn.usage.input, output: turn.usage.output })}
              >
                {usageText(turn.usage, { t, locale })}
              </span>
            </>
          ) : null}
          {cid && turn.outcome !== 'working' ? <AgainButton {...{ projectId, cid, turn }} /> : null}
        </MessageFooter>
      </Answer>
    </MessageGroup>
  );
});

/** Where the turn at work stands (D114, D130): the orb and beUI's shimmer while it works, then how it ended. */
function WorkStatus({
  running,
  failed,
  seconds,
  activity,
  answered,
}: {
  running: boolean;
  failed: boolean;
  seconds: number;
  activity: Activity;
  /** Nothing it asked waits any more. */
  answered: boolean;
}) {
  const { t } = useI18n();
  const elapsed = useElapsed();
  const time = seconds ? elapsed(seconds) : undefined;
  if (!running)
    return (
      <span className={failed ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
        {failed
          ? time
            ? t('ai_st_error', { time })
            : t('ai_st_error_short')
          : time
            ? t('ai_st_done', { time })
            : t('ai_st_done_short')}
      </span>
    );
  const states: Record<Activity['state'], { label: string; orb: OrbState }> = {
    thinking: {
      label: activity.checking
        ? t('until_running')
        : activity.setup
          ? t('ai_st_setup')
          : activity.queued
            ? t('ai_st_queued')
            : t('ai_st_thinking'),
      orb: 'working',
    },
    researching: { label: t('ai_st_researching'), orb: 'searching' },
    analyzing: { label: t('ai_st_analyzing'), orb: 'solving' },
    writing: { label: t('ai_st_writing'), orb: 'composing' },
    running: { label: t('ai_st_running'), orb: 'solving' },
    using: { label: activity.own ? t(`ai_own_${activity.own}_now`) : t('ai_st_using'), orb: 'working' },
  };
  // answered, it is back to thinking, though what it did last is to ask
  const { retry } = activity;
  const now = retry
    ? { label: t(retry.busy ? 'warn_busy' : 'warn_no_answer', { n: retry.n, of: retry.of }), orb: 'working' as const }
    : states[activity.own === 'ask' && answered ? 'thinking' : activity.state];
  return (
    <span className="flex h-7 w-full min-w-0 items-center gap-2 text-sm text-muted-foreground">
      <Orb state={now.orb} />
      <ThinkingShimmer className="shrink-0">{now.label}</ThinkingShimmer>
      {activity.detail ? (
        <span dir="ltr" className="min-w-0 truncate font-mono text-xs text-foreground-subtle">
          {activity.detail}
        </span>
      ) : null}
      {time ? <span className="ms-auto shrink-0 text-xs tabular-nums text-foreground-subtle">{time}</span> : null}
    </span>
  );
}

/** The words being written (D149), without a note for the memory or the choice it ends with, even begun. */
export const shownLive = (text: string) =>
  text
    .split(/\r?\n/)
    .filter((l, i, all) => {
      const line = l.trimStart();
      const begun =
        i === all.length - 1 &&
        !!line &&
        ['MEMORY FOR ALL:', 'MEMORY:', 'NEXT:', 'NEEDS PROJECT:', 'CONVERSATION TITLE:'].some((m) =>
          m.startsWith(line),
        );
      return !ASIDE.test(line) && !begun;
    })
    .join('\n')
    .trim();

/** The turn at work (D116, D133): its steps as they come, its to-dos and commands, and its words. */
export function LiveTurn({
  prompt,
  attached,
  steered,
  cli,
  model,
  lines,
  live = '',
  running,
  failed,
  ended,
  answered = false,
  since,
  projectId,
}: {
  prompt: string;
  attached?: SentFile[];
  steered: Steered[];
  cli: CliName;
  model?: string;
  /** The job's activity lines so far. */
  lines: string[];
  /** The words being written after them (D149). */
  live?: string;
  running: boolean;
  failed: boolean;
  /** The job has ended; the saved turn is on its way. */
  ended: boolean;
  /** Nothing it asked waits for the person any more. */
  answered?: boolean;
  /** When the request left, for one found at work. */
  since?: number;
  projectId: string;
}) {
  const { t } = useI18n();
  // the turn passed to the other AI, said in the interface's language
  const activity = useMemo(
    () =>
      readActivity(
        lines.map((l) => {
          const to = /^handover (claude|codex)$/.exec(l)?.[1] as CliName | undefined;
          return to ? t('ai_handover', { name: CLI_LABEL[to] }) : l;
        }),
      ),
    [lines, t],
  );
  const text = [activity.text, shownLive(live)].filter(Boolean).join('\n\n');
  const helpers = useMemo(() => helpersIn(lines), [lines]);
  const steps = useMemo(() => stepsOf(lines), [lines]);
  // a picture, until it turns out to be code: an "icon component"
  const picture =
    asksPicture(prompt, lines.includes('handover codex') ? 'codex' : cli) &&
    !steps.some(
      (s) => (s.kind === 'edit' || s.kind === 'write' || s.kind === 'delete') && !IMAGE_FILE.test(s.target ?? ''),
    );
  const items = useStepItems(steps);
  const summary = useStepSummary(steps);
  const labels = useActivityLabels();
  const [mounted] = useState(Date.now);
  const now = useNow(running);
  const seconds = Math.max(0, Math.floor((now - (Number.isFinite(since) ? since! : mounted)) / 1000));
  const status = (
    <WorkStatus running={running} failed={failed} seconds={seconds} activity={activity} answered={answered} />
  );
  return (
    <MessageGroup spacing="default" role="group" aria-label={prompt} className="group/turn min-w-0">
      <Request prompt={prompt} attached={attached} steered={steered} projectId={projectId} />
      <Answer cli={cli} model={model} animateIn>
        {items.length ? (
          <AgentActivity
            items={items}
            status={running ? 'working' : 'complete'}
            summary={summary}
            labels={labels}
            renderWorkingStatus={() => status}
            // as tall as its steps while it works, then beUI's own height
            maxHeight={running ? Math.min(208, 16 + items.length * 34) : 208}
          />
        ) : (
          <div role="status" className="flex min-h-7 w-full items-center">
            {status}
          </div>
        )}
        {activity.todos?.length ? <Todos items={activity.todos} open /> : null}
        <HelperCards helpers={running ? helpers : allOver(helpers)} />
        {activity.tools.length ? <Commands items={activity.tools} /> : null}
        {/* an image asked for: the grid reveal's tiles until the turn ends (D114, D123) */}
        {(running || ended) && picture ? (
          // where the finished image appears (TurnImages), in the same grid
          <div className="grid w-full max-w-md">
            <GridReveal src={null} aspect={4 / 3} caption={t('ai_img_generating')} />
            <ImageSteps />
          </div>
        ) : null}
        {text ? (
          <Reply
            text={text}
            status={running ? 'streaming' : failed ? 'error' : 'complete'}
            pages={activity.pages}
            known={activity.found}
          />
        ) : null}
      </Answer>
    </MessageGroup>
  );
}

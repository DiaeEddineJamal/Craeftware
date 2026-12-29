/*
 * Conversations with the AI about a project (DECISIONS.md D105). Each is a JSON file in the platform's
 * home, `conversations/<project id>/<conversation id>.json`, never in the client's repository. A
 * conversation is ours, not a CLI's session: every turn records which CLI answered, so Claude Code and
 * the Codex CLI share one context; `contextFor` writes it into the next request, whichever CLI takes it.
 */
import crypto from 'node:crypto';
import { type KnownMemory, memoryLines } from './memory.js';
import fs from 'node:fs';
import path from 'node:path';
import type { Change, CliName, CopyState, SessionState } from './ai.js';
import { type Helper, keptHelpers, OF_HELPER } from './helpers.js';
import { readSaved, readText, replaceFile } from './replace.js';
import { nextIn, titleIn, type Next } from './harness.js';
import type { Solved } from './pull-merge.js';
import type { SavedPull, TriedPull } from './pull-request.js';
import type { From } from './github-start.js';
import type { Audit } from './audit.js';
import type { Watch, WatchNote } from './pull-watch.js';

/**
 * 'imported': done outside Sinopis, in a Claude Code or Codex session brought in (D127), or in a chat; 'answered': an
 * answer of a chat, where nothing waits to be applied (D198).
 */
export type TurnOutcome =
  'working' | 'pending' | 'applied' | 'discarded' | 'failed' | 'stopped' | 'imported' | 'answered';

export type Turn = {
  id: string;
  at: string;
  cli: CliName;
  prompt: string;
  web: boolean;
  /** What the AI said, in order. */
  said: string[];
  /** What it did: its tool lines (reads, edits, searches), capped. */
  actions: string[];
  /** The files changed on the working copy once this turn ended (cumulative, against the project). */
  files: { path: string; kind: Change['kind'] }[];
  outcome: TurnOutcome;
  /** The model, effort and skill picked for it (D115), when not the CLI's defaults. */
  model?: string;
  effort?: string;
  skill?: string;
  /** What the turn used, as its CLI reported it (D115). */
  usage?: { input: number; output: number; cost?: number; model?: string; window?: number; context?: number };
  /** What the AI saved to memory in this turn (D115), and what it would keep for every project (D197). */
  memory?: string[];
  proposed?: string[];
  /** In a chat (D198): what it forgot, the versions it made of the artifacts, and what it would need a project for. */
  forgot?: string[];
  artifacts?: { id: string; n: number }[];
  needs?: string;
  /** Asked by the platform (D199): files its AI had to correct, by their names. */
  fix?: string[];
  /** Asked by the platform (D209): what the project's checks found, sent back for the nth time. */
  retry?: number;
  /** The project's checks, run once it was done, when the request was to work until they pass (D209). */
  checks?: Checked;
  /** The choice it ended with (D180), shown while it is the last turn. */
  next?: Next;
  /** Images it generated, kept by the Atelier until saved (D116). */
  images?: string[];
  /** Its to-do list as it last stood (D116). */
  todos?: { text: string; status: string }[];
  /** The files the person attached to the request (D116), as they named them. */
  attached?: { upload: string; name: string; size: number }[];
  /** Said in a chat, before the conversation went on in a project (D200). */
  chat?: true;
  /** The web pages it opened, or found and links to (D207), with their titles when they are known. */
  sources?: { url: string; title?: string }[];
  /** What its CLI refused to do (D207), and why when it said so. */
  denied?: { tool: string; what: string; why?: string }[];
  /** Messages the person sent while it worked (steering, D116), with their files when they had any (D140). */
  steered?: (string | { text: string; attached: NonNullable<Turn['attached']> })[];
  /** The commands it ran and their output (D116), the last ones; `setup`: Sinopis's setup command (D135). */
  /** `whole`: where the whole output is, when it was too long for its line (D195). */
  tools?: { command: string; output: string; exit: number | null; setup?: boolean; whole?: string }[];
  /** The helpers its AI started (D195). */
  helpers?: Helper[];
  /** The files Apply wrote, once applied. */
  applied?: string[];
  /** Stopped or failed with its work kept for review (D129), until Apply or Discard. */
  kept?: boolean;
  /** The pull request its changes were sent to (D185), in a conversation that carries one on. */
  sent?: number;
  /** Its Apply was undone (D129). */
  undone?: boolean;
  /** It answered with a plan and changed nothing (D189); `approved`: the person's word came, and to whom. */
  plan?: { approved?: CliName };
  /** The files as it left them, to start again from there (D190). */
  state?: CopyState;
  /** What this turn alone changed (D158), counted; the diff is a file beside the conversations. */
  changed?: { files: number; added: number; removed: number };
  /** It failed on its AI's usage limit (D154). */
  limit?: boolean;
  /** Why it failed (D205), as an error's name; `said`: its CLI's own words. */
  why?: { code: string; said?: string };
};

/**
 * A request its AI's usage limit stopped (D154), kept whole so it can go on: with the other AI, or with the
 * same one once the limit resets. `at`: the person asked for that, and when it goes; never set otherwise.
 */
export type Limited = {
  turn: string;
  cli: CliName;
  name: string;
  resetsAt: number | null;
  at?: number;
  /** The request as the page sent it; `alone`: for this AI only, whatever it mentions. */
  body: Record<string, any>;
  alone: boolean;
  /** It started by itself (D191), with nobody to ask when it goes on by itself too (D204). */
  unattended?: boolean;
};

/**
 * An AI's own session of a conversation (D141), which its next turn resumes: what the CLI needs to find it,
 * and what that AI already knows, so it is told only what is new.
 */
export type AiSession = SessionState & KnownMemory & { told: Record<string, string> };

/**
 * How the project's checks went (D209). `why` it stops at a failure: the tries are used up, the last one changed
 * nothing, the copy lacks its packages, or they took too long.
 */
export type Checked = { passed: boolean; why?: 'tries' | 'same' | 'missing' | 'timeout' };

/** A message that waits (D208), with its files; `items`: the page's own notes of them, to put it back in its box. */
export type Queued = {
  id: string;
  /** The first turn of the request it waits for: it follows that one only. */
  after: string;
  text: string;
  /** The whole request, as the page sends one. */
  request: any;
  attached?: NonNullable<Turn['attached']>;
  items?: unknown[];
};

export type Conversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  turns: Turn[];
  /** The working copy follow-ups build on, until Apply or Discard. */
  run: string | null;
  /** The last Apply, while it can be undone (D129): its id, when, and the turns it settled. */
  undo?: {
    id: string;
    at: string;
    files: string[];
    turns: string[];
    /** Committed with the Commit button (D148). */
    commit?: { hash: string; branch: string; files: string[] };
    /** Files it deleted that git does not have (D206): only this Undo brings them back. */
    only?: string[];
  } | null;
  /** Its Applies that stand, in order (D179): what each took is kept by applied.ts, for a pull request. */
  applies?: { id: string; files: string[]; commit?: { hash: string; files: string[] } }[];
  /** Its pull request (D179), as last seen; `tidy`: what it left behind was dealt with (D185). */
  pull?: SavedPull & { tidy?: boolean };
  /** The conversation it was started again from, at which of its messages (D190), and whose files it began with. */
  again?: { cid: string; title: string; turn: string; files: 'then' | 'now' };
  /** What its pull request is watched for (D191), and what was done of it. */
  watch?: Watch;
  /** The issue or the pull request it was started from (D185). */
  from?: From;
  /** What was handed to the AI of its reviews (D183), by their keys. */
  given?: string[];
  /** The AI's answer to its clashes, until it is sent (D183): the files are kept by applied.ts. */
  merge?: Solved & { kept: string | null };
  /** A push for one under way, or whose end no one knows: found again by the next try. */
  pulling?: TriedPull;
  /** After Compact (D116): the summary of the turns before summaryUpTo, which later requests carry instead. */
  summary?: string;
  summaryUpTo?: number;
  compactedAt?: string;
  /** Brought in from a CLI's own session on this computer (D127): which one, and when. */
  imported?: { cli: CliName; session: string; at: string };
  /** Each AI's own session (D141); dropped by Compact, and when it is likely what failed (D205). */
  sessions?: Partial<Record<CliName, AiSession>>;
  /** The request that waits on a usage limit (D154), until another one is sent. */
  limited?: Limited;
  /** The request that failed for another reason (D205), to try again, until another one is sent. */
  failed?: Pick<Limited, 'turn' | 'cli' | 'body' | 'alone'>;
  /** The request at work (D207), kept from its start: Craeftware closed, it can go on from there. */
  asked?: Conversation['failed'];
  /** Said while its AI worked, for when it is done (D208): each its next request, in this order, once the one at work ends well. */
  queue?: Queued[];
  /** The space a chat is in (D213). */
  space?: string;
  /** Named after its first request by the platform: its AI may name it better (D207). A name given by a person stays. */
  auto?: true;
  /** The project's folder it is filed in (D132), or none: the project's root. */
  folder?: string | null;
  /** Pinned at the top of its folder (D132). */
  pinned?: boolean;
  /** Put away (D188), and when: out of the sidebar's list, until the person writes in it or brings it back. */
  archived?: string;
  /** Its waiting changes read by another AI (D189), until they are applied or discarded. */
  audit?: Audit;
  /** A chat (D198) that is not kept: in no list, search or memory, and gone when the person leaves it. */
  private?: boolean;
  /** A chat that neither uses nor fills the memory. */
  forgetful?: boolean;
  /** The chat it carries on, in a project. */
  chat?: { cid: string; title: string };
  /** Files of its copy the person changed themselves (D188), which its AI has not been told of yet. */
  edited?: string[];
};

export type ConversationSummary = Pick<Conversation, 'id' | 'title' | 'createdAt' | 'updatedAt'> & {
  turns: number;
  clis: CliName[];
  /** The CLI whose session it was brought in from (D127). */
  imported?: CliName;
  folder: string | null;
  pinned: boolean;
  /** The space a chat is in (D213). */
  space?: string;
  /** Put away then (D188). */
  archived?: string;
  /** A request goes on by itself then, as the person asked (D154). */
  waitsUntil?: number;
  /** Its pull request, as last seen (D185). */
  pull?: { number: number; state: 'open' | 'merged' | 'closed' };
  /** What was last done of it by itself (D191). */
  watched?: WatchNote;
  /** How its last answer ended (D205). */
  last?: { id: string; how: 'done' | 'failed' | 'stopped' | 'limit' | 'cut' };
  /** Its pull request stopped being watched, for a reason the person has to look at (D207): when. */
  pullNeeds?: string;
  /** Its copy holds changes to look at (D187). */
  review: boolean;
  private?: true;
};

/** Whether its copy holds changes to look at, as its last answer left it (D187): a question changes nothing. */
export const toReview = (c: Conversation) =>
  !!c.run && !!(c.edited?.length || c.turns.findLast((x) => x.outcome === 'pending' || x.kept)?.files.length);

const lastOf = (c: Conversation): ConversationSummary['last'] => {
  const t = c.turns.findLast((x) => x.outcome !== 'working' && x.outcome !== 'imported');
  if (!t) return undefined;
  if (t.why?.code === 'ai_cut') return { id: t.id, how: 'cut' };
  return { id: t.id, how: t.limit ? 'limit' : t.outcome === 'failed' || t.outcome === 'stopped' ? t.outcome : 'done' };
};
/** Why a switch goes off without asking anything of the person: they did it, or there is nothing left to do. */
const NO_NEED = ['wrote', 'stopped', 'merged', 'closed', 'gone'];
const pullNeeds = (c: Conversation): string | undefined => {
  const note = c.watch?.log.at(-1);
  // watched again: the platform is at it
  if (c.watch?.fix || c.watch?.land) return undefined;
  if (c.pull?.state !== 'open' || note?.did !== 'off' || !note.why || NO_NEED.includes(note.why)) return undefined;
  // dealt with since, in the conversation
  return (c.turns.at(-1)?.at ?? '') > note.at ? undefined : note.at;
};

/** A folder of a project's conversations (D132), inside another or at the project's root. */
export type ConversationFolder = { id: string; name: string; parent: string | null };

/**
 * Whether it carries on a pull request that is still open (D185): its copy holds that branch, and what the AI
 * changes goes there, never to the project.
 */
export const onPull = (c: Pick<Conversation, 'from' | 'pull'>): boolean =>
  c.from?.kind === 'pull' && c.pull?.number === c.from.number && c.pull.state === 'open';

export class ConversationError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const MAX_TITLE = 120;
const MAX_FOLDER_NAME = 80;
const MAX_FOLDERS = 200;
const MAX_ACTIONS = 60;
/** The context sent with a request stays under this many characters; older turns shrink first. */
export const MAX_CONTEXT = 12_000;
const ID = /^[0-9a-f]{12}$/;

/** A title without the number of a conversation started again (D190): first, as a narrow list cuts the end. */
export const untold = (title: string) => title.replace(/^\(\d+\) | \(\d+\)$/g, '');
/** A title from the first request: its first line, cut at a word. */
export const titleFrom = (prompt: string) => {
  const line = prompt.trim().split(/\r?\n/)[0] ?? '';
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 60)}…`;
};

const LABEL: Record<CliName, string> = { claude: 'Claude Code', codex: 'Codex CLI' };

/**
 * The conversation so far, for the next request (D105): each earlier request, who answered, what it
 * said and which files it changed, and what became of them. The newest turns are kept whole; older
 * ones shrink to their request and files, then drop, so the context stays under `max`.
 */
/** A conversation's context for the next request: its summary after Compact, then the turns since (D116). */
export function contextOf(c: Pick<Conversation, 'turns' | 'summary' | 'summaryUpTo'>): string {
  const summary = c.summary ? `A summary of the conversation before (compacted):\n${c.summary}\n\n` : '';
  return summary + contextFor(c.turns.slice(c.summaryUpTo ?? 0));
}

/** What became of a turn's changes, in words for an AI. */
function fate(t: Turn): string {
  // a deletion is named as one: left out, its file is still there (D206)
  const kinds = new Map(t.files.map((f) => [f.path, f.kind]));
  const as = (f: string) => (kinds.get(f) === 'deleted' ? `the deletion of ${f}` : f);
  const written = () => {
    const left = t.files.map((f) => f.path).filter((f) => !t.applied!.includes(f));
    const files = `applied to the project${t.applied!.length ? `: ${t.applied!.map(as).join(', ')}` : ''}`;
    return t.undone
      ? `${files}, then undone by the person: not in the project any more`
      : `${files}${left.length ? `; left out, not in the project: ${left.map(as).join(', ')}` : ''}`;
  };
  if (t.outcome === 'applied' && t.sent) {
    const left = t.files.map((f) => f.path).filter((f) => !t.applied?.includes(f));
    return `sent to pull request ${t.sent}, whose branch your folder holds: ${(t.applied ?? []).map(as).join(', ')}${left.length ? `; discarded by the person, not there: ${left.map(as).join(', ')}` : ''}`;
  }
  if (t.outcome === 'applied') return t.applied ? written() : 'applied to the project';
  if (t.outcome === 'answered') return 'in your folder';
  if (t.outcome === 'discarded') return 'discarded by the person, not in the project';
  if (t.outcome === 'pending') return 'on the working copy you are in now, not applied yet';
  if (t.chat) return 'said in a chat, outside any project; what it made is not in the project';
  if (t.outcome === 'imported')
    return 'done outside Sinopis, in its own session; may or may not still be in the project';
  // stopped or failed: its work may have been kept, then settled (D129)
  const kept = t.kept
    ? '; what it changed is on the working copy you are in now, not applied yet'
    : t.applied
      ? `; what it changed was ${written()}`
      : t.files.length
        ? '; what it changed was discarded, not in the project'
        : '';
  return (t.outcome === 'stopped' ? 'stopped before it finished' : 'failed') + kept;
}

/** What an AI was told of each turn (D141): when this changes, it is told again. */
const fateKey = (t: Turn) =>
  t.outcome === 'working' ? 'pending' : [t.outcome, t.kept ? 'kept' : '', fate(t)].join('|');
/** Said with a request that goes on from where Craeftware closed (D207): its work is in the folder, not in its session. */
export function cutRule(t: Pick<Turn, 'steered'>): string {
  const said = (t.steered ?? []).map((s) => `- ${typeof s === 'string' ? s : s.text}`);
  return `(You were at work on this request when the application closed. What you had done is in your folder: look at it first, then go on from there, without doing again what is done.${
    said.length ? ` While you worked, the person also said:\n${said.join('\n')}\n` : ''
  })\n\n`;
}

/**
 * The files of a conversation, oldest first (D175): those the person sent and the pictures an AI made, by
 * their upload, with where each came from in words for an AI.
 */
export function filesOf(turns: Turn[]): { upload: string; from: string }[] {
  const files = turns.flatMap((t) => {
    const about = `"${titleFrom(t.prompt)}"`;
    return [
      ...[...(t.attached ?? []), ...(t.steered ?? []).flatMap((s) => (typeof s === 'string' ? [] : s.attached))].map(
        (a) => ({ upload: a.upload, from: `sent by the person with ${about}` }),
      ),
      ...(t.images ?? []).map((upload) => ({ upload, from: `picture made by ${LABEL[t.cli]} for ${about}` })),
    ];
  });
  return files.filter((f, i) => files.findIndex((x) => x.upload === f.upload) === i);
}

/**
 * The turns as an AI knows them once it is given the next request: all of them, and the one it takes; and the
 * files it was told of.
 */
export const toldOf = (turns: Turn[]): Record<string, string> =>
  Object.fromEntries([
    ...turns.map((t) => [t.id, t.outcome === 'working' ? fateKey({ ...t, outcome: 'pending' }) : fateKey(t)]),
    ...filesOf(turns).map((f) => [f.upload, 'file']),
  ]);

/**
 * What an AI that resumes its own session has not seen (D141): the turns the other AI took since, and what
 * became of its own changes (applied, discarded, undone, stopped). Empty when nothing happened.
 */
export function newsFor(turns: Turn[], told: Record<string, string>): string {
  const done = turns.filter((t) => t.outcome !== 'working');
  const settled = done.filter((t) => t.id in told && told[t.id] !== fateKey(t));
  // a turn that changed no file has nothing to apply or discard
  const lines = settled
    .filter((t) => t.files.length || t.outcome === 'stopped' || t.outcome === 'failed')
    .map((t) => `- "${titleFrom(t.prompt)}": ${fate(t)}.`);
  const unseen = done.filter((t) => !(t.id in told));
  return (
    (lines.length ? `What became of earlier requests in this conversation:\n${lines.join('\n')}\n\n` : '') +
    (unseen.length ? contextFor(unseen, MAX_CONTEXT, 'Since your last answer in this conversation:\n') : '')
  );
}

/** What begins every side question (D203); a session that begins so is no work of the person's to import. */
export const SIDE_RULE =
  'This is a side question from the person, beside the work. Answer it and nothing else: change no file, run nothing, do not go on with the work and do not plan it. Read files only when the answer needs them. Be brief. Answer in the language of the question.\n\n';
const HEAD = 'The conversation so far (the same for every AI that takes part, oldest first):\n';

/** Everything said in a conversation, nothing cut (D202): what Compact sums up, and what another chat reads by pages. */
export const wholeOf = (turns: Turn[]) => contextFor(turns, Infinity, HEAD, true);

export function contextFor(turns: Turn[], max = MAX_CONTEXT, head = HEAD, uncut = false): string {
  const done = turns.filter((t) => t.outcome !== 'working');
  if (!done.length) return '';
  // an earlier message is told again no longer than it could be before messages grew (D152)
  const brief = (text: string) => (text.length > 4000 && !uncut ? `${text.slice(0, 4000)}… (cut here)` : text);
  const block = (t: Turn, n: number, whole: boolean) => {
    const lines = [`${n}. Request (answered by ${LABEL[t.cli]}): ${brief(t.prompt)}`];
    for (const s of t.steered ?? [])
      lines.push(`   Added while it worked: ${brief(typeof s === 'string' ? s : s.text)}`);
    // a plan is carried out by an AI that may not be the one that wrote it (D189): whole, as it is written
    if (whole && t.plan && t.said.length)
      lines.push(
        `   Answer, a plan${t.plan.approved ? ' the person approved' : ', not approved'}:\n${t.said.join('\n\n').slice(0, uncut ? undefined : 9000)}`,
      );
    else if (whole && t.said.length)
      lines.push(`   Answer: ${uncut ? t.said.join('\n\n') : t.said.join(' ').replace(/\s+/g, ' ').slice(0, 1500)}`);
    if (t.files.length) lines.push(`   Files changed: ${t.files.map((f) => f.path).join(', ')} (${fate(t)})`);
    else lines.push(`   No files changed (${fate(t)}).`);
    return lines.join('\n');
  };
  // newest first, whole while it fits, then short, then nothing
  const kept: string[] = [];
  let size = head.length;
  for (let i = done.length - 1; i >= 0; i--) {
    const whole = block(done[i]!, i + 1, true);
    const short = block(done[i]!, i + 1, false);
    const piece = size + whole.length < max ? whole : size + short.length < max ? short : null;
    if (!piece) break;
    kept.unshift(piece);
    size += piece.length + 1;
  }
  return `${head}${kept.join('\n')}\n\n`;
}

export function createConversations(homeDir: string) {
  const dirOf = (projectId: string) => path.join(homeDir, 'conversations', projectId);
  /** The project's folders (D132), beside its conversations: `conversations/<project>/folders.json`. */
  const foldersFile = (projectId: string) => path.join(dirOf(projectId), 'folders.json');
  const readFolders = (projectId: string): ConversationFolder[] => {
    const all = readSaved<unknown>(foldersFile(projectId), []);
    return Array.isArray(all) ? all : [];
  };
  const writeFolders = (projectId: string, all: ConversationFolder[]) => {
    fs.mkdirSync(dirOf(projectId), { recursive: true });
    const file = foldersFile(projectId);
    replaceFile(file, JSON.stringify(all, null, 2) + '\n');
  };
  const folderName = (name: unknown) => {
    const n = typeof name === 'string' ? name.trim() : '';
    if (!n || n.length > MAX_FOLDER_NAME || [...n].some((ch) => ch < ' ' || ch === '\x7f'))
      throw new ConversationError(400, 'folder_name');
    return n;
  };
  /** A folder of this project, or 400 when the id is not one (another project's included). */
  const ownFolder = (all: ConversationFolder[], id: unknown) => {
    const f = typeof id === 'string' ? all.find((x) => x.id === id) : undefined;
    if (!f) throw new ConversationError(400, 'folder_unknown');
    return f;
  };
  const fileOf = (projectId: string, id: string) => {
    if (!ID.test(id)) throw new ConversationError(404, 'conversation_unknown');
    return path.join(dirOf(projectId), `${id}.json`);
  };
  /**
   * Each conversation's line in the list, read again only once its file changed: the sidebar asks every few seconds.
   * Our own saves drop theirs, whatever the clock's precision.
   */
  const summaries = new Map<string, { mtimeNs: bigint; size: bigint; is: ConversationSummary }>();
  const write = (projectId: string, c: Conversation) => {
    fs.mkdirSync(dirOf(projectId), { recursive: true });
    const file = fileOf(projectId, c.id);
    // written whole, then renamed: never half-written
    replaceFile(file, JSON.stringify(c, null, 2) + '\n');
    summaries.delete(file);
    return c;
  };
  const get = (projectId: string, id: string): Conversation => {
    try {
      return JSON.parse(readText(fileOf(projectId, id)));
    } catch (e) {
      if (e instanceof ConversationError) throw e;
      // held by another program: it is there all the same (D202)
      const { code } = e as NodeJS.ErrnoException;
      if (code && code !== 'ENOENT') throw e;
      throw new ConversationError(404, 'conversation_unknown');
    }
  };
  const now = () => new Date().toISOString();
  /** Change a conversation and save it. */
  const update = (projectId: string, id: string, change: (c: Conversation) => void): Conversation => {
    const c = get(projectId, id);
    change(c);
    c.updatedAt = now();
    return write(projectId, c);
  };

  /** Change a conversation without counting it as activity: its date, so its place in the list, stay. */
  const amend = (projectId: string, id: string, change: (c: Conversation) => void): Conversation => {
    const c = get(projectId, id);
    change(c);
    return write(projectId, c);
  };

  /** Every project's conversations (D138), and whether each file could be read. */
  const everything = (): { all: { project: string; c: Conversation }[]; whole: boolean } => {
    const all: { project: string; c: Conversation }[] = [];
    let whole = true;
    let projects: string[] = [];
    try {
      projects = fs.readdirSync(path.join(homeDir, 'conversations'));
    } catch (e) {
      whole = (e as NodeJS.ErrnoException).code === 'ENOENT';
    }
    for (const project of projects)
      try {
        for (const f of fs.readdirSync(dirOf(project)).filter((n) => /^[0-9a-f]{12}\.json$/.test(n)))
          all.push({ project, c: JSON.parse(readText(path.join(dirOf(project), f))) });
      } catch {
        whole = false;
      }
    return { all, whole };
  };

  /** A project's conversations, newest first. */
  const list = (projectId: string): ConversationSummary[] => {
    let names: string[] = [];
    try {
      // its conversations only, not its folders.json
      names = fs.readdirSync(dirOf(projectId)).filter((f) => /^[0-9a-f]{12}\.json$/.test(f));
    } catch {
      return [];
    }
    return names
      .map((f) => {
        const file = path.join(dirOf(projectId), f);
        try {
          const { mtimeNs, size } = fs.statSync(file, { bigint: true });
          const known = summaries.get(file);
          if (known?.mtimeNs === mtimeNs && known.size === size) return known.is;
          const c: Conversation = JSON.parse(fs.readFileSync(file, 'utf8'));
          const last = lastOf(c);
          const needs = pullNeeds(c);
          const is: ConversationSummary = {
            id: c.id,
            title: c.title,
            createdAt: c.createdAt,
            updatedAt: c.updatedAt,
            turns: c.turns.length,
            clis: [...new Set(c.turns.map((t) => t.cli))],
            ...(c.imported ? { imported: c.imported.cli } : {}),
            folder: c.folder ?? null,
            pinned: c.pinned === true,
            ...(c.archived ? { archived: c.archived } : {}),
            ...(c.space ? { space: c.space } : {}),
            ...(c.limited?.at ? { waitsUntil: c.limited.at } : {}),
            ...(c.pull ? { pull: { number: c.pull.number, state: c.pull.state } } : {}),
            ...(c.watch?.log.length ? { watched: c.watch.log.at(-1) } : {}),
            ...(last ? { last } : {}),
            ...(needs ? { pullNeeds: needs } : {}),
            review: toReview(c),
            ...(c.private ? { private: true } : {}),
          };
          summaries.set(file, { mtimeNs, size, is });
          return is;
        } catch {
          return null;
        }
      })
      .filter((c): c is ConversationSummary => !!c)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  };

  return {
    list,

    get,

    /** Whether a conversation exists (an imported session's, D127). */
    has(projectId: string, id: string) {
      return fs.existsSync(fileOf(projectId, id));
    },

    /** Save a conversation brought in from a CLI's session (D127), whole; its id says which session it was. */
    importConversation(projectId: string, c: Conversation): Conversation {
      return write(projectId, c);
    },

    create(projectId: string, title = '', more: Partial<Conversation> = {}): Conversation {
      const at = now();
      return write(projectId, {
        id: crypto.randomBytes(6).toString('hex'),
        title: title.trim().slice(0, MAX_TITLE),
        createdAt: at,
        updatedAt: at,
        turns: [],
        run: null,
        ...more,
      });
    },

    rename(projectId: string, id: string, title: string): Conversation {
      const t = title.trim();
      if (!t || t.length > MAX_TITLE) throw new ConversationError(400, 'conversation_title');
      const c = get(projectId, id);
      c.title = t;
      delete c.auto;
      c.updatedAt = now();
      return write(projectId, c);
    },

    /**
     * File a conversation in one of its project's folders (or at the root, `null`), pin or unpin it
     * (D132), put it away or bring it back (D188). None counts as a change to the conversation: its date and place in the list stay.
     */
    place(projectId: string, id: string, to: { folder?: unknown; pinned?: unknown; archived?: unknown }): Conversation {
      if ([to.folder, to.pinned, to.archived].every((x) => x === undefined))
        throw new ConversationError(400, 'conversation_patch');
      if ([to.pinned, to.archived].some((x) => x !== undefined && typeof x !== 'boolean'))
        throw new ConversationError(400, 'conversation_patch');
      const folder =
        to.folder === undefined || to.folder === null ? to.folder : ownFolder(readFolders(projectId), to.folder).id;
      const c = get(projectId, id);
      if (folder !== undefined) c.folder = folder;
      if (typeof to.pinned === 'boolean') c.pinned = to.pinned;
      if (to.archived === true) c.archived ??= now();
      if (to.archived === false) delete c.archived;
      return write(projectId, c);
    },

    /** The project's folders (D132), by name. */
    folders(projectId: string): ConversationFolder[] {
      return readFolders(projectId).sort((a, b) => a.name.localeCompare(b.name));
    },

    createFolder(projectId: string, name: unknown, parent: unknown = null): ConversationFolder {
      const all = readFolders(projectId);
      if (all.length >= MAX_FOLDERS) throw new ConversationError(400, 'folder_limit');
      const f: ConversationFolder = {
        id: crypto.randomBytes(6).toString('hex'),
        name: folderName(name),
        parent: parent === null || parent === undefined ? null : ownFolder(all, parent).id,
      };
      writeFolders(projectId, [...all, f]);
      return f;
    },

    /** Rename a folder, or move it into another folder of its project (never into itself or below). */
    updateFolder(projectId: string, id: string, to: { name?: unknown; parent?: unknown }): ConversationFolder {
      const all = readFolders(projectId);
      const f = all.find((x) => x.id === id);
      if (!f) throw new ConversationError(404, 'folder_unknown');
      if (to.name === undefined && to.parent === undefined) throw new ConversationError(400, 'conversation_patch');
      if (to.name !== undefined) f.name = folderName(to.name);
      if (to.parent !== undefined) {
        const parent = to.parent === null ? null : ownFolder(all, to.parent).id;
        // up from the new parent: reaching the folder itself would make a loop
        for (let up = parent; up; up = all.find((x) => x.id === up)?.parent ?? null)
          if (up === f.id) throw new ConversationError(400, 'folder_cycle');
        f.parent = parent;
      }
      writeFolders(projectId, all);
      return f;
    },

    /**
     * Delete a folder, only when nothing is filed in it (no conversation, no folder). One put away is not seen
     * there (D188): it does not hold the folder back, and comes back at the project's root.
     */
    removeFolder(projectId: string, id: string) {
      const all = readFolders(projectId);
      if (!all.some((x) => x.id === id)) throw new ConversationError(404, 'folder_unknown');
      const used = all.some((x) => x.parent === id) || list(projectId).some((c) => c.folder === id && !c.archived);
      if (used) throw new ConversationError(409, 'folder_not_empty');
      writeFolders(
        projectId,
        all.filter((x) => x.id !== id),
      );
    },

    /**
     * Another conversation that knows what this one said up to a message (D190), which stays as it is. What belongs
     * to this one alone is not taken: its AIs' sessions, its Applies, its pull request, unless it carries it on.
     */
    branch(projectId: string, id: string, turns: Turn[], more: Partial<Conversation>): Conversation {
      const c = get(projectId, id);
      const bare = untold(c.title);
      const taken = new Set(list(projectId).map((x) => x.title));
      let n = 2;
      while (taken.has(`(${n}) ${bare}`)) n++;
      const at = now();
      return write(projectId, {
        id: crypto.randomBytes(6).toString('hex'),
        title: bare ? `(${n}) ${bare}`.slice(0, MAX_TITLE) : '',
        ...{ createdAt: at, updatedAt: at, run: null },
        turns: structuredClone(turns),
        ...(c.folder ? { folder: c.folder } : {}),
        // compacted before that message: the summary goes along, with the turns after it
        ...(c.summary && (c.summaryUpTo ?? 0) <= turns.length
          ? { summary: c.summary, summaryUpTo: c.summaryUpTo, compactedAt: c.compactedAt }
          : {}),
        ...(onPull(c) ? { from: c.from, pull: { ...c.pull!, own: {} } } : {}),
        ...more,
      });
    },

    remove(projectId: string, id: string): Conversation {
      const c = get(projectId, id);
      fs.rmSync(fileOf(projectId, id), { force: true });
      summaries.delete(fileOf(projectId, id));
      return c;
    },

    update,
    amend,
    everything,

    /** A new turn, saved as working before the CLI starts; the first one names the conversation. */
    begin(
      projectId: string,
      id: string,
      turn: Pick<Turn, 'cli' | 'prompt' | 'web' | 'model' | 'effort' | 'skill' | 'attached' | 'plan' | 'fix' | 'retry'>,
    ): Turn {
      const t: Turn = {
        id: crypto.randomBytes(6).toString('hex'),
        at: now(),
        ...turn,
        said: [],
        actions: [],
        files: [],
        outcome: 'working',
      };
      update(projectId, id, (c) => {
        if (!c.title) Object.assign(c, { title: titleFrom(turn.prompt), auto: true });
        c.turns.push(t);
      });
      return t;
    },

    /** Note a line of a working turn: what the AI said, or a tool line. */
    split(lines: string[]): {
      said: string[];
      actions: string[];
      usage?: Turn['usage'];
      memory?: string[];
      proposed?: string[];
      needs?: string;
      next?: Next;
      todos?: Turn['todos'];
      tools?: Turn['tools'];
      helpers?: Turn['helpers'];
      sources?: Turn['sources'];
      denied?: Turn['denied'];
    } {
      const said: string[] = [];
      const actions: string[] = [];
      const memory: string[] = [];
      const proposed: string[] = [];
      let needs: string | undefined;
      let next: Next | undefined;
      let usage: Turn['usage'];
      let context: number | undefined;
      let todos: Turn['todos'];
      const tools: NonNullable<Turn['tools']> = [];
      const pages = new Map<string, { url: string; title?: string }>();
      const lost = new Set<string>();
      const denied: NonNullable<Turn['denied']> = [];
      for (const raw of lines) {
        if (raw.startsWith('run ')) continue;
        // waiting for a free slot (D130): a state, not something the AI said
        if (raw === 'queued') continue;
        // the setup command at work (D135), or what the AI is at (D187): a state; its result comes as a command
        // (or its service, which it tries again, D207)
        if (/^(setup|doing|retry) \{/.test(raw)) continue;
        if (raw.startsWith('pages [') || raw.startsWith('denied [')) {
          try {
            const list = JSON.parse(raw.slice(raw.indexOf('[')));
            if (raw.startsWith('denied')) denied.push(...list);
            else
              for (const { gone, ...p } of list)
                if (gone) lost.add(pageKey(p.url));
                else pages.set(pageKey(p.url), p);
          } catch {
            /* not ours */
          }
          continue;
        }
        if (raw.startsWith('image ') || OF_HELPER.test(raw)) continue;
        if (raw.startsWith('tool {')) {
          try {
            tools.push(JSON.parse(raw.slice(5)));
          } catch {
            /* not ours */
          }
          continue;
        }
        if (raw.startsWith('todos [')) {
          try {
            todos = JSON.parse(raw.slice(6));
          } catch {
            /* not ours */
          }
          continue;
        }
        if (/^context \d+$/.test(raw)) {
          context = Number(raw.slice(8));
          continue;
        }
        if (raw.startsWith('usage {')) {
          try {
            usage = JSON.parse(raw.slice(6));
          } catch {
            /* not ours */
          }
          continue;
        }
        // the name it gives the conversation, and memory lines, are saved, not shown as part of the answer
        const { notes, all, rest } = memoryLines(titleIn(raw).rest);
        memory.push(...notes);
        proposed.push(...all);
        // and so is the choice it ends with; one said before more work is no longer the question
        const asked = nextIn(rest);
        next = asked.next;
        // what a chat would need a project for (D198)
        const l = asked.rest.replace(NEEDS, (_, why: string) => ((needs = why.trim().slice(0, 300)), '')).trim();
        if (!l) continue;
        if (TOOL.test(l) || l.startsWith('$ ')) actions.push(l);
        else said.push(l);
      }
      const helpers = keptHelpers(lines);
      // what it opened, and what it only found and links to: a list of all it found would say nothing
      const opened = actions.flatMap((a) => (/^WebFetch (https?:\S+)/.exec(a)?.[1] ? [a.slice(9).trim()] : []));
      const linked = (said.join('\n').match(/https?:\/\/[^\s<>"'\]]+/g) ?? []).map(wholeAddress);
      const seen = new Set<string>();
      const sources = [...opened, ...linked.filter((u) => pages.has(pageKey(u)))].flatMap((url) => {
        const key = pageKey(url);
        if (seen.has(key) || (lost.has(key) && !pages.has(key))) return [];
        seen.add(key);
        return [pages.get(key) ?? { url }];
      });
      return {
        said,
        actions: actions.slice(-MAX_ACTIONS),
        ...(usage ? { usage: { ...usage, ...(context !== undefined ? { context } : {}) } } : {}),
        ...(sources.length ? { sources: sources.slice(0, MAX_SOURCES) } : {}),
        ...(denied.length ? { denied: denied.slice(0, 10) } : {}),
        ...(memory.length ? { memory } : {}),
        ...(proposed.length ? { proposed } : {}),
        ...(needs ? { needs } : {}),
        ...(next ? { next } : {}),
        ...(todos ? { todos } : {}),
        ...(tools.length ? { tools: tools.slice(-20) } : {}),
        ...(helpers.length ? { helpers } : {}),
      };
    },
  };
}
export type Conversations = ReturnType<typeof createConversations>;

/** The line of a chat's answer that asks for a project (D198). */
const MAX_SOURCES = 40;
/** An address found among words, without what ends the sentence or closes the brackets around it. */
const wholeAddress = (url: string) => {
  let u = url.replace(/[.,;:!?*_]+$/, '');
  while (u.endsWith(')') && u.split(')').length > u.split('(').length) u = u.slice(0, -1).replace(/[.,;:!?*_]+$/, '');
  return u;
};
/** A page's address as compared: what only follows visits, or shows a place in it, makes no other page (D207). */
export const pageKey = (url: string): string => {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`;
  } catch {
    return url;
  }
};
const NEEDS = /^[ \t>*_`-]*NEEDS PROJECT[*_`]*:[*_`\s]*(.+?)[*_`]*$/m;

/** A tool line of the activity (ai.ts): Claude Code's "<Tool> <arg>", Codex's "<kind> <path>". */
export const TOOL =
  /^(Read|Edit|MultiEdit|Write|Glob|Grep|LS|WebSearch|WebFetch|TodoWrite|Task|NotebookEdit|ToolSearch|Skill|ExitPlanMode|Bash|MCP|add|update|delete|edit)(?: .*)?$/;

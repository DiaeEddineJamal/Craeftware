/*
 * Optional AI (BRIEF §6, DECISIONS.md D65–D69): Claude Code or the Codex CLI, when installed and
 * signed in on this machine, run headless on the user's own subscription (Craeftware never asks for
 * or sees a key). A run works in a throwaway copy of the project; its changes come back with their
 * diff, and only the files the code tab may write are applied, after the user approves.
 */
import { atLeast, type Choice, claudeHome, codexImagesDir, noteClaudeVersion, WEB_RULE } from './harness.js';
import { aiEnvironment } from './forge-env.js';
import { type ForgeGlobal, idleLimitFor, maxRunsFor, withHomes } from './forge-settings.js';
import { hash, MEMORY_RULE } from './memory.js';
import { claudeMcp, codexMcp, type Connector } from './connectors.js';
import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createAwake } from './awake.js';
import { isSecretFile, plainPaths } from './mentions.js';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { WAIT_PERSON } from './bridge.js';
import { inside, isReadOnly } from './files.js';
import type { Log } from './jobs.js';
import type { AppliedFile } from './commit.js';
import { AUDIT_SCHEMA, findingsIn, type Finding } from './audit.js';
import { TOOL } from './conversations.js';
import { onlyReads } from './allowed.js';
import { codexLive, isInside, LIVE_FROM, liveArgs } from './codex-live.js';
import { claudeHelpers, codexHelpers, HANDBACK, OF_HELPER, ofHelper } from './helpers.js';
import { alive, runCommand, stopOrphan } from './commands.js';
import { printed } from './runner.js';
import { dropSaved, keepLast, readSaved, replaceFile } from './replace.js';

export const CLIS = ['claude', 'codex'] as const;
export type CliName = (typeof CLIS)[number];
export type CliInfo = {
  name: CliName;
  label: string;
  version: string;
  signedIn: boolean;
  method: string | null;
  /** When its sign-in ends (D207), when it says so. */
  expiresAt?: string;
  /** Too old for Auto from 16 February 2027 (Anthropic's changelog): before 2.1.345. */
  oldForAuto?: true;
};

export type Change = {
  /** The file did not exist when the copy was made: Apply adds it (D129). */
  isNew?: boolean;
  path: string;
  kind: 'added' | 'changed' | 'deleted';
  /** Whether Apply may write it (the code tab's rules); else why not. */
  allowed: boolean;
  reason?: 'file_core' | 'file_forbidden' | 'file_new_outside_custom' | 'file_delete' | 'file_link';
  diff: string;
};

/** What an Apply keeps to be undone (D129) and committed (D148). */
type UndoFile = {
  path: string;
  existed: boolean;
  hash: string;
  /** What its commit starts from, when an uncommitted Apply had written it already: a file of its own, or none. */
  base?: 'own' | 'none';
  /** Deleted by it (D206), with the file's mode where there is one. */
  removed?: true;
  mode?: number;
};
type UndoRecord = { root: string; at: string; files: UndoFile[]; slots: string[]; also?: string[] };

const isThere = (at: string) => !!fs.lstatSync(at, { throwIfNoEntry: false });
/** A file's bytes; null when there is none, or something else is there. */
const readAt = (at: string): Buffer | null =>
  fs.statSync(at, { throwIfNoEntry: false })?.isFile() ? fs.readFileSync(at) : null;
/** Puts a file at a place, or takes it away (null) with the folders it leaves empty, as git does. */
function putAt(root: string, at: string, bytes: Buffer | null, mode?: number) {
  if (bytes) {
    fs.mkdirSync(path.dirname(at), { recursive: true });
    return fs.writeFileSync(at, bytes, mode === undefined ? undefined : { mode });
  }
  fs.rmSync(at, { force: true });
  const top = path.resolve(root);
  for (let d = path.dirname(at); d.startsWith(top + path.sep); d = path.dirname(d))
    try {
      fs.rmdirSync(d);
    } catch {
      break; // not empty
    }
}

export class AiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** More for the page: the files in conflict at Apply or Undo, for example. */
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/** Codex's live protocol did not start: nothing was asked yet (D208). */
class Unready extends Error {}
/** How long before it is tried again. */
const LIVE_LATER = 60 * 60_000;

/** A text with \n line ends: git may have given the copy others (core.autocrlf). A binary file as it is. */
const lf = (b: Buffer) => (b.includes(0) ? b : Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1'));
const endings = (b: Buffer): 'crlf' | 'lf' | 'mixed' | null => {
  const all = b.includes(0) ? null : b.toString('latin1').match(/\r?\n/g);
  if (!all) return null;
  const crlf = all.filter((x) => x.length === 2).length;
  return crlf === all.length ? 'crlf' : crlf ? 'mixed' : 'lf';
};
/** A text with the line ends of another. */
const likeEndings = (b: Buffer, other: Buffer): Buffer => {
  const wanted = endings(other);
  if (b.includes(0) || (wanted !== 'crlf' && wanted !== 'lf')) return b;
  return wanted === 'lf' ? lf(b) : Buffer.from(lf(b).toString('latin1').replace(/\n/g, '\r\n'), 'latin1');
};

const SKIP = new Set(['node_modules', 'dist', '.git', 'uploads']);
/** The most characters in a message (D152); the page's box stops there too (Paste.tsx). */
export const MAX_PROMPT = 20_000;
/** The most in what goes before it: the code of notes on a diff (D150), what was picked on a page (D124). */
export const MAX_NOTE = 100_000;
/** What an AI says in one go, at most. */
const MAX_SAID = 40_000;
/** Between two pieces of the words being written, in ms (D149). */
const LIVE_EVERY = 60;
/**
 * A run is stopped after this long with no word from the CLI (D129), not after a fixed time: an ultracode
 * run can work well past ten minutes. Its work so far is kept. The hard limit only catches a runaway.
 */
const IDLE_LIMIT = 15 * 60_000;
/** How long an answer that is finished waits for a command left in the background (D187), and how often it looks. */
const LEFT_LIMIT = 2 * 60_000;
const LEFT_EVERY = 1000;
/**
 * A message sent while Claude Code works is often taken into the answer under way, which then is the only one; one it
 * answers apart begins at once. Silence for this long after an answer: nothing more is coming.
 */
const FOLDED = 3000;
/** How often the files of Codex's helpers are read for what is new (D195). */
const LOOK_EVERY = 1500;
/** The end of a command's output that goes with its line; the whole of it is kept apart when it is longer (D195). */
const SHOWN = 6000;
/** The longest another AI reads the changes (D189). */
const AUDIT_LIMIT = 15 * 60_000;
/** The longest a conversation takes to be summed up (D202). */
const SUMMARY_LIMIT = 10 * 60_000;
const HARD_LIMIT = 4 * 60 * 60_000;
/** A run at work touches its record this often (D138), so another platform on the same home leaves it alone. */
const HEARTBEAT = 20_000;

/** The rules every run gets first: Codex doesn't read CLAUDE.md, and both get them the same way. */
export const RULES = `You are changing a Craeftware client project. Its CLAUDE.md applies, except that it says never to edit core/: here the person allows it when the request needs it (these rules win where the two differ).
- You may change any part of the project: custom/ (hooks in custom/hooks.ts, routes in custom/routes.ts, modules in custom/modules/; core/HOOKS.md explains them), the backend, and core/ when the request needs it. Prefer custom/ when it can do the job, and say plainly when you change core/: a Craeftware upgrade replaces core/, and the project's core check (its commit hook and CI) refuses the change until then.
- The back office ships as a built package in core/vendor (no source in this project): change its look and texts through the site's settings in custom/, and say so when a request needs its source.
- You may create new parts, such as a public front end, in their own folder.
- A new back-office module (a collection with its own screen) is a file custom/modules/<key>.module.json in the format the module builder writes (the ModuleSpec type, copied for you into .atelier/modules.d.ts); Cræftware adds it to custom/modules/index.ts when it is applied.
- Every user-facing text has French, English and Arabic versions.
- Only edit files; don't run commands.
- When asked for an image, generate it but do not write it into the project: the person sees it in the conversation and saves it where they want. Put an image in the project only when they ask you to.
${MEMORY_RULE}
`;

/**
 * The rules for a project from scratch (D126): any folder, with no Craeftware template, so nothing about
 * core/, custom/ or the three languages; the folder's own CLAUDE.md or AGENTS.md decides.
 */
export const SCRATCH_RULES = `You are working on the project in this folder. Follow its own instructions (CLAUDE.md, AGENTS.md) when it has them.
- You may change any file in the project and create new ones.
- Only edit files; don't run commands.
- When asked for an image, generate it but do not write it into the project: the person sees it in the conversation and saves it where they want. Put an image in the project only when they ask you to.
${MEMORY_RULE}
`;

/**
 * Extra folders a project from scratch leaves out of the working copy (D126): environments and builds,
 * even when its .gitignore forgets them. Its .gitignore is followed too, in a worktree and in a copy (D135).
 */
const SCRATCH_SKIP = new Set(['.venv', 'venv', '__pycache__', 'target', '.next', 'build', '.turbo', '.cache']);

/** Whether a folder is a Craeftware template project (its manifest), as isReadOnly decides it. */
const isTemplate = (root: string) => fs.existsSync(path.join(root, 'core', 'manifest.json'));

/** With commands allowed (D115), the rule against running them gives way to one that keeps them in the copy. */
export const rulesFor = (commands = false, template = true) => {
  const rules = template ? RULES : SCRATCH_RULES;
  return commands
    ? rules.replace(
        "- Only edit files; don't run commands.\n",
        "- You may run commands (tests, builds, the project's scripts) in this folder only; never outside it, never anything that deploys or publishes.\n",
      )
    : rules;
};

/**
 * A skill picked with / (D115): Claude Code runs a message that starts with /name as that skill;
 * Codex is told to use it by name.
 */
export const withSkill = (cli: CliName, skill: string | undefined, prompt: string) =>
  !skill
    ? prompt
    : cli === 'claude'
      ? `/${skill}\n\n${prompt}`
      : `Use the ${skill} skill for this request.\n\n${prompt}`;

/**
 * The person's claude.ai connectors (D116): those switched on for this conversation, and the others to keep off;
 * `off`: the servers of Claude Code's own settings, by name.
 */
type Account = { use: string[]; others: string[]; off?: string[] };

/** What a chat gives its AI beyond its message (D198). */
export type ChatRun = {
  rules: string;
  /** Nothing of it is kept by the CLI. */
  private: boolean;
  /** The way to the person's other chats, when it may look there. */
  past?: { url: string; token: string; conversation: string };
  /** The way to ask the person, with buttons, and wait (D207): the browser's server, with that tool alone. */
  ask?: { url: string; token: string; projectId: string; conversation: string };
};

/**
 * Images Codex generated during a run: shown in the conversation, saved only when asked (D116). It keeps them in a
 * folder for each of its threads: only this run's own, and its helpers', are looked in (D202). Another conversation's
 * at the same time, a private one's too, are not this one's.
 */
function codexImagesSince(since: number, env: NodeJS.ProcessEnv, threads: Iterable<string>): string[] {
  const found: string[] = [];
  const walk = (d: string, left: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const f = path.join(d, e.name);
      if (e.isDirectory() && left > 0) walk(f, left - 1);
      else if (e.isFile() && /\.(png|jpe?g|webp|gif)$/i.test(e.name) && fs.statSync(f).mtimeMs >= since) found.push(f);
    }
  };
  for (const id of threads) walk(path.join(codexImagesDir(env), id), 1);
  return found;
}

/** Claude's commands are asked of the person unless allowed (D204): said, so that it asks for little and simply. */
const ASKED_RULE =
  "- A command the person has not allowed yet is shown to them first, and waits for their answer. Prefer the project's own scripts, run one plain command at a time (no redirection, no substitution), and do not ask for what you can do with your file tools. If one is refused, go on without it and say so.\n";

/** Both AIs work in a copy whose git belongs to the project (D184): the pull is Sinopis's to do, in one call. */
const PULL_RULE =
  'To pull or get the latest version, call project_pull at once: it knows the branch and says what came, so there is nothing to check or ask before or after. Git in this folder only reads (no pull, fetch, commit or push; the person commits and opens pull requests from Sinopis).\n\n';

/**
 * What Codex's sandbox refuses its commands (D184). Without this it tried for minutes, a call at a time, to
 * install and serve a project it could do neither with.
 */
export const SANDBOX_RULE = (network: boolean) =>
  `Your commands run in a sandbox: ${network ? '' : 'no network, '}no writing outside this folder, and programs they start cannot start others (npm install, bundlers and dev servers fail). When one is refused, do not look for a way around it: use the project_ tools, or say in one line what the person has to do.\n\n`;

/**
 * What a line of Claude Code says of the commands it left in the background (D187): the file one writes to, told in
 * its result, and the tasks that go on, by their ids.
 */
export function leftIn(line: string): { file?: { id: string; path: string }; tasks?: string[] } | null {
  if (line.includes('"background_tasks_changed"')) {
    const e = JSON.parse(line);
    if (e.subtype === 'background_tasks_changed' && Array.isArray(e.tasks))
      return { tasks: e.tasks.map((x: any) => String(x?.task_id)) };
  }
  if (line.includes('"tool_result"') && line.includes('written to: ')) {
    const e = JSON.parse(line);
    for (const c of Array.isArray(e.message?.content) ? e.message.content : []) {
      const text = Array.isArray(c?.content) ? c.content.map((x: any) => x?.text ?? '').join('\n') : String(c?.content);
      const m = /with ID: (\w+)\b[\s\S]*?written to: (.+?\.output)\b/.exec(text);
      if (c?.type === 'tool_result' && m) return { file: { id: m[1]!, path: m[2]! } };
    }
  }
  return null;
}
/** The end of a file, '' when it cannot be read. */
function tailOf(file: string): string {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const { size } = fs.fstatSync(fd);
      const b = Buffer.alloc(Math.min(size, 16_000));
      fs.readSync(fd, b, 0, b.length, size - b.length);
      return b.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

/** A turn ends with the answer (D187): neither a server nor a test left behind goes on after it. */
const LEFT_RULE =
  'What you leave running in the background ends with your answer: wait for a command whose result you need.\n';

/** The rule that tells both CLIs about Sinopis's browser (D116). */
export const BROWSER_RULE =
  "When something is unclear or a choice is the person's, ask them with the ask_person tool and wait for the answer, instead of guessing. A password, key or token goes through the ask_secret tool, never through the conversation. You can use Sinopis's browser, which the person sees beside the conversation, with the atelier-browser tools: browser_open (\"backoffice\" for the project's back office, or a local address) opens a page and reads it, browser_screenshot shows it, then the others to act, check widths and dark mode, wait, and read errors. The project runs what is applied, not your copy: to see your own work, project_try runs your copy and opens it, which takes a minute or more. When you changed how a page looks or behaves, look at it that way before you say it is done, at a phone's width too, and correct what you see wrong.\n" +
  LEFT_RULE +
  PULL_RULE;

/**
 * The same rule for a project from scratch (D126): it has no back office, only local addresses. The
 * person's dev server can be started from Sinopis once its dev command is set (D135).
 */
export const BROWSER_RULE_SCRATCH =
  "When something is unclear or a choice is the person's, ask them with the ask_person tool and wait for the answer, instead of guessing. A password, key or token goes through the ask_secret tool, never through the conversation. You can use Sinopis's browser, which the person sees beside the conversation, with the atelier-browser tools: browser_open with a local address opens a page and reads it, browser_screenshot shows it, then the others to act, check widths and dark mode, wait, and read errors. This project has no back office. To run the project or show it, call project_run at once: do not start its server or install its packages for that. It runs the project as applied, not your copy: to see your own work, project_try runs your copy and opens it. When you changed how a page looks or behaves, look at it that way before you say it is done, at a phone's width too, and correct what you see wrong.\n" +
  LEFT_RULE +
  PULL_RULE;

/** A project from scratch with its dev server set (D135): where it runs, and that opening it starts it. */
export const devRule = (dev: { command: string; url: string }) =>
  `The project's dev server is \`${dev.command}\`, at ${dev.url}.\n\n`;

/** The project's checks (D135): run them in the copy when commands are allowed, else the person runs them. */
export const checksRule = (command: string, commands: boolean) =>
  commands
    ? `The project's checks: \`${command}\`. Run them in this folder before you finish when your change can affect them, and say how they went.\n\n`
    : `The project's checks: \`${command}\`. You cannot run commands here: the person runs them from the review before applying.\n\n`;

/** How long a setup command may take in a new working copy (D135); CRAEFTWARE_SETUP_MS changes it (tests). */
export const SETUP_LIMIT = 10 * 60_000;

/** A setup command that failed or ran out of time (D135): its copy is kept for the person to look at. */
const SETUP_FAILED = ['ai_setup_failed', 'ai_setup_timeout'];

/** A path as a gitignore pattern anchored at the top of the copy, its special characters escaped. */
const anchored = (p: string) => `/${p.replace(/[\\*?[\]]/g, '\\$&').replace(/ $/, '\\ ')}`;

/** The atelier-browser MCP server, as a connector both CLIs start like the person's own (D116). */
function browserConnector(
  b: { url: string; token: string; projectId: string; conversation?: string },
  cli: CliName,
  /** Its question tool alone, for a chat. */
  only?: 'ask',
): Connector {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const script = ['browser-mcp.js', 'browser-mcp.ts'].map((f) => path.join(here, f)).find((f) => fs.existsSync(f))!;
  return {
    name: 'atelier-browser',
    kind: 'stdio',
    command: 'node',
    args: [script],
    env: {
      FK_URL: b.url,
      FK_TOKEN: b.token,
      FK_PROJECT: b.projectId,
      FK_AGENT: cli,
      ...(b.conversation ? { FK_CONVERSATION: b.conversation } : {}),
      ...(only ? { FK_TOOLS: only } : {}),
    },
    enabled: true,
    // a little over the time the person has to answer
    waits: WAIT_PERSON / 1000 + 60,
  };
}

/** The past-chats server (D198), as a connector. */
function pastConnector(p: NonNullable<ChatRun['past']>): Connector {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const script = ['chats-mcp.js', 'chats-mcp.ts'].map((f) => path.join(here, f)).find((f) => fs.existsSync(f))!;
  return {
    ...{ name: 'past-chats', kind: 'stdio', command: 'node', args: [script], enabled: true },
    env: { FK_URL: p.url, FK_TOKEN: p.token, FK_CONVERSATION: p.conversation },
  };
}

/**
 * Files attached to a message, in the copy's .atelier/ (kept out of its changes by git's exclude): the
 * line that tells the AI about them, and the images' paths for Codex's -i (D116).
 */
/** Pictures go on Codex's command line, which Windows keeps short: past these, it has their names only. */
const PICTURES = 20;
function attachFiles(copy: string, files: { path: string; name: string; image: boolean }[]) {
  if (!files.length) return { text: '', images: [] as string[] };
  const names = putFiles(copy, files);
  const images = names.filter((_, i) => files[i]!.image);
  const rest = images.length > PICTURES ? ` If pictures come with this message, only the first ${PICTURES} do.` : '';
  return {
    text: `The person attached these files to the request (read them): ${names.join(', ')}.${rest}\n\n`,
    images: images.slice(0, PICTURES),
  };
}

/** The copy's .atelier/, kept out of its changes. */
function ownFolder(copy: string): string {
  const dir = path.join(copy, '.atelier');
  // a link there would have files written and removed where it leads
  const is = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (is && !is.isDirectory()) fs.unlinkSync(dir);
  fs.mkdirSync(dir, { recursive: true });
  const exclude = path.join(copy, '.git', 'info', 'exclude');
  try {
    if (!/^\.atelier\/$/m.test(fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : ''))
      fs.appendFileSync(exclude, '\n.atelier/\n');
  } catch {
    /* not a git copy: nothing to keep out */
  }
  return dir;
}

/** A pull request's clashes (D183), at their own paths in a fresh .atelier/merge/. */
function putMerge(copy: string, files: { path: string; text: Buffer }[]) {
  const dir = path.join(ownFolder(copy), 'merge');
  fs.rmSync(dir, { recursive: true, force: true });
  for (const f of files) {
    const to = path.join(dir, inside(dir, f.path));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, f.text);
  }
}

/** Copies files in the copy's .atelier/; their paths there. */
function putFiles(copy: string, files: { path: string; name: string }[]): string[] {
  const dir = ownFolder(copy);
  return files.map((f) => {
    // two files of the same name (every pasted image is image.png) are both kept (D140)
    const bytes = fs.readFileSync(f.path);
    const at = (name: string) => path.join(dir, name);
    let name = f.name;
    for (let n = 2; fs.existsSync(at(name)) && !fs.readFileSync(at(name)).equals(bytes); n++) name = `${n}-${f.name}`;
    fs.writeFileSync(at(name), bytes);
    return `.atelier/${name}`;
  });
}

/** A file from earlier in the conversation (D175): who it came from, and whether this AI's session knows of it. */
export type SharedFile = { path: string; name: string; from: string; told: boolean };

/** Those files, in the copy whatever happened to it since, and the words that tell of all or only the new ones. */
function shareFiles(copy: string, files: SharedFile[]) {
  const names = files.length ? putFiles(copy, files) : [];
  return (all: boolean) => {
    const lines = files.flatMap((f, i) => (all || !f.told ? [`- ${names[i]} (${f.from})`] : []));
    return lines.length
      ? `Files from earlier in this conversation, in your folder. When the request is about one, open it and look at it (images included) before you answer:\n${lines.join('\n')}\n\n`
      : '';
  };
}

/** The ModuleSpec type file (D129): the project's own install, or else the platform's, found up from here. */
function moduleTypes(root: string): string | null {
  const at = (dir: string) => path.join(dir, 'node_modules', '@craeftware', 'schema', 'dist', 'modules.d.ts');
  if (fs.existsSync(at(root))) return at(root);
  for (let dir = path.dirname(fileURLToPath(import.meta.url)); ; dir = path.dirname(dir)) {
    if (fs.existsSync(at(dir))) return at(dir);
    if (path.dirname(dir) === dir) return null;
  }
}

type Exec = { file: string; shell: boolean };

/**
 * A CLI's own session, to resume (D141): its id, the working copy and folder it last worked in, the rules
 * it was given (a hash; empty once the CLI compacted them away), and what it had used by then.
 */
export type SessionState = { id: string; run: string; folder: string; rules: string; totals?: Totals };
/** A copy's files at one moment (D190), and those it started from: two git trees, there as long as the copy is. */
export type CopyState = { run: string; tree: string; base: string };
/** What a whole session has used, as the CLIs report it on resume: a turn's own use is the difference. */
type Totals = { input?: number; output?: number; cost?: number; models?: Record<string, number> };

/** Said when the copy is not the one the session worked in: what it read may have changed. */
const FRESH_COPY =
  'This folder is now a fresh copy of the project as it is at present: read a file again before you change it.\n\n';

/** A folder as Claude Code's permission rules name one: `//c/Users/…` on Windows, `//home/…` elsewhere. */
const ruleFor = (dir: string) => {
  const p = dir.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);
  return `Read(/${p}/**)`;
};
/** Leave to read the person's skills (D202): each where it really is, as an installed one is often a link. */
function skillFiles(home: string): string[] {
  const at = path.join(home, 'skills');
  let names: string[] = [];
  try {
    names = fs.readdirSync(at);
  } catch {
    // none
  }
  const linkedTo = names.flatMap((n) => {
    try {
      const real = fs.realpathSync(path.join(at, n));
      return real !== path.join(at, n) && fs.existsSync(path.join(real, 'SKILL.md')) ? [real] : [];
    } catch {
      return [];
    }
  });
  return [at, path.join(home, 'plugins'), ...linkedTo].map(ruleFor);
}

/** The words of an answer in a CLI's line: Claude Code's text, Codex's message; null in any other line. */
function answerIn(line: string): string | null {
  if (!/"type":"(assistant|agent_message)"/.test(line)) return null;
  const e = JSON.parse(line);
  if (e.type === 'item.completed' && e.item?.type === 'agent_message') return String(e.item.text ?? '').trim() || null;
  if (e.type !== 'assistant' || e.parent_tool_use_id || !Array.isArray(e.message?.content)) return null;
  const text = e.message.content.flatMap((c: { type: string; text?: string }) =>
    c.type === 'text' ? [c.text ?? ''] : [],
  );
  return text.join('\n\n').trim() || null;
}

/** The session a CLI says it started or resumed: Claude Code's init, Codex's thread. */
function sessionIn(line: string): string | null {
  if (!/"init"|"thread\.started"/.test(line)) return null;
  try {
    const e = JSON.parse(line);
    const id =
      e.type === 'thread.started' ? e.thread_id : e.type === 'system' && e.subtype === 'init' ? e.session_id : null;
    return typeof id === 'string' && /^[\w-]{1,80}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * What Codex's own session file says of its last call (D141): the context it really filled, which
 * `turn.completed` does not (it adds every call up), and whether it compacted the conversation since.
 */
function codexSession(env: NodeJS.ProcessEnv, id: string, since: number): { context?: number; compacted: boolean } {
  const root = path.join(env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
  try {
    const name = (fs.readdirSync(root, { recursive: true }) as string[]).find((f) => f.endsWith(`${id}.jsonl`));
    if (!name) return { compacted: false };
    let context: number | undefined;
    let compacted = false;
    for (const l of fs.readFileSync(path.join(root, name), 'utf8').split('\n')) {
      if (l.includes('"token_count"')) context = JSON.parse(l).payload?.info?.last_token_usage?.input_tokens ?? context;
      else if (l.includes('"compacted"')) compacted ||= Date.parse(JSON.parse(l).timestamp) >= since;
    }
    return { context, compacted };
  } catch {
    return { compacted: false };
  }
}

type Limits = { at: number; windows: { name: string; used: number; resetsAt: number | null }[] };
const limits: { claude?: Limits } = {};

/**
 * Why a CLI failed, from its own sentence about it (D205), never from what the AI says: an answer may discuss an error.
 * An unknown sentence is kept as it is, to be shown. The order matters: Codex wraps every cause in "stream disconnected".
 */
const CAUSES: [code: string, said: RegExp][] = [
  [
    'ai_signed_out',
    /authentication_failed|not logged in|please run \/login|invalid api key|(?:log|sign) in again|oauth token|(?:status:?|http|api error:?) ?401\b/i,
  ],
  ['ai_too_long', /prompt is too long|ran out of room in the model|context window (?:was |is )?exceeded/i],
  ['ai_model', /issue with the selected model|model\b.{0,60}\b(?:not found|not supported|does not exist)/i],
  [
    'ai_overloaded',
    /overloaded|at capacity|high demand|(?:status:?|http|api error:?|repeated) ?(?:429|5\d\d)\b|too many requests/i,
  ],
  [
    'ai_offline',
    /unable to connect|connection refused|routing discovery failed|internet connection|waiting for network|stream disconnected|connection error|error sending request|request timed out|fetch failed|socket hang up|\bE(?:NOTFOUND|CONN\w+|TIMEDOUT|AI_AGAIN)\b/i,
  ],
];
export function failureIn(sentence: unknown): AiError {
  const said = String(sentence ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  const code = CAUSES.find(([, re]) => re.test(said))?.[0] ?? 'ai_failed';
  return new AiError(502, code, said ? { said } : {});
}

/** Whether Codex ended its turn: an error it said before that was a passing one (D205). */
const turnDone = (line: string) => {
  if (!line.includes('turn.completed')) return false;
  try {
    return JSON.parse(line).type === 'turn.completed';
  } catch {
    return false;
  }
};

/**
 * A diff of several files, cut in one piece a file. A line of a file never begins this way: it has a space, + or -
 * before it. Cut on \n alone, as `^` would also match after the lone \r some files have.
 */
const byFile = (diff: string) =>
  diff
    ? diff.split('\ndiff --git ').map((p, i, all) => (i ? 'diff --git ' : '') + p + (i < all.length - 1 ? '\n' : ''))
    : [];

/** What one run changed (D158): counted, and the diff itself. */
export type TurnDiff = { files: number; added: number; removed: number; diff: string };

/** The limit a run stopped on (D154), and when it lets work go on, when the CLI said so. */
export type LimitHit = { name: string; resetsAt: number | null };

/**
 * Whether a line of a CLI's output says its usage limit is reached (D154). Claude Code sends an event naming
 * the limit, then fails; Codex fails with a sentence, and its session file has the figures. A refused limit
 * is no failure by itself (paid extra usage may carry on), so this only explains a run that failed.
 */
export function limitIn(line: string, known: () => Limits | undefined): LimitHit | null {
  if (!/limit/i.test(line)) return null;
  let e: any;
  try {
    e = JSON.parse(line);
  } catch {
    return null;
  }
  const info = e.type === 'rate_limit_event' ? e.rate_limit_info : null;
  if (info?.status === 'rejected')
    return {
      name: String(info.rateLimitType ?? 'other'),
      resetsAt: typeof info.resetsAt === 'number' ? info.resetsAt * 1000 : null,
    };
  const said =
    e.type === 'result' && e.is_error
      ? e.result
      : e.type === 'turn.failed'
        ? e.error?.message
        : e.type === 'error'
          ? e.message
          : '';
  if (!/(hit|reached|exceeded) your [\w\s-]{0,30}limit|usage limit (has been )?reached/i.test(String(said ?? '')))
    return null;
  // the full window, the last to open again when both are
  const full = (known()?.windows ?? [])
    .filter((w) => w.used >= 0.99 && (w.resetsAt ?? 0) > Date.now())
    .sort((a, b) => b.resetsAt! - a.resetsAt!)[0];
  return { name: full?.name ?? 'other', resetsAt: full?.resetsAt ?? null };
}

/** Codex's usage limits, from the newest of its session files that has them (it reports them there, D116). */
function codexLimits(env: NodeJS.ProcessEnv): Limits | undefined {
  const root = path.join(env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
  const files: { f: string; t: number }[] = [];
  const walk = (d: string, left: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && left > 0) walk(p, left - 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) files.push({ f: p, t: fs.statSync(p).mtimeMs });
    }
  };
  walk(root, 3);
  for (const { f, t } of files.sort((a, b) => b.t - a.t).slice(0, 5)) {
    const text = fs.readFileSync(f, 'utf8');
    const i = text.lastIndexOf('"rate_limits":');
    if (i < 0) continue;
    const line = text.slice(
      text.lastIndexOf('\n', i) + 1,
      text.indexOf('\n', i) < 0 ? undefined : text.indexOf('\n', i),
    );
    try {
      const find = (o: any): any =>
        o && typeof o === 'object' ? (o.rate_limits ?? Object.values(o).map(find).find(Boolean)) : undefined;
      const r = find(JSON.parse(line));
      if (!r) continue;
      const w = (x: any, name: string) =>
        x ? [{ name, used: (x.used_percent ?? 0) / 100, resetsAt: x.resets_at ? x.resets_at * 1000 : null }] : [];
      return { at: t, windows: [...w(r.primary, 'five_hour'), ...w(r.secondary, 'seven_day')] };
    } catch {
      continue;
    }
  }
  return undefined;
}

/**
 * `settings`: Sinopis's global settings (D134), read live: the programs' paths, their data folders, Codex's
 * own configuration, the inactivity limit and the runs at once.
 */
export function createAi(
  env: NodeJS.ProcessEnv = process.env,
  homeDir?: string,
  settings: () => ForgeGlobal = () => ({}),
) {
  /** The CLIs' environment now: their data folders from the settings, when set. */
  const envNow = () => withHomes(env, settings());
  // Claude Code's limits are kept on disk too, so every conversation of every project, and the next start,
  // see the same figures (D116)
  const limitsFile = homeDir ? path.join(homeDir, 'limits.json') : undefined;
  if (limitsFile && !limits.claude) {
    try {
      limits.claude = JSON.parse(fs.readFileSync(limitsFile, 'utf8')).claude;
    } catch {
      // none saved yet
    }
  }
  const saveLimits = () => {
    if (!limitsFile) return;
    try {
      fs.mkdirSync(path.dirname(limitsFile), { recursive: true });
      fs.writeFileSync(limitsFile, JSON.stringify({ claude: limits.claude }));
    } catch {
      // the figures stay in memory
    }
  };
  const win = process.platform === 'win32';

  /** The program set in Sinopis's settings (D134), as spawn needs it (a .cmd shim needs a shell on Windows). */
  const execOf = (file: string): Exec => ({ file, shell: win && /\.(cmd|bat)$/i.test(file) });
  /** The executable for a CLI: the program set in the settings, else the one on PATH. */
  function which(cmd: string): Exec | null {
    const set = cmd === 'claude' ? settings().claudePath : cmd === 'codex' ? settings().codexPath : undefined;
    if (set) return fs.existsSync(set) ? execOf(set) : null;
    return onPath(cmd);
  }
  /** The executable for a command on PATH. */
  function onPath(cmd: string): Exec | null {
    const r = win
      ? spawnSync('where', [cmd], { env, encoding: 'utf8' })
      : spawnSync('sh', ['-c', `command -v ${cmd}`], { env, encoding: 'utf8' });
    if (r.status !== 0) return null;
    const lines = (r.stdout ?? '').split(/\r?\n/).filter(Boolean);
    // the first runnable one in PATH order (on Windows an .exe or a .cmd shim, not an npm sh script)
    const file = win ? lines.find((l) => /\.(exe|cmd|bat)$/i.test(l)) : lines[0];
    return file ? execOf(file) : null;
  }

  /**
   * Run a CLI with fixed arguments (never user text: that goes on stdin). Its environment is only what it
   * needs (D136), or the platform's whole one when Sinopis's settings say so; then `extra`: a project's
   * variables and what Sinopis gives it (its connectors' secrets, the browser's address).
   */
  /** The platform is closing: nothing starts any more (D202). */
  let closing = false;
  /** Until when Codex is run the older way: its live protocol did not start here (D208). */
  let liveAgain = 0;
  function start(exec: Exec, args: string[], cwd?: string, extra: Record<string, string> = {}): ChildProcess {
    if (closing) throw new AiError(499, 'ai_stopped');
    const e = { ...aiEnvironment(envNow(), settings().wholeEnv === true), ...extra };
    // through a shell, an argument with spaces (a folder under a name with a space) or an empty one is quoted
    const quoted = args.map((a) => ((!a || /\s/.test(a)) && !/"/.test(a) ? `"${a}"` : a));
    return exec.shell
      ? spawn(`"${exec.file}"`, quoted, { cwd, env: e, shell: true, windowsHide: true })
      : spawn(exec.file, args, { cwd, env: e, windowsHide: true });
  }

  function quick(exec: Exec, args: string[]): Promise<{ code: number | null; out: string }> {
    return new Promise((resolve) => {
      let child: ChildProcess;
      try {
        child = start(exec, args);
      } catch {
        // not a program at all (a file set in Sinopis's settings, D134)
        return resolve({ code: -1, out: '' });
      }
      let out = '';
      child.stdout?.on('data', (d) => (out += d));
      child.stderr?.on('data', (d) => (out += d));
      child.stdin?.end();
      const timer = setTimeout(() => child.kill(), 15_000);
      child.on('error', () => resolve({ code: -1, out }));
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, out: out.trim() });
      });
    });
  }

  /** The AIs reading changes now (D189), to stop with the platform. */
  const audits = new Set<ChildProcess>();
  /** Runs a CLI's own command to its end, within five minutes, its output in the log; its exit code. */
  function followed(exec: Exec, args: string[], log: Log): Promise<number | null> {
    return new Promise((resolve) => {
      const child = start(exec, args);
      const out = (d: Buffer) =>
        d
          .toString('utf8')
          .split(/\r?\n/)
          .filter((l) => l.trim())
          .forEach((l) => log(l.trim()));
      child.stdout?.on('data', out);
      child.stderr?.on('data', out);
      child.stdin?.end();
      const timer = setTimeout(() => kill(child), 5 * 60_000);
      child.on('error', () => resolve(null));
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
  }

  async function detectOne(name: CliName): Promise<CliInfo | null> {
    const exec = which(name);
    if (!exec) return null;
    const v = await quick(exec, ['--version']);
    if (v.code !== 0) return null;
    const version = (/\d+\.\d+\.\d+\S*/.exec(v.out) ?? [v.out.split(/\s+/)[0] ?? ''])[0]!;
    if (name === 'claude') {
      noteClaudeVersion(envNow(), version);
      const s = await quick(exec, ['auth', 'status', '--json']);
      let status: { loggedIn?: boolean; authMethod?: string; loginExpiresAt?: unknown } = {};
      try {
        status = JSON.parse(s.out);
      } catch {
        /* an older CLI: not signed in, as far as we can tell */
      }
      return {
        name,
        label: 'Claude Code',
        version,
        signedIn: status.loggedIn === true,
        method: status.authMethod ?? null,
        ...(Date.parse(String(status.loginExpiresAt)) ? { expiresAt: String(status.loginExpiresAt) } : {}),
        ...(atLeast(version, '2.1.345') ? {} : { oldForAuto: true as const }),
      };
    }
    const s = await quick(exec, ['login', 'status']);
    const line = s.out.split(/\r?\n/).find((l) => /logged in/i.test(l)) ?? null;
    return {
      name,
      label: 'Codex CLI',
      version,
      signedIn: s.code === 0 && !!line && !/not logged in/i.test(line),
      method: line,
    };
  }

  let cache: { at: number; clis: CliInfo[] } | null = null;
  /** The CLIs installed here, signed in or not; cached a minute. */
  async function detect(refresh = false): Promise<CliInfo[]> {
    if (!refresh && cache && Date.now() - cache.at < 60_000) return cache.clis;
    const clis = (await Promise.all(CLIS.map(detectOne))).filter((c): c is CliInfo => !!c);
    cache = { at: Date.now(), clis };
    return clis;
  }

  type Run = {
    id: string;
    root: string;
    copy: string;
    /** A git worktree of the project (D130), or a plain copy for a folder that is not a git repository. */
    worktree?: boolean;
    child: ChildProcess | null;
    changes: Change[] | null;
    /** Stopped by the platform after a long silence (D129), not by the person. */
    stalled?: boolean;
    /** A message for the AI while it works (D116): true when it got it, false when it cannot take one now. */
    steer?: (text: string) => boolean;
    /** Stops one of its helpers (D195), while it works. */
    stopHelper?: (id: string) => boolean;
    /** Its copy being noted, just before its CLI starts (D158): a message sent meanwhile waits for it. */
    starting?: Promise<unknown>;
    /** Codex getting ready to hear (D208): a message sent meanwhile waits for it too. */
    opening?: Promise<void>;
    /**
     * What stays out of its changes (D135), a gitignore file outside the copy: the person's own global
     * excludes, the project's list, and what its setup command made.
     */
    ignore: string;
    /** Its setup command failed here: the next turn in this copy runs it again (D135). */
    setupFailed?: boolean;
    /** Made from another copy (D190), with what an AI did there: not set up yet. */
    bare?: boolean;
    /** Tracked files the setup command changed, with their content then (null: removed): not the AI's. */
    touched?: Map<string, string | null>;
    /** Stops the setup command while it runs (Stop, D135). */
    stopSetup?: () => void;
    /** Files that clashed when the copy last followed the project (D184). */
    clashed?: Set<string>;
    /** The copy as the run at work found it, a git tree (D158). */
    before?: string | null;
    /** The files as the copy was made, a git tree: what the AI adds or commits in its copy still shows as its work. */
    base?: string;
  };
  const runs = new Map<string, Run>();
  /** A run as it is kept on disk (D138), so its copy is found again after a restart. */
  type SavedRun = Pick<Run, 'id' | 'root' | 'copy' | 'worktree' | 'ignore' | 'setupFailed' | 'bare' | 'base'> & {
    touched?: [string, string | null][];
    /** At work when this was written, by this platform; `child`: its CLI, and what its command line holds. */
    working: boolean;
    pid: number;
    child?: { pid: number; mark: string; startedAt?: number };
    /** Files outside the copy that go with the run: the connectors' configuration, which holds secrets. */
    temp?: string[];
  };
  /** What is running: one run per conversation (D130), or per project for a request outside one. */
  const busy = new Set<string>();
  /**
   * Runs at once across the platform (D130): each CLI takes a few hundred megabytes, so beyond this a
   * run waits its turn rather than slowing every other one down. CRAEFTWARE_AI_MAX_RUNS changes it.
   */
  // read live (D134): a change in Sinopis's settings applies to the next run, and lets runs waiting go
  const maxRuns = () => maxRunsFor(env, settings());
  let started = 0;
  const waiting: (() => void)[] = [];
  const takeSlot = async (log: Log, halt?: AbortSignal) => {
    const stopped = () => new AiError(499, 'ai_stopped');
    if (halt?.aborted) throw stopped();
    // behind the runs already waiting, so none jumps the queue
    if (started >= maxRuns() || waiting.length) {
      log('queued');
      await new Promise<void>((go, no) => {
        waiting.push(go);
        halt?.addEventListener('abort', () => {
          const at = waiting.indexOf(go);
          if (at < 0) return;
          waiting.splice(at, 1);
          no(stopped());
        });
      });
      // its turn came at the instant it was stopped
      if (halt?.aborted) {
        giveSlot();
        throw stopped();
      }
    } else started += 1;
  };
  /** Lets the runs waiting go, as far as the cap allows. */
  const pump = () => {
    while (waiting.length && started < maxRuns()) {
      started += 1;
      waiting.shift()!();
    }
  };
  const giveSlot = () => {
    started -= 1;
    pump();
  };
  /** Keeps Windows awake while runs work (D158); CRAEFTWARE_KEEP_AWAKE=off for the tests. */
  const awake = createAwake(
    () => process.platform === 'win32' && env.CRAEFTWARE_KEEP_AWAKE !== 'off' && settings().keepAwake !== false,
  );
  /** Working copies in the platform's home (D130, D138): outside the project, never in its folder. */
  const worktreeRoot = path.join(homeDir ?? os.tmpdir(), homeDir ? 'worktrees' : 'craeftware-worktrees');
  /** What each run needs to be found again (D138), one file per run; none without a home folder (tests). */
  const runsRoot = homeDir ? path.join(homeDir, 'runs') : null;
  const recordFile = (id: string) => path.join(runsRoot!, `${id}.json`);
  const saveRun = (run: Run, extra: Pick<SavedRun, 'working' | 'child' | 'temp'>) => {
    if (!runsRoot) return;
    const { id, root, copy, worktree, ignore, setupFailed, bare, base } = run;
    const saved: SavedRun = {
      ...{ id, root, copy, worktree, ignore, setupFailed, bare, base },
      ...(run.touched ? { touched: [...run.touched] } : {}),
      pid: process.pid,
      ...extra,
    };
    fs.mkdirSync(runsRoot, { recursive: true });
    keepLast(recordFile(id));
    replaceFile(recordFile(id), JSON.stringify(saved));
  };
  const readRun = (id: string): SavedRun | null => {
    // ids also come from the page's addresses
    if (!runsRoot || !/^[0-9a-f]{16}$/.test(id)) return null;
    // one held by another program throws: its copy is there, and is not to be taken for gone (D202)
    return readSaved<SavedRun | null>(recordFile(id), null);
  };
  const recorded = (): { found: SavedRun[]; whole: boolean } => {
    let names: string[] = [];
    try {
      names = fs.readdirSync(runsRoot ?? '').filter((n) => n.endsWith('.json'));
    } catch (e) {
      return { found: [], whole: !runsRoot || (e as NodeJS.ErrnoException).code === 'ENOENT' };
    }
    let whole = true;
    const found = names.flatMap((n) => {
      try {
        return readRun(n.slice(0, -5)) ?? [];
      } catch {
        whole = false;
        return [];
      }
    });
    return { found, whole };
  };
  const savedRuns = () => recorded().found;
  /**
   * At work in another platform that shares this home folder (the desktop app beside `npm run platform`):
   * its process lives and it touched the record lately, so a process that only took its number is not it.
   */
  const elsewhere = (r: SavedRun) => {
    if (!r.working || runs.has(r.id) || r.pid === process.pid || !alive(r.pid)) return false;
    try {
      return Date.now() - fs.statSync(recordFile(r.id)).mtimeMs < 4 * HEARTBEAT;
    } catch {
      return false;
    }
  };
  /**
   * A run by its id: one of this launch, or one kept on disk from an earlier one (D138). One that was at
   * work when its platform died is settled first: its CLI stopped, its temporary files removed.
   */
  function runOf(id: string): Run | undefined {
    const here = runs.get(id);
    if (here) {
      if (here.child || here.stopSetup || fs.existsSync(here.copy)) return here;
      // its copy went, settled by another platform on the same home folder
      runs.delete(id);
      return undefined;
    }
    const r = readRun(id);
    if (!r || elsewhere(r)) return undefined;
    if (!fs.existsSync(r.copy)) {
      dropSaved(recordFile(id));
      return undefined;
    }
    const run: Run = {
      ...{ id, root: r.root, copy: r.copy, worktree: r.worktree, ignore: r.ignore, setupFailed: r.setupFailed },
      ...{ base: r.base, bare: r.bare },
      ...(r.touched ? { touched: new Map(r.touched) } : {}),
      child: null,
      changes: null,
    };
    runs.set(id, run);
    if (r.working) {
      if (r.child) stopOrphan(r.child);
      for (const f of r.temp ?? []) fs.rmSync(f, { force: true });
      saveRun(run, { working: false });
    }
    return run;
  }
  /** Whether a name in the copies' folder belongs to a run, this platform's or another's on the same home. */
  const holds = (name: string) => {
    const { found, whole } = recorded();
    // a record that cannot be read may be this very one's (D202)
    if (!whole) return true;
    return [...runs.values(), ...found].some((r) => path.basename(r.copy) === name || path.basename(r.ignore) === name);
  };
  // the silence that stops a run (D129): Sinopis's setting, read at each run's start; tests shorten it
  const idleLimit = () => idleLimitFor(env, settings()) || IDLE_LIMIT;
  /** What each Apply replaced, to undo it (D129): in the platform's home, so it outlives a restart. */
  const undoRoot = path.join(homeDir ?? os.tmpdir(), homeDir ? 'apply-undo' : 'craeftware-apply-undo');

  const sha1 = (b: Buffer) => crypto.createHash('sha1').update(b).digest('hex');
  /** A file as it was when the copy was made, with the line endings git gives it in a folder. */
  const startOf = ({ copy, base }: Pick<Run, 'copy' | 'base'>, file: string): Buffer | null => {
    const r = spawnSync('git', ['cat-file', '--filters', `${base ?? ''}:${file}`], {
      cwd: copy,
      windowsHide: true,
      maxBuffer: 256 * 1024 * 1024,
    });
    return r.status === 0 ? (r.stdout as Buffer) : null;
  };
  /**
   * The project's version and the AI's merged against where both started (git merge-file); null when
   * they clash, or for a file that is not text.
   */
  const mergeThree = (now: Buffer, base: Buffer, mine: Buffer): Buffer | null => {
    if ([now, base, mine].some((b) => b.includes(0))) return null;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-merge-'));
    try {
      const [a, o, b] = ['current', 'base', 'mine'].map((n) => path.join(dir, n));
      fs.writeFileSync(a!, now);
      fs.writeFileSync(o!, base);
      fs.writeFileSync(b!, mine);
      const r = spawnSync('git', ['merge-file', '-p', a!, o!, b!], { maxBuffer: 256 * 1024 * 1024 });
      return r.status === 0 ? (r.stdout as Buffer) : null;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  /** Stop a CLI and what it started (on Windows a shim's shell has the CLI as its child). */
  function kill(child: ChildProcess) {
    if (win && child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill();
  }

  /** Removes a folder; one held open (a terminal in it, on Windows) is emptied as far as it goes. */
  function clear(dir: string) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // what is left is a leftover, counted and cleared by Settings → Storage
    }
  }

  function discard(id: string) {
    let run: Run | undefined;
    try {
      run = runOf(id);
    } catch {
      // its record is out of reach for now: the copy is a leftover later, for Settings → Storage
    }
    if (!run) return;
    runs.delete(id);
    const git = (...args: string[]) =>
      fs.existsSync(run.root) && spawnSync('git', ['worktree', ...args], { cwd: run.root, windowsHide: true });
    if (run.worktree) git('remove', '--force', run.copy);
    clear(run.copy);
    // a worktree is unregistered from the project's repository too, so its git sees it gone (D130)
    if (run.worktree) git('prune');
    fs.rmSync(run.ignore, { force: true });
    if (runsRoot) dropSaved(recordFile(id));
  }

  /**
   * The folder a new copy goes in: the same one for a conversation each time (D138, D141), unless what
   * was there could not be removed or another run has it.
   */
  function copyFolder(id: string, name = id): string {
    const dir = path.join(worktreeRoot, name);
    if (!holds(name)) clear(dir);
    const free = !fs.existsSync(dir) || (!holds(name) && !fs.readdirSync(dir).length);
    return free ? dir : path.join(worktreeRoot, `${name}-${id.slice(0, 6)}`);
  }

  /**
   * The patterns git already leaves out for the person (core.excludesFile, or git's default file): a run
   * gives git its own excludes file, which replaces theirs, so theirs is copied in first (D135).
   */
  function personalExcludes(root: string): string {
    const set = spawnSync('git', ['config', '--path', '--get', 'core.excludesFile'], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
    });
    const file =
      set.status === 0 && set.stdout.trim()
        ? set.stdout.trim()
        : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'git', 'ignore');
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  }

  /** The run's excludes file (D135), outside its copy so a worktree's repository is never touched. */
  function ignoreFile(root: string, id: string, patterns: string[]): string {
    fs.mkdirSync(worktreeRoot, { recursive: true });
    const file = path.join(worktreeRoot, `${id}.ignore`);
    fs.writeFileSync(file, `${personalExcludes(root)}\n# Sinopis: the project's list (D135)\n${patterns.join('\n')}\n`);
    return file;
  }
  // names as they are, not quoted and escaped when they hold an accent or Arabic
  const withIgnore = (run: Pick<Run, 'ignore'>) => [
    ...['-c', `core.excludesFile=${run.ignore}`],
    ...['-c', 'core.quotePath=false'],
  ];

  /**
   * The project's setup command in a new working copy, before the AI starts (D135): run by Sinopis, not the
   * AI, through the project's shell, with the network, within a time limit. Its output shows in the turn
   * as a command with its result. What it made (node_modules, .venv…) joins the run's excludes, and the
   * tracked files it changed (a lockfile) are noted as they were, so neither shows among the AI's changes.
   */
  async function setUp(run: Run, command: string, log: Log, vars: Record<string, string> = {}) {
    // a state for the turn ("Setting up the working copy…"), never something the AI said
    log(`setup ${JSON.stringify({ command })}`);
    const limit = Number(env.CRAEFTWARE_SETUP_MS) || SETUP_LIMIT;
    // what an AI did in the copy this one was made from (D190) is not the setup's
    const mine = run.bare ? marks(run).map((x) => x.slice(3)) : [];
    const r = await runCommand(command, run.copy, {
      // the project's own code: the platform's environment, with the project's variables (D136)
      env: { ...envNow(), ...vars },
      timeoutMs: limit,
      started: (stop) => (run.stopSetup = stop),
    });
    run.stopSetup = undefined;
    // shown in the turn like a command, marked as Sinopis's own
    log(`tool ${JSON.stringify({ command, output: r.lines.join('\n').slice(-6000), exit: r.exit, setup: true })}`);
    if (r.stopped) throw new AiError(499, 'ai_stopped');
    if (r.exit !== 0) {
      run.setupFailed = true;
      throw new AiError(502, r.timedOut ? 'ai_setup_timeout' : 'ai_setup_failed', {
        minutes: Math.round(limit / 60_000),
      });
    }
    run.setupFailed = false;
    if (!run.bare) run.touched = new Map();
    run.bare = false;
    leaveOut(run, 'the setup command', mine);
  }

  /** What git shows as changed in a run's copy: its status and its path. */
  const marks = (run: Run) =>
    spawnSync(
      'git',
      [...withIgnore(run), 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=normal'],
      {
        cwd: run.copy,
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
      },
    )
      .stdout.split('\0')
      .filter(Boolean);

  /**
   * What a command of the person's made in the copy, `before` aside, is left out of the AI's changes: new
   * files join the run's excludes (D135), and the tracked ones it changed are noted as they are now.
   */
  function leaveOut(run: Run, by: string, before: string[] = []) {
    const known = new Set(before);
    run.touched ??= new Map();
    const made: string[] = [];
    for (const entry of marks(run)) {
      const file = entry.slice(3);
      if (known.has(file)) continue;
      // listed for a review meanwhile (intent-to-add): new all the same
      if (entry.startsWith(' A')) spawnSync('git', ['rm', '--cached', '--quiet', '--', file], { cwd: run.copy });
      if (/^(\?\?| A)/.test(entry)) made.push(anchored(file));
      else run.touched.set(file, hashOf(path.join(run.copy, file)));
    }
    if (made.length) fs.appendFileSync(run.ignore, `# Sinopis: what ${by} made\n${made.join('\n')}\n`);
  }

  /**
   * The project as it is now, uncommitted changes included, as a git worktree in the platform's home
   * (D130); null when the folder is not the top of a git repository, or git refuses. The snapshot is
   * made through a temporary index, so the person's own index, branch and files are never touched:
   * what git would commit with `add -A` (so not what .gitignore leaves out), without any .env.
   */
  function worktreeOf(
    root: string,
    id: string,
    ignore: string,
    patterns: string[],
    dir: string,
    /** A commit to start from instead of the project as it is (D185): a pull request's last one. */
    start?: string,
  ): string | null {
    const now = snapshotOf(root, id, ignore, patterns, start);
    if (!now) return null;
    fs.mkdirSync(worktreeRoot, { recursive: true });
    const git = (...args: string[]) => spawnSync('git', ['worktree', ...args], { cwd: root, windowsHide: true });
    // the same folder may still be registered from the copy before, when that one could not be removed whole
    git('prune');
    return git('add', '--detach', '--quiet', dir, now.commit).status === 0 ? dir : null;
  }
  /** Who the commits a copy starts from are by. */
  const PLATFORM = {
    GIT_AUTHOR_NAME: 'Craeftware',
    GIT_AUTHOR_EMAIL: 'forge@craeftware.local',
    GIT_COMMITTER_NAME: 'Craeftware',
    GIT_COMMITTER_EMAIL: 'forge@craeftware.local',
  };
  const START = 'Craeftware Sinopis: the project as the run began';
  function snapshotOf(
    root: string,
    id: string,
    ignore: string,
    patterns: string[],
    start?: string,
  ): { commit: string; tree: string; head: string } | null {
    const git = (args: string[], extra: NodeJS.ProcessEnv = {}) =>
      spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...extra } });
    const top = git(['rev-parse', '--show-toplevel']);
    if (top.status !== 0 || path.resolve(top.stdout.trim()).toLowerCase() !== path.resolve(root).toLowerCase())
      return null;
    const index = path.join(os.tmpdir(), `craeftware-index-${id}`);
    const who = { GIT_INDEX_FILE: index, ...PLATFORM };
    try {
      const head = start ?? git(['rev-parse', '--verify', '--quiet', 'HEAD']).stdout.trim();
      if (head && git(['read-tree', head], who).status !== 0) return null;
      // what a copy leaves out stays out of the snapshot too, before anything is written to the repository:
      // installs and builds (heavy environments too in a project from scratch, D126) and every .env
      const skip = [...SKIP, ...(isTemplate(root) ? [] : [...SCRATCH_SKIP])].filter((p) => p !== '.git');
      const out = [...skip.map((p) => `:(exclude,glob)**/${p}/**`), ':(exclude,glob)**/.env'];
      // the project's own list (D135) is read like a .gitignore: added to what git leaves out
      if (!start && git(['-c', `core.excludesFile=${ignore}`, 'add', '-A', '--', '.', ...out], who).status !== 0)
        return null;
      // secrets and installs stay out, as they stay out of a copy
      // (forced: git asks before it leaves out a version that is neither the folder's nor the branch's)
      const leave = ['rm', '-r', '--cached', '--force', '--quiet', '--ignore-unmatch', '--'];
      if (git([...leave, ...[...SKIP].filter((p) => p !== '.git')], who).status !== 0) return null;
      // files the project's list names stay out even when they are tracked (D135)
      if (patterns.length) {
        const list = `${index}.list`;
        fs.writeFileSync(list, `${patterns.join('\n')}\n`);
        try {
          const named = git(['ls-files', '--cached', '--ignored', `--exclude-from=${list}`, '-z'], who)
            .stdout.split('\0')
            .filter(Boolean);
          for (let i = 0; i < named.length; i += 200)
            if (git([...leave, ...named.slice(i, i + 200)], who).status !== 0) return null;
        } finally {
          fs.rmSync(list, { force: true });
        }
      }
      const envs = git(['ls-files', '-z', '--cached', '--', '.env', '*/.env'], who).stdout.split('\0').filter(Boolean);
      if (envs.length && git([...leave, ...envs], who).status !== 0) return null;
      const tree = git(['write-tree'], who);
      if (tree.status !== 0) return null;
      const commit = git(['commit-tree', tree.stdout.trim(), ...(head ? ['-p', head] : []), '-m', START], who);
      if (commit.status !== 0) return null;
      return { commit: commit.stdout.trim(), tree: tree.stdout.trim(), head };
    } finally {
      fs.rmSync(index, { force: true });
    }
  }

  /**
   * Where a run works (D130): a git worktree of the project when it is a git repository, else the
   * project's files copied into a new folder made a git repository. Either way the starting point is
   * its index: changes are listed against it, and Apply compares with it (D129).
   */
  function workingCopy(
    root: string,
    id: string,
    patterns: string[] = [],
    name?: string,
    start?: string,
  ): { copy: string; worktree: boolean; ignore: string; base?: string } {
    const ignore = ignoreFile(root, id, patterns);
    const dir = copyFolder(id, name);
    const tree = worktreeOf(root, id, ignore, patterns, dir, start);
    // never the project's own files in its place
    if (!tree && start) throw new AiError(409, 'gh_copy');
    const copy = tree ?? copyProject(root, ignore, dir);
    const noted = spawnSync('git', ['write-tree'], { cwd: copy, encoding: 'utf8', windowsHide: true });
    const base = noted.status === 0 ? noted.stdout.trim() : undefined;
    if (isTemplate(root)) {
      // the module format the rules point at lives in node_modules, never in the copy (D129): it goes into
      // .atelier/, which changes() leaves out like the attachments
      const types = moduleTypes(root);
      if (types) {
        fs.mkdirSync(path.join(copy, '.atelier'), { recursive: true });
        fs.copyFileSync(types, path.join(copy, '.atelier', 'modules.d.ts'));
      }
    }
    return { copy, worktree: !!tree, ignore, base };
  }

  /**
   * What a folder's .gitignore files, the person's excludes and the project's list leave out (D135), as
   * git lists them: through a scratch repository outside the folder, so nothing is written into it.
   * Ignored folders come whole ("dist/"). Empty when git cannot tell.
   */
  const ignoredIn = (root: string, ignore: string, skip: string[]) =>
    listedIn(root, ignore, skip, ['--ignored', '--directory']);
  /** What git lists in a folder with these excludes: the files it would take, or with `--ignored` the others. */
  function listedIn(root: string, ignore: string, skip: string[], how: string[] = []): Set<string> {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-ignored-'));
    try {
      // installs and builds are listed as ignored too, so git never walks into them
      const file = path.join(scratch, 'exclude');
      fs.writeFileSync(file, `${fs.readFileSync(ignore, 'utf8')}\n${skip.map((p) => `${p}/`).join('\n')}\n`);
      const git = (args: string[]) =>
        spawnSync('git', args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
      if (git(['init', '--quiet', path.join(scratch, 'repo')]).status !== 0) return new Set();
      const r = git([
        `--git-dir=${path.join(scratch, 'repo', '.git')}`,
        `--work-tree=${root}`,
        '-c',
        `core.excludesFile=${file}`,
        'ls-files',
        '--others',
        '--exclude-standard',
        ...how,
        '-z',
      ]);
      return r.status === 0 ? new Set(r.stdout.split('\0').filter(Boolean)) : new Set();
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  }

  /**
   * The project's files, without what it builds or installs, what its .gitignore leaves out and what its
   * list names (D135), in a new folder made a git repository: beside the worktrees in the platform's home
   * since D138, as the system may empty its temporary folder while changes wait for review.
   */
  function copyProject(root: string, ignore: string, copy: string): string {
    fs.mkdirSync(copy, { recursive: true });
    // a project from scratch can hold heavy environments and builds, copied on every run otherwise (D126)
    const scratch = !isTemplate(root);
    const skip = [...SKIP, ...(scratch ? SCRATCH_SKIP : [])];
    const ignored = ignoredIn(root, ignore, skip);
    fs.cpSync(root, copy, {
      recursive: true,
      filter: (src) => {
        const rel = path.relative(root, src);
        if (!rel) return true;
        const parts = rel.split(path.sep);
        if (parts.some((p) => skip.includes(p)) || path.basename(src) === '.env') return false;
        const posix = parts.join('/');
        return !ignored.has(posix) && !ignored.has(`${posix}/`);
      },
    });
    const git = (...args: string[]) => spawnSync('git', args, { cwd: copy, encoding: 'utf8' });
    git('init', '--quiet');
    // the copy's starting point is the index: changes are listed against it, nothing is committed
    git('add', '-A');
    return copy;
  }

  /** The pages of a web search's result, as Claude Code writes them: "Links: [{title, url}, …]". */
  const foundIn = (text: string): { url: string; title: string }[] => {
    try {
      const list = JSON.parse(/^Links: (\[.*\])\s*$/m.exec(text)?.[1] ?? '[]') as { url?: unknown; title?: unknown }[];
      return list
        .filter((x) => /^https?:/.test(String(x.url)))
        .slice(0, 30)
        .map((x) => ({ url: String(x.url), title: oneLine(x.title ?? '') }));
    } catch {
      return [];
    }
  };
  /** Of what Claude Code tries again for, what the person can only wait for; null: no answer at all. */
  const RETRIED = ['overloaded', 'server_error', 'rate_limit', null];
  /** What the CLI says it's doing, as short lines for the activity log. */
  // Claude Code's commands wait here for their results, by tool call id
  const bash = new Map<string, string>();
  /** Its web searches, whose results name the pages found (D207). */
  const searches = new Set<string>();
  /** The pages it opens: one that did not open is no source. */
  const fetches = new Map<string, string>();
  /** What failed, by tool call: a refusal is counted at the end, and only there says that it is one. */
  const errors = new Map<string, string>();
  const refused = new Set<string>();
  const oneLine = (s: unknown) => String(s).replace(/\s+/g, ' ').trim().slice(0, 300);
  /** What it is at now, for the page only: a command's own line comes with its result (D187). */
  const doing = (command: string) => `doing ${JSON.stringify({ command: oneLine(command) })}`;
  type Keep = (output: string) => string | undefined;
  const tool = (command: string, output: string, exit: number | null, keep?: Keep) => {
    const whole = output.length > SHOWN ? keep?.(output) : undefined;
    return `tool ${JSON.stringify({ command: command.slice(0, 2000), output: output.slice(-SHOWN), exit, ...(whole ? { whole } : {}) })}`;
  };

  /** `keep`: takes an output too long for its line, and says where it is. */
  function activity(line: string, copy: string, keep?: Keep): string[] {
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      return line.trim() ? [line.trim()] : [];
    }
    const rel = (p: unknown) =>
      typeof p === 'string' ? path.relative(copy, path.resolve(copy, p)).split(path.sep).join('/') : '';
    // what the AI says is kept whole (D116); only a runaway answer is capped, far beyond any reply
    const whole = (s: string) => (s.length > MAX_SAID ? `${s.slice(0, MAX_SAID)}…` : s);
    const out: string[] = [];
    // Claude Code (stream-json)
    // (a helper agent's calls are not the conversation's context)
    if (e.type === 'assistant' && e.message?.usage && !e.parent_tool_use_id) {
      const u = e.message.usage;
      out.push(
        `context ${(u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)}`,
      );
    }
    if (e.type === 'assistant' && Array.isArray(e.message?.content))
      for (const c of e.message.content) {
        if (c.type === 'text' && c.text?.trim()) out.push(whole(c.text.trim()));
        if (c.type === 'tool_use' && c.name === 'WebSearch' && c.id) searches.add(c.id);
        if (c.type === 'tool_use' && c.name === 'WebFetch' && c.id) fetches.set(c.id, String(c.input?.url ?? ''));
        // a command shows once, with its output, when its result comes back
        if (c.type === 'tool_use' && c.name === 'Bash') {
          if (c.input?.command) {
            bash.set(c.id, String(c.input.command));
            out.push(doing(String(c.input.command)));
          }
          continue;
        }
        if (c.type === 'tool_use' && c.name === 'TodoWrite' && Array.isArray(c.input?.todos)) {
          out.push(
            `todos ${JSON.stringify(
              c.input.todos.map((x: any) => ({
                text: String(x.status === 'in_progress' && x.activeForm ? x.activeForm : (x.content ?? '')),
                status: x.status === 'in_progress' ? 'in-progress' : x.status === 'completed' ? 'completed' : 'pending',
              })),
            )}`,
          );
          continue;
        }
        if (c.type === 'tool_use' && String(c.name).startsWith('mcp__')) {
          const [, server, tool] = String(c.name).split('__');
          out.push(`MCP ${server} ${tool ?? ''}`.trim());
        } else if (c.type === 'tool_use' && !TOOL.test(String(c.name))) {
          // a tool that came with a new version, by its name: a line of its own would read as the answer (D187)
          // a helper shows as itself (D195), when its CLI says which it is
          if (/^(Agent|Workflow)$/.test(c.name)) {
            if (!c.id) out.push(`Task ${oneLine(c.input?.description ?? '')}`.trim());
          } else if (c.name !== HANDBACK) out.push(`MCP ${c.name}`);
        } else if (c.type === 'tool_use' && !(c.name === 'Task' && c.id))
          // a web search keeps its query and a fetch its address, so the page can show what was looked up (D104)
          out.push(
            `${c.name} ${rel(c.input?.file_path) || c.input?.pattern || c.input?.query || c.input?.url || (c.name === 'Task' ? oneLine(c.input?.description ?? '') : '')}`.trim(),
          );
      }
    // a command's result comes back in the next "user" message
    if (e.type === 'user' && Array.isArray(e.message?.content))
      for (const c of e.message.content) {
        if (c.type !== 'tool_result') continue;
        const text = Array.isArray(c.content)
          ? c.content.map((x: any) => x.text ?? '').join('\n')
          : String(c.content ?? '');
        if (c.is_error) {
          errors.set(c.tool_use_id, oneLine(text));
          if (errors.size > 200) errors.delete(errors.keys().next().value!);
        }
        const url = fetches.get(c.tool_use_id);
        if (fetches.delete(c.tool_use_id) && url && c.is_error)
          out.push(`pages ${JSON.stringify([{ url, gone: true }])}`);
        if (searches.delete(c.tool_use_id)) {
          const found = foundIn(text);
          if (found.length) out.push(`pages ${JSON.stringify(found)}`);
        }
        const command = bash.get(c.tool_use_id);
        if (!command) continue;
        bash.delete(c.tool_use_id);
        out.push(tool(command, text, c.is_error ? 1 : 0, keep));
      }
    // its service does not answer, and it tries again (D207): said meanwhile, and nothing of it is kept
    if (e.type === 'system' && e.subtype === 'api_retry' && RETRIED.includes(e.error ?? null))
      out.push(`retry ${JSON.stringify({ n: e.attempt, of: e.max_retries, busy: !!e.error })}`);
    if (e.type === 'result' && Array.isArray(e.permission_denials)) {
      const denied = e.permission_denials.flatMap((d: any) => {
        if (refused.has(d.tool_use_id)) return [];
        refused.add(d.tool_use_id);
        const why = errors.get(d.tool_use_id);
        // the person's own no, or the platform's when nobody is there, is no news
        if (why && /^(The person did not allow it|Nobody is there)/.test(why)) return [];
        const i = d.tool_input ?? {};
        const what = oneLine(i.command ?? (rel(i.file_path) || (i.url ?? i.query ?? i.pattern ?? '')));
        return [{ tool: String(d.tool_name ?? ''), what, ...(why ? { why } : {}) }];
      });
      if (denied.length) out.push(`denied ${JSON.stringify(denied.slice(0, 10))}`);
    }
    if (e.type === 'result' && e.is_error) throw failureIn(e.result ?? e.errors?.join?.(' '));
    // what the turn used (D115): Claude Code's result, then Codex's turn below
    if (e.type === 'result' && e.usage)
      out.push(
        `usage ${JSON.stringify({
          input:
            (e.usage.input_tokens ?? 0) +
            (e.usage.cache_read_input_tokens ?? 0) +
            (e.usage.cache_creation_input_tokens ?? 0),
          output: e.usage.output_tokens ?? 0,
          ...(typeof e.total_cost_usd === 'number' ? { cost: e.total_cost_usd } : {}),
          // of the whole session, each model's; run() keeps this turn's part (D141)
          ...(e.modelUsage
            ? {
                models: Object.fromEntries(
                  Object.entries(e.modelUsage as Record<string, any>).map(([m, u]) => [
                    m,
                    {
                      used:
                        (u.inputTokens ?? 0) +
                        (u.outputTokens ?? 0) +
                        (u.cacheReadInputTokens ?? 0) +
                        (u.cacheCreationInputTokens ?? 0),
                      window: u.contextWindow,
                    },
                  ]),
                ),
              }
            : {}),
        })}`,
      );
    if (e.type === 'rate_limit_event' && e.rate_limit_info?.unifiedWindows) {
      // Claude Code's usage limits, kept for the Atelier (D116)
      limits.claude = {
        at: Date.now(),
        windows: Object.entries(e.rate_limit_info.unifiedWindows as Record<string, any>).map(([name, w]) => ({
          name,
          used: typeof w.utilization === 'number' ? w.utilization : 0,
          resetsAt: typeof w.resetsAt === 'number' ? w.resetsAt * 1000 : null,
        })),
      };
      saveLimits();
    }
    // Codex (exec --json)
    if (e.type === 'item.updated' && e.item?.type === 'todo_list' && Array.isArray(e.item.items)) {
      const first = e.item.items.findIndex((x: any) => !x.completed);
      out.push(
        `todos ${JSON.stringify(e.item.items.map((x: any, i: number) => ({ text: String(x.text ?? ''), status: x.completed ? 'completed' : i === first ? 'in-progress' : 'pending' })))}`,
      );
    }
    if (e.type === 'item.started' && e.item?.type === 'command_execution' && e.item.command)
      out.push(doing(String(e.item.command)));
    if (e.type === 'item.started' && e.item?.type === 'mcp_tool_call')
      out.push(`doing ${JSON.stringify({ tool: `${e.item.server} ${e.item.tool}` })}`);
    if (e.type === 'item.completed' && e.item) {
      if (e.item.type === 'agent_message' && e.item.text) out.push(whole(String(e.item.text)));
      if (e.item.type === 'file_change' && Array.isArray(e.item.changes))
        for (const c of e.item.changes) out.push(`${c.kind ?? 'edit'} ${rel(c.path)}`);
      if (e.item.type === 'mcp_tool_call') out.push(`MCP ${e.item.server} ${e.item.tool}`);
      if (e.item.type === 'todo_list' && Array.isArray(e.item.items)) {
        const first = e.item.items.findIndex((x: any) => !x.completed);
        out.push(
          `todos ${JSON.stringify(
            e.item.items.map((x: any, i: number) => ({
              text: String(x.text ?? ''),
              status: x.completed ? 'completed' : i === first ? 'in-progress' : 'pending',
            })),
          )}`,
        );
      }
      if (e.item.type === 'command_execution' && e.item.command)
        out.push(
          tool(
            String(e.item.command),
            String(e.item.aggregated_output ?? ''),
            typeof e.item.exit_code === 'number' ? e.item.exit_code : null,
            keep,
          ),
        );
      // its web search (--search, D114): a query searched or a page opened, read like Claude Code's
      if (e.item.type === 'web_search') {
        const url = e.item.action?.url;
        if (e.item.action?.type === 'open_page' && url) out.push(`WebFetch ${url}`);
        else if (e.item.action?.query || (e.item.query && !/^https?:/.test(e.item.query)))
          out.push(`WebSearch ${e.item.action?.query ?? e.item.query}`);
        else if (/^https?:/.test(e.item.query ?? '')) out.push(`WebFetch ${e.item.query}`);
      }
    }
    if (e.type === 'turn.completed' && e.usage)
      out.push(
        `usage ${JSON.stringify({
          // cached input is counted inside input_tokens already; the whole session's when resumed (D141)
          input: e.usage.input_tokens ?? 0,
          output: e.usage.output_tokens ?? 0,
        })}`,
      );
    if (e.type === 'turn.failed' || e.type === 'error') throw failureIn(e.error?.message ?? e.message);
    // what a helper does and says is its own (D195)
    return e.parent_tool_use_id ? out.map((l) => ofHelper(e.parent_tool_use_id, l)) : out;
  }

  /**
   * The copy's files as they are now, as a git tree (D158): made through an index of its own, so the one the
   * review and Apply compare with is not touched. Null when git cannot. Not waited on in place: the platform
   * goes on answering meanwhile.
   */
  const gitIn = async (run: Run, args: string[], extra: NodeJS.ProcessEnv = {}) =>
    (
      await promisify(execFile)('git', [...withIgnore(run), ...args], {
        cwd: run.copy,
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, ...extra },
      })
    ).stdout;
  async function treeOf(run: Run): Promise<string | null> {
    const index = path.join(os.tmpdir(), `craeftware-turn-${run.id}`);
    try {
      // from the copy's own index, so files that did not change are not read again
      const own = (await gitIn(run, ['rev-parse', '--git-path', 'index'])).trim();
      await fs.promises.copyFile(path.resolve(run.copy, own), index);
      await gitIn(run, ['add', '-A'], { GIT_INDEX_FILE: index });
      return (await gitIn(run, ['write-tree'], { GIT_INDEX_FILE: index })).trim();
    } catch {
      return null;
    } finally {
      fs.rmSync(index, { force: true });
    }
  }
  /**
   * Trees git would clean up one day, kept by references of the copy alone (D190): they are in no list of the
   * project's branches or tags, and go with the copy.
   */
  const keepTrees = async (run: Run, trees: string[]) => {
    for (const t of trees) await gitIn(run, ['update-ref', `refs/worktree/sinopis/${t}`, t]);
  };
  async function betweenTrees(run: Run, from: string, to: string | null): Promise<TurnDiff | null> {
    if (!to || from === to) return null;
    const how = ['--no-color', '--no-renames', '--numstat', '--patch'];
    // the counts, a line per file, then the diff itself
    const out = await gitIn(run, ['diff', ...how, from, to, '--', '.', ':(exclude).atelier']);
    const start = out.indexOf('diff --git ');
    if (start < 0) return null;
    const counted = out
      .slice(0, start)
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => l.split('\t'));
    // a binary file has no lines to count ("-")
    const sum = (i: 0 | 1) => counted.reduce((n, l) => n + (Number(l[i]) || 0), 0);
    return { files: counted.length, added: sum(0), removed: sum(1), diff: out.slice(start) };
  }

  /** Whether a file of a copy is not a plain one inside it: a link, or anything under a linked folder. */
  const linked = (copy: string, file: string): boolean => {
    try {
      const at = path.join(copy, file);
      if (!fs.lstatSync(at).isFile()) return true;
      const rel = path.relative(fs.realpathSync.native(copy), fs.realpathSync.native(at));
      return rel.startsWith('..') || path.isAbsolute(rel);
    } catch {
      return true;
    }
  };

  /**
   * Whether a file of the project is not where its name says (D206): a link, or under a linked folder, even one that
   * stays in the project. Deleting it would take another file, which the person was not shown.
   */
  const otherPlace = (root: string, file: string): boolean => {
    if (linked(root, file)) return true;
    const real = path.relative(fs.realpathSync.native(root), fs.realpathSync.native(path.join(root, file)));
    const as = (p: string) => (win ? p.split(path.sep).join('/').toLowerCase() : p.split(path.sep).join('/'));
    return as(real) !== as(file);
  };
  /** The files whose content the project's last commit does not have: once deleted, only Undo has them. */
  const notInGit = (root: string, files: string[]): string[] => {
    if (!files.length) return [];
    const git = (args: string[], input?: string) =>
      spawnSync('git', args, { cwd: root, input, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    const tree = git(['ls-tree', '-r', '-z', 'HEAD']);
    const ids = git(['hash-object', '--stdin-paths'], files.map((f) => `${f}\n`).join(''));
    if (tree.status !== 0 || ids.status !== 0) return files;
    const held = new Map(
      tree.stdout.split('\0').map((l) => [l.slice(l.indexOf('\t') + 1), l.slice(0, l.indexOf('\t')).split(' ')[2]]),
    );
    const now = ids.stdout.split(/\r?\n/);
    return files.filter((f, i) => !held.has(f) || held.get(f) !== now[i]);
  };

  /** The content of a file in a copy, to tell whether it is as the setup command left it (D135). */
  const hashOf = (file: string): string | null => {
    try {
      return sha1(fs.readFileSync(file));
    } catch {
      return null;
    }
  };

  /**
   * The copy's changes against its start, each with its diff and whether Apply may write it. What the
   * project's list names and what its setup command made stay out (D135): git reads the run's excludes
   * file, and a tracked file the setup changed counts only once the AI changed it again.
   *
   * Written once for both ways to run git: `changes` waits for it, `changesSoon` lets the platform answer meanwhile.
   */
  type Changed = Pick<Run, 'root' | 'copy' | 'ignore' | 'touched' | 'base'>;
  type GitSaid = { status: number | null; stdout: string; stderr: string };
  function* changesBy(run: Changed): Generator<string[], Change[], GitSaid> {
    const { root, copy } = run;
    function* git(...args: string[]): Generator<string[], GitSaid, GitSaid> {
      return yield ['--literal-pathspecs', ...withIgnore(run), ...args];
    }
    /** An answer everything rests on: without it nothing is known, which is not "nothing changed" (D202). */
    function* sure(...args: string[]) {
      const r = yield* git(...args);
      if (r.status !== 0)
        throw new AiError(500, 'ai_changes_unread', {
          why: String(r.stderr ?? '')
            .trim()
            .slice(-400),
        });
      return r.stdout.split('\0');
    }
    yield* git('add', '-A', '--intent-to-add');
    const from = run.base ? [run.base] : [];
    // .atelier/ holds the attachments and the module format, never part of the changes (D116, D129, D130)
    const said = yield* sure('diff', '--name-status', '-z', '--no-renames', ...from);
    const names: [string, string][] = [];
    for (let i = 0; i + 1 < said.length; i += 2) names.push([said[i]!, said[i + 1]!]);
    // one diff for them all; file by file only when it does not say which piece is whose (a file become a link)
    const whole = yield* git('diff', '--no-color', '--no-renames', ...from);
    const pieces = whole.status === 0 ? byFile(whole.stdout) : [];
    const diffs = pieces.length === names.length ? new Map(names.map(([, f], i) => [f, pieces[i]!])) : null;
    // new files git could not take in, for a lock a stopped command left for example: listed all the same (D202)
    const listed = new Set(names.map(([, file]) => file));
    const outside = new Set(
      (yield* sure('ls-files', '--others', '--exclude-standard', '-z')).filter(
        (f) => f && !f.endsWith('/') && !listed.has(f),
      ),
    );
    // `something > nul` in Git Bash makes a file Windows and git both refuse to work with: never one to apply
    const reserved = (f: string) => win && f.split('/').some((p) => /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(p));
    for (const f of outside) if (!reserved(f)) names.push(['A', f]);
    const own = names.filter(
      ([, file]) =>
        !file.startsWith('.atelier/') &&
        (!run.touched?.has(file) || run.touched.get(file) !== hashOf(path.join(copy, file))),
    );
    const out: Change[] = [];
    for (const [status, file] of own) {
      const kind = status === 'D' ? 'deleted' : fs.existsSync(path.join(root, file)) ? 'changed' : 'added';
      const diff = outside.has(file)
        ? (yield* git('diff', '--no-color', '--no-index', '--', '/dev/null', file)).stdout
        : (diffs?.get(file) ?? (yield* git('diff', '--no-color', '--no-renames', ...from, '--', file)).stdout);
      let reason: Change['reason'];
      if (file.split('/').some((p) => SKIP.has(p)) || path.basename(file) === '.env') reason = 'file_forbidden';
      // a link the AI made or changed, or a file behind one: reading it would take what is outside the project; and one
      // it deleted could take away what is outside
      else if (kind === 'deleted' ? isThere(path.join(root, file)) && otherPlace(root, file) : linked(copy, file))
        reason = 'file_link';
      // the Atelier may change the whole project (D116); a core file is applied with a warning: an upgrade replaces it
      const core = isReadOnly(root, file);
      out.push({
        path: file,
        kind,
        // added since the copy was made ('A' with --intent-to-add), so it has no starting version (D129)
        ...(status === 'A' ? { isNew: true } : {}),
        allowed: !reason,
        // a deletion waits for a tick of its own (D206)
        ...(reason
          ? { reason }
          : core
            ? { reason: 'file_core' as const }
            : kind === 'deleted'
              ? { reason: 'file_delete' as const }
              : {}),
        diff,
      });
    }
    return out;
  }
  const GIT = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true } as const;
  function changes(run: Changed): Change[] {
    const steps = changesBy(run);
    let step = steps.next();
    while (!step.done) step = steps.next(spawnSync('git', step.value, { ...GIT, cwd: run.copy }));
    return step.value;
  }
  async function changesSoon(run: Changed): Promise<Change[]> {
    const steps = changesBy(run);
    let step = steps.next();
    while (!step.done) {
      const args = step.value;
      step = steps.next(
        await new Promise<GitSaid>((resolve) =>
          execFile('git', args, { ...GIT, cwd: run.copy }, (e, stdout, stderr) =>
            // a status it has no number for (not found, too long an answer) is a failure all the same
            resolve({ status: !e ? 0 : typeof e.code === 'number' ? e.code : null, stdout, stderr }),
          ),
        ),
      );
    }
    return step.value;
  }

  /**
   * Claude Code's flag settings for fast mode and ultracode (D116, D120), merged in one file since it
   * takes one --settings; a file per combination, as JSON's quotes do not survive the Windows shell.
   */
  function claudeSettings(choice: Choice, off: string[], skills: boolean): string[] {
    const settings = {
      ...(choice.speed === 'fast' ? { fastMode: true } : {}),
      ...(choice.ultracode ? { ultracode: true } : {}),
      // the connectors this conversation does not use are not even started (D184)
      ...(off.length ? { deniedMcpServers: off.map((serverName) => ({ serverName })) } : {}),
      // its file tools write in its copy only, whatever is allowed (D202): what is outside skips the review. It may
      // read the files of the person's skills, as one picked earlier in the conversation still sends it there
      ...(choice.permission !== 'full'
        ? {
            permissions: {
              ...(skills ? { allow: skillFiles(claudeHome(envNow())) } : {}),
              blockWritesOutsideWorkingDirectories: true,
            },
          }
        : {}),
    };
    if (!Object.keys(settings).length) return [];
    const text = JSON.stringify(settings);
    const name = [choice.speed === 'fast' ? 'fast-mode' : '', choice.ultracode ? 'ultracode' : '']
      .concat(sha1(Buffer.from(text)).slice(0, 12))
      .filter(Boolean)
      .join('-');
    const file = path.join(os.tmpdir(), `craeftware-${name}.json`);
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text);
    return ['--settings', file];
  }

  /**
   * The arguments of a chat (D198): a closed set of tools, so neither AI reaches the person's files. Claude Code reads
   * and writes in its folder only, as it does by itself with no wider permission, and has no commands. Codex's sandbox
   * lets its commands read any file, and refuses a stricter rule on Windows: it has no commands, writes with its
   * patches, not even in the temporary folder, and is given in its message what it cannot open.
   */
  function chatArgs(
    cli: CliName,
    copy: string,
    web: boolean,
    choice: Choice,
    mcp: { claude?: ReturnType<typeof claudeMcp>; codex?: ReturnType<typeof codexMcp> },
    images: string[],
    skill: boolean,
    account: Account,
    session: { resume?: string } | null,
  ): string[] {
    const prefix = (name: string) => `mcp__claude_ai_${name.replace(/[^A-Za-z0-9]+/g, '_')}`;
    const useAccount = account.use.length > 0;
    const servers = mcp.claude?.allowed ?? [];
    const onDemand = useAccount || servers.some((n) => !['mcp__past-chats', 'mcp__atelier-browser'].includes(n));
    const webTools = web ? ['WebSearch', 'WebFetch'] : [];
    const allowed = [...webTools, ...servers, ...account.use.map(prefix)];
    const off = (names: string[]) => names.flatMap((n) => ['-c', `features.${n}=false`]);
    return cli === 'claude'
      ? [
          '-p',
          ...['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
          '--include-partial-messages',
          ...['--permission-mode', 'acceptEdits'],
          ...claudeSettings(
            { ...choice, ultracode: undefined, permission: undefined },
            useAccount ? [...account.others.map((n) => `claude.ai ${n}`), ...(account.off ?? [])] : [],
            // a chat opens none but the one picked (D198)
            skill,
          ),
          '--tools',
          [
            ...['Read', 'Edit', 'Write', 'Glob', 'Grep', 'TodoWrite'],
            ...webTools,
            ...(skill ? ['Skill'] : []),
            ...(onDemand ? ['ToolSearch'] : []),
          ].join(','),
          ...['--setting-sources', skill ? 'user' : ''],
          // never Read, Edit or Write here: allowed by name, they would be allowed everywhere
          ...(allowed.length ? ['--allowedTools', allowed.join(',')] : []),
          '--disallowedTools',
          ['Bash', 'Task', ...(web ? [] : ['WebFetch', 'WebSearch']), ...account.others.map(prefix)].join(','),
          ...(choice.model ? ['--model', choice.model] : []),
          ...(choice.effort ? ['--effort', choice.effort] : []),
          ...(mcp.claude?.args.length
            ? mcp.claude.args.filter((a) => !(useAccount && a === '--strict-mcp-config'))
            : useAccount
              ? []
              : ['--strict-mcp-config']),
          ...(session ? [] : ['--no-session-persistence']),
          ...(session?.resume ? ['--resume', session.resume] : []),
        ]
      : [
          ...(web ? ['--search'] : []),
          ...['exec', '--json'],
          ...(choice.model ? ['-m', choice.model] : []),
          ...(choice.effort ? ['-c', `model_reasoning_effort=${choice.effort}`] : []),
          ...(choice.speed === 'fast' ? ['-c', 'service_tier=priority'] : []),
          ...off(['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'multi_agent']),
          ...off(['browser_use', 'computer_use', 'in_app_browser']),
          ...['-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true'],
          ...['-c', 'sandbox_workspace_write.exclude_slash_tmp=true'],
          ...(mcp.codex?.args ?? []),
          ...images.flatMap((i) => ['-i', i]),
          // always: the person's own setup could give the commands back
          '--ignore-user-config',
          ...(session ? [] : ['--ephemeral']),
          ...['-c', 'approval_policy=never'],
          ...(process.platform === 'win32' ? ['-c', 'windows.sandbox=unelevated'] : []),
          ...['--sandbox', 'workspace-write', '--skip-git-repo-check', '-C', copy],
          ...(session?.resume ? ['resume', session.resume] : []),
          '-',
        ];
  }

  /** The CLI's arguments. The web stays off unless the request asks for it, and then only search and fetch (D104). */
  function argsFor(
    cli: CliName,
    copy: string,
    web = false,
    choice: Choice = {},
    mcp: { claude?: ReturnType<typeof claudeMcp>; codex?: ReturnType<typeof codexMcp> } = {},
    commands = false,
    images: string[] = [],
    skill = false,
    account: Account = { use: [], others: [] },
    /** The commands Claude Code may run by itself (D136); any other is asked (D204). */
    allowedCommands: string[] = [],
    /** Kept to be resumed (D141), and the one to resume. */
    session: { resume?: string } | null = null,
    /** Its folder is a branch others can write to (D185): what configures a CLI there, hooks too, is not read. */
    foreign = false,
  ): string[] {
    // the person's claude.ai connectors (D116): loaded only when one is switched on, through tool search
    // (all of them at once would fill the context), the chosen ones allowed and the others kept off
    const prefix = (name: string) => `mcp__claude_ai_${name.replace(/[^A-Za-z0-9]+/g, '_')}`;
    const useAccount = account.use.length > 0;
    const onDemand = useAccount || (mcp.claude?.allowed ?? []).some((n) => n !== 'mcp__atelier-browser');
    const mcpArgs = (mcp.claude?.args ?? []).filter((a) => !(useAccount && a === '--strict-mcp-config'));
    return cli === 'claude'
      ? [
          '-p',
          // stream-json both ways: messages sent while it works reach it (steering, D116)
          '--input-format',
          'stream-json',
          '--output-format',
          'stream-json',
          '--verbose',
          // its words as it writes them (D149): only how it answers, nothing more is sent to it
          '--include-partial-messages',
          // what it may do by itself (D116): read only is Claude Code's plan mode, auto its own judgement
          '--permission-mode',
          ({ read: 'plan', edit: 'acceptEdits', auto: 'auto', full: 'bypassPermissions' } as const)[
            choice.permission ?? 'edit'
          ],
          // fast mode, for a model that has it (D116; the result says whether the account allowed it),
          // and ultracode at the effort picked (D120), in one settings file
          ...claudeSettings(
            choice,
            useAccount ? [...account.others.map((n) => `claude.ai ${n}`), ...(account.off ?? [])] : [],
            true,
          ),
          // a small context (D116): only the tools it may use are defined, and the person's own
          // plugins, hooks and skills load only when a skill is picked
          '--tools',
          [
            'Read',
            // none to write with when it only reads: it kept a copy of its plan in the person's own ~/.claude (D189)
            ...(choice.permission === 'read' ? [] : ['Edit', 'Write']),
            'Glob',
            'Grep',
            'TodoWrite',
            'Task',
            ...(web ? ['WebSearch', 'WebFetch'] : []),
            ...(commands ? ['Bash'] : []),
            ...(skill ? ['Skill'] : []),
            // any connector's tools are looked up when the request needs them, not sent with each one (D116, D184)
            ...(onDemand ? ['ToolSearch'] : []),
            // ultracode orchestrates its agents through the Workflow tool (D120): defined only when it is on
            ...(choice.ultracode ? ['Workflow'] : []),
          ].join(','),
          '--setting-sources',
          // a claude.ai connector needs none of the person's own setup (D184)
          [...(skill ? ['user'] : []), ...(foreign ? [] : ['project', 'local'])].join(','),
          '--allowedTools',
          [
            // never Read, Edit, Write, Glob or Grep: allowed by name, they would be allowed everywhere (D202).
            // In its copy they need no word; outside it, reading asks the person and writing is refused
            ...['TodoWrite', 'Task', ...(web ? ['WebSearch', 'WebFetch'] : [])],
            // the commands the project allows (D136); any other is asked of the person (D204), but in Auto, where Claude
            // Code checks each one itself, and with full access, where nothing is asked
            ...(commands ? allowedCommands.map((c) => `Bash(${c}:*)`) : []),
            ...(commands && (choice.permission === 'auto' || choice.permission === 'full') ? ['Bash'] : []),
            ...(choice.ultracode ? ['Workflow'] : []),
            ...(mcp.claude?.allowed ?? []),
            ...account.use.map(prefix),
          ].join(','),
          '--disallowedTools',
          [
            ...(commands ? [] : ['Bash']),
            ...(web ? [] : ['WebFetch', 'WebSearch']),
            ...account.others.map(prefix),
          ].join(',') || 'NotebookEdit',
          // the model and effort picked in the Atelier (D115), checked against Claude Code's own
          ...(choice.model ? ['--model', choice.model] : []),
          ...(choice.effort ? ['--effort', choice.effort] : []),
          // the connectors switched on for this conversation (D115)
          ...mcpArgs,
          // what it may not do by itself, it asks the person in the Atelier (D116)
          ...(mcp.claude?.allowed.includes('mcp__atelier-browser')
            ? ['--permission-prompt-tool', 'mcp__atelier-browser__approve']
            : []),
          ...(session?.resume ? ['--resume', session.resume] : []),
        ]
      : [
          // the web, only when the request allows it (D104): Codex's own live search
          ...(web ? ['--search'] : []),
          'exec',
          '--json',
          ...(choice.model ? ['-m', choice.model] : []),
          ...(choice.effort ? ['-c', `model_reasoning_effort=${choice.effort}`] : []),
          ...(choice.speed === 'fast' ? ['-c', 'service_tier=priority'] : []),
          // ultracode (D120): Codex's multi-agent tools (spawn_agent, wait_agent, send_message)
          ...(choice.ultracode ? ['-c', 'features.multi_agent_v2=true'] : []),
          // its account's plugins only add to every request the list of their skills (D184): with a skill picked,
          // or the person's own setup, they stay
          ...(skill || settings().codexUserConfig ? [] : ['-c', 'features.plugins=false']),
          // "auto" may reach the network from its commands (D116)
          ...(choice.permission === 'auto' ? ['-c', 'sandbox_workspace_write.network_access=true'] : []),
          ...(mcp.codex?.args ?? []),
          ...images.flatMap((i) => ['-i', i]),
          // not the person's own Codex setup (its MCP servers and plugins start and fail here, its saved
          // reviewer asks for approvals exec cannot give): their sign-in only, no approvals.
          // Sinopis's settings can let their configuration in (D134, plan question 6)
          ...(settings().codexUserConfig ? [] : ['--ignore-user-config']),
          // a conversation's session is kept to be resumed (D141)
          ...(session ? [] : ['--ephemeral']),
          '-c',
          'approval_policy=never',
          // without the person's config, Windows needs its sandbox named: the one that needs no setup
          ...(process.platform === 'win32' ? ['-c', 'windows.sandbox=unelevated'] : []),
          '--sandbox',
          choice.permission === 'read'
            ? 'read-only'
            : choice.permission === 'full'
              ? 'danger-full-access'
              : 'workspace-write',
          '--skip-git-repo-check',
          '-C',
          copy,
          // last, after the folder and the sandbox: given after `resume`, or not at all, Codex works in the
          // session's first folder instead of this one, read only (D141)
          ...(session?.resume ? ['resume', session.resume] : []),
          '-',
        ];
  }

  return {
    detect,

    /** Forgets what detection found: the programs or their data folders changed in Sinopis's settings (D134). */
    forget() {
      cache = null;
      pump();
    },

    /** The CLI's program on PATH, whatever the settings say (shown in Sinopis's settings, D134). */
    onPath: (cli: CliName) => onPath(cli)?.file ?? null,

    /** Whether a program answers `--version`, as a CLI set in Sinopis's settings must (D134). */
    probe: async (file: string) => (await quick(execOf(file), ['--version'])).code === 0,

    /**
     * Claude Code's limits now (D116): it keeps them nowhere on disk and reports them only during a
     * request, so this sends it the smallest one (Haiku, one tool, no connectors) and keeps what it reports.
     */
    async refreshClaudeLimits() {
      const exec = which('claude');
      if (!exec) throw new AiError(400, 'ai_unavailable');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-limits-'));
      try {
        await new Promise<void>((resolve) => {
          const child = start(
            exec,
            [
              '-p',
              'ok',
              '--output-format',
              'stream-json',
              '--verbose',
              '--model',
              'haiku',
              '--tools',
              'Read',
              '--setting-sources',
              'project',
              '--strict-mcp-config',
            ],
            dir,
          );
          let rest = '';
          child.stdout?.on('data', (d: Buffer) => {
            const lines = (rest + d.toString('utf8')).split(/\r?\n/);
            rest = lines.pop() ?? '';
            for (const l of lines) {
              try {
                activity(l, dir);
              } catch {
                // only the limits matter here
              }
            }
          });
          child.stdin?.end();
          const timer = setTimeout(() => child.kill(), 60_000);
          child.on('error', () => resolve());
          child.on('close', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
      return limits.claude ?? null;
    },

    /** Each CLI's usage limits, as they last reported them (D116). */
    limits: () => ({ claude: limits.claude, codex: codexLimits(envNow()) }),

    /** A short summary of a conversation by the CLI, for Compact (D116): no tools, a scratch folder. */
    async summarize(
      cli: CliName,
      text: string,
      ask?: string,
      /** Given what stops it (D205). */
      started?: (stop: () => void) => void,
    ): Promise<string> {
      const exec = which(cli);
      if (!exec) throw new AiError(400, 'ai_unavailable');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-compact-'));
      // as little as each CLI can load (D141): no tools, none of the person's setup, a small model, no session
      const args =
        cli === 'claude'
          ? [
              '-p',
              '--output-format',
              'stream-json',
              '--verbose',
              '--model',
              'haiku',
              '--tools',
              '',
              '--setting-sources',
              'project',
              '--strict-mcp-config',
              '--system-prompt',
              'You summarize conversations about a software project.',
              '--no-session-persistence',
            ]
          : [
              'exec',
              '--json',
              '-c',
              'model_reasoning_effort=low',
              ...(settings().codexUserConfig ? [] : ['--ignore-user-config']),
              '--ephemeral',
              '-c',
              'approval_policy=never',
              '--sandbox',
              'read-only',
              '--skip-git-repo-check',
              '-C',
              dir,
              '-',
            ];
      // Compact's request by default; the history import asks for facts to remember instead (D127)
      const prompt = `${ask ?? 'Summarize this conversation so it can continue from the summary alone: what was asked, what was decided and why, what the person prefers or refused, names, numbers and addresses that matter, what was changed (files) and what is still open. What was said early counts as much as what was said last. Factual, no preamble.'}\n\n${text}`;
      try {
        return await new Promise<string>((resolve, reject) => {
          const child = start(exec, args, dir);
          audits.add(child);
          started?.(() => kill(child));
          let failure: unknown = null;
          const timer = setTimeout(() => kill(child), SUMMARY_LIMIT);
          let out = '';
          child.stdout!.setEncoding('utf8').on('data', (d: string) => (out += d));
          child.stdin!.on('error', () => {});
          child.on('error', (e) => (clearTimeout(timer), audits.delete(child), reject(e)));
          child.on('close', () => {
            clearTimeout(timer);
            audits.delete(child);
            const said = out
              .split(/\r?\n/)
              .flatMap((l) => {
                try {
                  return activity(l, dir).filter((x) => !/^((usage|retry) \{|(denied|pages) \[|context \d+$)/.test(x));
                } catch (e) {
                  failure = e;
                  return [];
                }
              })
              .join('\n')
              .trim();
            if (said) resolve(said);
            else reject(failure ?? new AiError(502, 'ai_failed'));
          });
          child.stdin!.end(prompt);
        });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },

    /**
     * Compacts a Claude Code session itself (D202), with all it read and did, which a summary of what was said does
     * not have. The session goes on under the same id. Returns the summary it made; null when it could not, and then
     * the session is as it was.
     */
    async compact(session: SessionState, model?: string, started?: (stop: () => void) => void): Promise<string | null> {
      const exec = which('claude');
      if (!exec) return null;
      // it finds a session by its folder, which goes once the changes are applied: there again for a moment
      const made = !fs.existsSync(session.folder);
      try {
        if (made) fs.mkdirSync(session.folder, { recursive: true });
        return await new Promise<string | null>((resolve) => {
          const child = start(
            exec,
            [
              ...['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
              ...['--permission-mode', 'plan', '--tools', 'Read,Glob,Grep', '--setting-sources', ''],
              ...['--strict-mcp-config', ...(model ? ['--model', model] : []), '--resume', session.id],
            ],
            session.folder,
          );
          audits.add(child);
          started?.(() => kill(child));
          const timer = setTimeout(() => kill(child), SUMMARY_LIMIT);
          let out = '';
          child.stdout!.setEncoding('utf8').on('data', (d: string) => (out += d));
          child.stdin!.on('error', () => {});
          const end = (summary: string | null) => {
            clearTimeout(timer);
            audits.delete(child);
            resolve(summary);
          };
          child.on('error', () => end(null));
          child.on('close', () => {
            let compacted = false;
            for (const l of out.split(/\r?\n/))
              try {
                const e = JSON.parse(l);
                if (e.type === 'system' && e.subtype === 'compact_boundary') compacted = true;
                const text = e.type === 'user' && typeof e.message?.content === 'string' ? e.message.content : '';
                const at = text.indexOf('\nSummary:\n');
                if (compacted && at >= 0) return end(text.slice(at + 10).trim() || null);
              } catch {
                // not one of its messages
              }
            end(null);
          });
          const content = [
            {
              type: 'text',
              text: '/compact Keep every decision and its reason, what the person prefers or refused, and what is still open, the early ones too.',
            },
          ];
          child.stdin!.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
        });
      } finally {
        if (made)
          try {
            fs.rmdirSync(session.folder);
          } catch {
            // something else is there by now
          }
      }
    },

    /**
     * A run's waiting changes read by an AI (D189): in its copy, which it can only read, with none of the person's
     * connectors (they would fill its context, D184) and a session of its own that is not kept. `foreign`: the copy
     * holds a branch others write to, whose settings are not read.
     */
    async audit(
      id: string,
      cli: CliName,
      opts: { text: string; changes: Change[]; choice: Choice; foreign?: boolean },
      log: Log,
      started: (stop: () => void) => void,
    ): Promise<Finding[]> {
      const exec = which(cli);
      if (!exec) throw new AiError(400, 'ai_unavailable');
      const run = runOf(id);
      if (!run) throw new AiError(404, 'ai_run_unknown');
      const { choice } = opts;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-audit-'));
      const schema = path.join(dir, 'schema.json');
      fs.writeFileSync(schema, JSON.stringify(AUDIT_SCHEMA));
      const args =
        cli === 'claude'
          ? [
              ...['-p', '--output-format', 'stream-json', '--verbose'],
              ...['--permission-mode', 'plan', '--tools', 'Read,Glob,Grep'],
              ...['--setting-sources', opts.foreign ? '' : 'project,local'],
              ...['--strict-mcp-config', '--no-session-persistence'],
              ...(choice.model ? ['--model', choice.model] : []),
              ...(choice.effort ? ['--effort', choice.effort] : []),
            ]
          : [
              ...['exec', '--json', '--ephemeral'],
              ...(choice.model ? ['-m', choice.model] : []),
              ...(choice.effort ? ['-c', `model_reasoning_effort=${choice.effort}`] : []),
              ...(settings().codexUserConfig ? [] : ['--ignore-user-config', '-c', 'features.plugins=false']),
              ...['-c', 'approval_policy=never'],
              ...(win ? ['-c', 'windows.sandbox=unelevated'] : []),
              ...['--sandbox', 'read-only', '--output-schema', schema],
              ...['--skip-git-repo-check', '-C', run.copy, '-'],
            ];
      try {
        const answer = await new Promise<string>((resolve, reject) => {
          const child = start(exec, args, run.copy);
          audits.add(child);
          let stopped: AiError | null = null;
          const stop = (why: AiError) => {
            stopped ??= why;
            kill(child);
          };
          started(() => stop(new AiError(499, 'ai_stopped')));
          const timer = setTimeout(() => stop(new AiError(499, 'ai_stalled')), AUDIT_LIMIT);
          let rest = '';
          let said = '';
          let hit: LimitHit | null = null;
          let failure: unknown = null;
          child.stdout!.setEncoding('utf8').on('data', (chunk: string) => {
            const lines = (rest + chunk).split(/\r?\n/);
            rest = lines.pop() ?? '';
            for (const l of lines) {
              hit = limitIn(l, () => (cli === 'claude' ? limits.claude : codexLimits(envNow()))) ?? hit;
              try {
                for (const x of activity(l, run.copy)) {
                  // its words are the answer, the last of them; the rest shows that it works
                  if (/^(context \d+$|(usage|doing|tool|retry) \{|(todos|pages|denied) \[)/.test(x) || TOOL.test(x))
                    log(x);
                  else said = x;
                }
              } catch (e) {
                failure = e;
              }
              if (turnDone(l)) failure = null;
            }
          });
          child.stdin!.on('error', () => {});
          child.on('error', (e) => (clearTimeout(timer), audits.delete(child), reject(e)));
          child.on('close', (code) => {
            clearTimeout(timer);
            audits.delete(child);
            if (stopped) return reject(stopped);
            if (hit) return reject(new AiError(429, 'audit_limit'));
            if (failure || code !== 0) return reject(failure ?? new AiError(502, 'audit_failed'));
            resolve(said);
          });
          child.stdin!.end(opts.text);
        });
        const found = findingsIn(answer, run.copy, opts.changes);
        if (!found) throw new AiError(502, 'audit_unread');
        return found;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },

    /**
     * A question beside the work (D203): an AI that only reads, in `cwd`, a session of its own. `from`: the session it
     * goes on from: its own, or a copy of the conversation's (`fork`, Claude Code), which is not touched and may be at
     * work. Returns its answer and its session.
     */
    async side(
      cli: CliName,
      opts: {
        cwd: string;
        text: string;
        from?: { id: string; fork: boolean };
        web: boolean;
        model?: string;
        effort?: string;
        foreign?: boolean;
        /** Told the id of each session made. */
        made?(id: string): void;
      },
      log: Log & { live?(text: string, at: number): void },
      started: (stop: () => void) => void,
    ): Promise<{ answer: string; session: string | null }> {
      const exec = which(cli);
      if (!exec) throw new AiError(400, 'ai_unavailable');
      const { cwd, from } = opts;
      const args =
        cli === 'claude'
          ? [
              ...['-p', '--output-format', 'stream-json', '--verbose'],
              ...['--include-partial-messages', '--permission-mode', 'plan'],
              ...['--tools', ['Read', 'Glob', 'Grep', ...(opts.web ? ['WebSearch', 'WebFetch'] : [])].join(',')],
              ...(opts.web ? ['--allowedTools', 'WebSearch,WebFetch'] : []),
              ...['--setting-sources', opts.foreign ? '' : 'project,local', '--strict-mcp-config'],
              ...(opts.model ? ['--model', opts.model] : []),
              ...(opts.effort ? ['--effort', opts.effort] : []),
              ...(from ? ['--resume', from.id, ...(from.fork ? ['--fork-session'] : [])] : []),
            ]
          : [
              ...(opts.web ? ['--search'] : []),
              ...['exec', '--json'],
              ...(opts.model ? ['-m', opts.model] : []),
              ...(opts.effort ? ['-c', `model_reasoning_effort=${opts.effort}`] : []),
              ...(settings().codexUserConfig ? [] : ['--ignore-user-config', '-c', 'features.plugins=false']),
              ...['-c', 'approval_policy=never'],
              ...(win ? ['-c', 'windows.sandbox=unelevated'] : []),
              ...['--sandbox', 'read-only', '--skip-git-repo-check', '-C', cwd],
              ...(from ? ['resume', from.id] : []),
              '-',
            ];
      return new Promise((resolve, reject) => {
        const child = start(exec, args, cwd);
        audits.add(child);
        let stopped: AiError | null = null;
        const stop = (why: AiError) => {
          stopped ??= why;
          kill(child);
        };
        started(() => stop(new AiError(499, 'ai_stopped')));
        const timer = setTimeout(() => stop(new AiError(499, 'side_long')), AUDIT_LIMIT);
        const over = () => (clearTimeout(timer), audits.delete(child));
        let rest = '';
        let session: string | null = null;
        const said: string[] = [];
        let hit: LimitHit | null = null;
        let failure: unknown = null;
        let words = '';
        child.stdout!.setEncoding('utf8').on('data', (chunk: string) => {
          const lines = (rest + chunk).split(/\r?\n/);
          rest = lines.pop() ?? '';
          for (const l of lines) {
            session = sessionIn(l) ?? session;
            if (session) opts.made?.(session);
            hit = limitIn(l, () => (cli === 'claude' ? limits.claude : codexLimits(envNow()))) ?? hit;
            try {
              if (l.includes('"type":"stream_event"')) {
                const { event: e } = JSON.parse(l);
                if (e.type === 'content_block_start' && e.content_block?.type === 'text') words = '';
                if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') {
                  log.live?.(e.delta.text, words.length);
                  words += e.delta.text;
                }
                continue;
              }
              // its words as it gives them, whatever they begin with; the rest shows that it works
              const own = answerIn(l);
              if (own) {
                said.push(own);
                log(`said ${JSON.stringify(own)}`);
              }
              for (const x of activity(l, cwd)) if (TOOL.test(x) && x !== own) log(`doing ${x}`);
            } catch (e) {
              failure = e;
            }
          }
        });
        child.stdin!.on('error', () => {});
        child.on('error', (e) => (over(), reject(e)));
        child.on('close', (code) => {
          over();
          if (stopped) return reject(stopped);
          if (hit) return reject(new AiError(429, 'side_limit'));
          if (code !== 0) return reject(failure ?? new AiError(502, 'ai_failed'));
          if (!said.length) return reject(new AiError(502, 'side_empty'));
          resolve({ answer: said.join('\n\n'), session });
        });
        child.stdin!.end(opts.text);
      });
    },

    /** Removes sessions made for a side chat, by their ids, from where the CLI keeps them: they go with its tab (D203). */
    forgetSessions(sessions: { cli: CliName; id: string }[]) {
      const roots = {
        claude: path.join(claudeHome(envNow()), 'projects'),
        codex: path.join(envNow().CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions'),
      };
      for (const { cli, id } of sessions) {
        // an id of theirs only: it names the file
        if (!/^[0-9a-f-]{20,80}$/i.test(id)) continue;
        try {
          const named = (f: string) => path.basename(f) === `${id}.jsonl` || f.endsWith(`-${id}.jsonl`);
          for (const f of (fs.readdirSync(roots[cli], { recursive: true }) as string[]).filter(named))
            fs.rmSync(path.join(roots[cli], f), { force: true });
        } catch {
          // none kept
        }
      }
    },

    /** When a run about to start its CLI has done so, or could not. */
    async ready(id: string) {
      const run = runs.get(id);
      if (run?.starting) {
        await run.starting;
        await new Promise((r) => setImmediate(r));
      }
      await run?.opening;
    },

    /** Send a running AI a message (D116): false when it cannot take one now (Codex, or not running). */
    /** Stops one helper of a run at work (D195); whether it could. */
    stopHelper: (id: string, helper: string): boolean => runs.get(id)?.stopHelper?.(helper) ?? false,
    steer(id: string, text: string, files: { path: string; name: string; image: boolean }[] = []): boolean {
      const run = runs.get(id);
      if (!run?.steer) return false;
      return run.steer(plainPaths(attachFiles(run.copy, files).text + text, run.copy));
    },

    /**
     * The files of the project a working copy would hold (D156), as git lists them, without those that hold
     * secrets: what @ offers in a message.
     */
    filesOf(root: string, patterns: string[] = []): string[] {
      const id = `paths-${crypto.randomBytes(6).toString('hex')}`;
      const ignore = ignoreFile(root, id, patterns);
      try {
        const skip = [...SKIP, ...(isTemplate(root) ? [] : SCRATCH_SKIP)];
        return [...listedIn(root, ignore, skip)].filter((f) => !f.endsWith('/') && !isSecretFile(f));
      } finally {
        fs.rmSync(ignore, { force: true });
      }
    },

    /** A run's working copy, while it is kept (to show an image it made, D114). */
    copyOf: (id: string) => runOf(id)?.copy ?? null,

    /** Check a request before its job starts: the CLI is here and signed in, the prompt is sane, no run is going. */
    /** `lane`: the conversation it runs in (D130); a request outside a conversation takes the project's. */
    async check(root: string, cli: string, prompt: string, lane?: string) {
      if (!(CLIS as readonly string[]).includes(cli)) throw new AiError(400, 'ai_unknown');
      const signed = (list?: CliInfo[]) => list?.find((c) => c.name === cli && c.signedIn);
      // signed in when last seen: looked at again beside it, the message does not wait (D184)
      const seen = signed(cache?.clis);
      const now = detect();
      if (seen) now.catch(() => {});
      const info = seen ?? signed(await now);
      if (!info?.signedIn) throw new AiError(400, 'ai_unavailable');
      if (!prompt.trim() || prompt.length > MAX_PROMPT) throw new AiError(400, 'ai_prompt');
      if (busy.has(lane ?? root)) throw new AiError(409, 'ai_busy');
    },

    /** Run the CLI in a copy of the project; returns the run and its changes. */
    async run(
      root: string,
      cli: CliName,
      prompt: string,
      log: Log,
      opts: {
        web?: boolean;
        /** The conversation so far, written before the request (D105). */
        context?: string;
        /** A chat, with no project (D198): its own rules and a closed set of tools. */
        chat?: ChatRun;
        /** Rules of the conversation's own, given with the project's (how the two AIs work together, D116). */
        rules?: string;
        /**
         * The AI's own session (D141). `resume`: carried on when it can be, and then `news`, what this AI has
         * not seen, is sent instead of the rules and the context. `keep`: the session as it now stands.
         */
        session?: { resume?: SessionState; news: string; keep(s: SessionState): void };
        /** An earlier run whose working copy this one carries on (a follow-up, D105). */
        continue?: string | null;
        /** The model and effort picked (D115), checked by harness.ts. */
        model?: string;
        effort?: string;
        /** Fast and the permission picked (D116), checked by harness.ts. */
        speed?: Choice['speed'];
        permission?: Choice['permission'];
        /** Ultracode picked (D120), checked by harness.ts. */
        ultracode?: Choice['ultracode'];
        /** The person's claude.ai connectors switched on for this conversation, and the others to keep off (D116). */
        account?: Account;
        /** A skill picked with / (D115), checked by harness.ts. */
        skill?: string;
        /** The connectors switched on (D115), checked by connectors.ts. */
        connectors?: Connector[];
        /** Whether the AI may run commands in its copy (D115). */
        commands?: boolean;
        /** The Atelier's browser, for the atelier-browser tools (D116): the platform's address and token. */
        browser?: { url: string; token: string; projectId: string; conversation?: string };
        /** Whether the AI waits for the person now (D139): its silence is theirs, and does not stop it. */
        asking?: () => boolean;
        /** The words being written, to put at `at` in those given so far (D149). Codex only gives whole messages. */
        live?: (text: string, at: number) => void;
        /** Takes a command's output too long to go with its line (D195), and says where it is. */
        output?: (text: string) => string | undefined;
        /** The conversation it runs in (D130): runs in different conversations go side by side. */
        lane?: string;
        /** Stop, also while it waits for its turn to run. */
        halt?: AbortSignal;
        /** The name of its working copy's folder: the conversation's id, so each new copy is in the same place (D138). */
        folder?: string;
        /** Files attached to the message (D116): put in the copy's .atelier/, never part of its changes. */
        files?: { path: string; name: string; image: boolean }[];
        /** Files sent or made earlier in the conversation, by either AI (D175). */
        shared?: SharedFile[];
        /** The clashes of the pull request, to solve in .atelier/merge/ (D183). */
        merge?: { path: string; text: Buffer }[];
        /** The project's list of what stays out of its working copies (D135), checked by forge-settings.ts. */
        exclude?: string[];
        /** The project's setup command, run in a new working copy before the AI starts (D135). */
        setup?: string;
        /** The project's check command, which the AI is told about (D135). */
        checks?: string;
        /** The project's variables (D136): in the AI program's environment and its setup command's, nowhere else. */
        vars?: Record<string, string>;
        /** What this run alone changed in the copy (D158), when it ends, however it ends. */
        changed?: (diff: TurnDiff) => void;
        /** The files as it left them (D190), kept as long as the copy is. */
        left?: (at: CopyState) => void;
        /** Its copy is a branch others can write to (D185). */
        foreign?: boolean;
        /** The commit a new copy starts from (D185): a pull request's, not the project as it is. */
        start?: string;
        /** The commands Claude Code may run by itself (D136); Codex's are on or off. */
        allowedCommands?: string[];
        /** The person's word on a command of Codex's (D208), as Claude Code asks for its own through its tool. */
        allow?(command: string, whole: boolean, gone: AbortSignal): Promise<boolean>;
        /** A project from scratch's dev server (D135): the AI is told where it runs. */
        dev?: { command: string; url: string } | null;
      } = {},
    ): Promise<{ run: string; changes: Change[] }> {
      const exec =
        which(cli) ??
        (() => {
          throw new AiError(400, 'ai_unavailable');
        })();
      const lane = opts.lane ?? root;
      busy.add(lane);
      // beyond the platform's cap, a run waits for one to end (D130)
      try {
        await takeSlot(log, opts.halt);
      } catch (e) {
        busy.delete(lane);
        throw e;
      }
      // the rules follow the folder (D126): a template project's, or neutral ones for a project from scratch
      const template = isTemplate(root);
      const earlier = opts.continue ? runOf(opts.continue) : undefined;
      const carried = !!earlier && earlier.root === root && !earlier.child;
      const fresh = (): Run => {
        const id = crypto.randomBytes(8).toString('hex');
        try {
          return {
            id,
            root,
            ...workingCopy(root, id, opts.exclude, opts.folder, opts.start),
            child: null,
            changes: null,
          };
        } catch (e) {
          // no copy could be made: the conversation and the slot are free again
          busy.delete(lane);
          giveSlot();
          throw e;
        }
      };
      const run = carried ? earlier! : fresh();
      run.changes = null;
      runs.set(run.id, run);
      // another platform on the same home folder sees that this one is at work (D138)
      const beat = setInterval(() => {
        const now = new Date();
        if (runsRoot) fs.utimes(recordFile(run.id), now, now, () => {});
      }, HEARTBEAT);
      const startedAt = Date.now();
      // Windows does not go to sleep on it (D158)
      const rest = awake();
      run.before = null;
      let mcp: { claude?: ReturnType<typeof claudeMcp>; codex?: ReturnType<typeof codexMcp> } = {};
      // from here on, whatever fails frees the conversation and its turn to run
      // its copy stays busy while git reads it: nothing may take it, or read it at the same time
      const settled = async () => {
        run.stopSetup = () => {};
        try {
          return await changesSoon(run);
        } finally {
          run.stopSetup = undefined;
        }
      };
      try {
        saveRun(run, { working: true });
        log(`run ${run.id}`);
        const attached = attachFiles(run.copy, opts.files ?? []);
        const shared = shareFiles(run.copy, opts.shared ?? []);
        if (opts.merge) putMerge(run.copy, opts.merge);
        const conns = [
          ...(opts.connectors ?? []),
          ...(opts.browser ? [browserConnector(opts.browser, cli)] : []),
          ...(opts.chat?.past ? [pastConnector(opts.chat.past)] : []),
          ...(opts.chat?.ask ? [browserConnector(opts.chat.ask, cli, 'ask')] : []),
        ];
        mcp = cli === 'claude' ? { claude: claudeMcp(conns) } : { codex: codexMcp(conns) };
        // a new copy is set up first; a follow-up in the same copy is not, unless its setup failed (D135)
        if (opts.setup && (!carried || run.setupFailed || run.bare)) await setUp(run, opts.setup, log, opts.vars);
        const commands = opts.commands === true;
        const version = (cache?.clis ?? (await detect())).find((c) => c.name === cli)?.version ?? '0';
        // Codex through its own live protocol (D208), unless it cannot start that way here
        let live = cli === 'codex' && Date.now() > liveAgain && atLeast(version, LIVE_FROM);
        /** It asks before a command the project does not know, as Claude Code does (D204). */
        const asks = () => live && commands && !opts.chat && !!opts.allow && (opts.permission ?? 'edit') === 'edit';
        const rulesNow = () =>
          (opts.chat?.rules ?? rulesFor(commands, template)) +
          (opts.browser ? (template ? BROWSER_RULE : BROWSER_RULE_SCRATCH + (opts.dev ? devRule(opts.dev) : '')) : '') +
          (opts.checks ? checksRule(opts.checks, commands) : '') +
          (asks() || (cli === 'claude' && commands && !opts.chat && (opts.permission ?? 'edit') === 'edit')
            ? ASKED_RULE
            : '') +
          (cli === 'codex' &&
          !asks() &&
          commands &&
          opts.browser &&
          opts.permission !== 'full' &&
          opts.permission !== 'read'
            ? SANDBOX_RULE(opts.permission === 'auto')
            : '') +
          (opts.web ? WEB_RULE : '') +
          (opts.rules ?? '');
        let rules = rulesNow();
        // Claude Code finds a session by its folder, so one from another folder starts afresh (D141)
        const same = (x: string) => path.resolve(x).toLowerCase() === path.resolve(run.copy).toLowerCase();
        const prior = opts.session?.resume;
        const resumable = prior && (cli === 'codex' || same(prior.folder)) ? prior : undefined;
        /** The message: everything, for a new session; for a resumed one, only what it has not seen. */
        const messageFor = (resumed?: SessionState) => {
          if (!resumed) return `${rules}${opts.context ?? ''}${shared(true)}${attached.text}The request:\n${prompt}`;
          const news =
            (resumed.rules === hash(rules) ? '' : `These rules replace the ones you were given before.\n${rules}`) +
            (resumed.run === run.id ? '' : FRESH_COPY) +
            opts.session!.news +
            shared(false) +
            attached.text;
          return news ? `${news}The request:\n${prompt}` : prompt;
        };
        // what the CLI wrote on its error stream, shown only when the run fails
        let stderr: string[] = [];
        // whether the AI did or said anything in this attempt
        let worked = false;
        /** Codex's threads in this run: its own, and those of the helpers it started. */
        const threads = new Set<string>();
        let state: SessionState | undefined;
        const keep = (change: Partial<SessionState>) => {
          if (!state) return;
          state = { ...state, ...change };
          opts.session?.keep(state);
        };
        // the copy is noted while the CLI starts (D184): the message, before which it does nothing, waits for it
        if (opts.changed)
          run.starting = treeOf(run)
            .catch(() => null)
            .then((tree) => {
              run.before = tree;
              run.starting = undefined;
            });
        const attempt = (resumed?: SessionState) =>
          new Promise<void>((resolve, reject) => {
            const picked = {
              model: opts.model,
              effort: opts.effort,
              speed: opts.speed,
              permission: opts.permission,
              ultracode: opts.ultracode,
            };
            const account = cli === 'claude' ? opts.account : undefined;
            const kept = opts.session ? { resume: resumed?.id } : null;
            const line = opts.chat
              ? chatArgs(
                  ...([cli, run.copy, opts.web === true, picked, mcp, attached.images, !!opts.skill] as const),
                  account ?? { use: [], others: [] },
                  kept,
                )
              : argsFor(
                  cli,
                  run.copy,
                  opts.web === true,
                  picked,
                  mcp,
                  opts.commands === true,
                  attached.images,
                  !!opts.skill,
                  account,
                  cli === 'claude' ? opts.allowedCommands : undefined,
                  kept,
                  opts.foreign,
                );
            const other = live ? liveArgs(line) : null;
            const started = start(exec, other?.args ?? line, run.copy, {
              ...opts.vars,
              ...mcp.codex?.env,
              // its to-do list as one tool, which the page shows: by default it now has four others (2.1.233)
              ...(cli === 'claude'
                ? {
                    CLAUDE_CODE_ENABLE_TASKS: '0',
                    // an answer that ended well is no failure because Auto could not look at one action (D207)
                    CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR: '1',
                  }
                : {}),
            });
            const over = new AbortController();
            const codex = other
              ? codexLive(
                  started,
                  other.params,
                  asks()
                    ? {
                        inside: (f) => isInside(run.copy, f),
                        command: async (c, whole, powershell) =>
                          (powershell && onlyReads(c, run.copy)) || (await opts.allow!(c, whole, over.signal)),
                      }
                    : null,
                  kill,
                )
              : null;
            const child = codex ?? started;
            run.opening = codex?.opened;
            run.child = child;
            // what finds this CLI again if the platform dies: Claude Code's configuration file, Codex's folder
            const temp = mcp.claude?.file ? [mcp.claude.file] : [];
            const mark = temp[0] ? path.basename(temp[0]) : cli === 'codex' ? run.copy : '';
            saveRun(run, {
              working: true,
              temp,
              ...(child.pid && mark ? { child: { pid: child.pid, mark, startedAt: Date.now() } } : {}),
            });
            stderr = [];
            worked = false;
            const before = resumed?.totals;
            const spent = { input: 0, output: 0 };
            /** A usage line, brought down from the whole session to this turn (D141). */
            const ofThisTurn = (line: string) => {
              const u = JSON.parse(line.slice(6)) as {
                input: number;
                output: number;
                cost?: number;
                models?: Record<string, { used: number; window?: number }>;
              };
              const since = (now: number, then = 0) => (now >= then ? now - then : now);
              if (cli === 'codex') {
                keep({ totals: { input: u.input, output: u.output } });
                return { input: since(u.input, before?.input), output: since(u.output, before?.output) };
              }
              // Claude Code: the tokens of each answer (one per message sent to it), the cost of the session
              spent.input += u.input;
              spent.output += u.output;
              const models = Object.entries(u.models ?? {});
              keep({ totals: { cost: u.cost, models: Object.fromEntries(models.map(([m, x]) => [m, x.used])) } });
              const [main] = models
                .map(([m, x]) => ({ m, window: x.window, used: since(x.used, before?.models?.[m]) }))
                .sort((x, y) => y.used - x.used);
              return {
                ...spent,
                ...(u.cost !== undefined ? { cost: since(u.cost, before?.cost) } : {}),
                ...(main ? { model: main.m, window: main.window } : {}),
              };
            };
            // the words being written (D149), sent on a few times a second
            let words = '';
            let sent = 0;
            let soon: NodeJS.Timeout | undefined;
            const push = () => {
              soon = undefined;
              if (words.length > sent) opts.live?.(words.slice(sent), sent);
              sent = words.length;
            };
            /** It said that its service does not answer; its next word, or thought, says that it does (D207). */
            let trying = false;
            const writing = (l: string) => {
              if (!l.startsWith('{') || !l.includes('"type":"stream_event"')) return false;
              if (trying) {
                trying = false;
                log('retry {}');
              }
              const { event: e, parent_tool_use_id: helper } = JSON.parse(l);
              if (helper) return true;
              if (e.type === 'content_block_start' && e.content_block?.type === 'text') [words, sent] = ['', 0];
              if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && words.length < MAX_SAID) {
                words += e.delta.text;
                worked = true;
                soon ??= setTimeout(push, LIVE_EVERY);
              }
              return true;
            };
            /** What was being written is whole now, or never will be. */
            const written = () => {
              clearTimeout(soon);
              soon = undefined;
              const text = words;
              words = '';
              return text.trim();
            };
            const tell = (l: string) => {
              // a helper at work beside the AI ends none of its words
              // nor does its service trying again, which is nothing it did
              if (OF_HELPER.test(l)) return log(l);
              if (l.startsWith('retry {')) {
                trying = true;
                return log(l);
              }
              if (words && !/^context \d+$/.test(l)) written();
              if (l.startsWith('usage {')) return log(`usage ${JSON.stringify(ofThisTurn(l))}`);
              worked = true;
              log(l);
            };
            let pending = 1;
            // its helpers (D195): Claude Code tells of them here, Codex in files of their own
            const helpers = cli === 'claude' ? claudeHelpers() : null;
            const others = cli === 'codex' ? codexHelpers(envNow(), (c, o, x) => tool(c, o, x, opts.output)) : null;
            const looking = others ? setInterval(() => others.look().forEach(tell), LOOK_EVERY) : undefined;
            const helperLines = (l: string) => {
              try {
                return (helpers ?? others)!.read(JSON.parse(l));
              } catch {
                return [];
              }
            };
            /** It has answered and goes on once a helper in the background ends: with an answer more than was asked. */
            let held = false;
            let extra = false;
            let rest = '';
            let failure: unknown = null;
            let hit: LimitHit | null = null;
            // stopped after a long silence (D129); any word from the CLI starts the wait again
            const stall = () => {
              if (opts.asking?.()) {
                idle = setTimeout(stall, limit);
                return;
              }
              run.stalled = true;
              run.child = null;
              kill(child);
            };
            const limit = idleLimit();
            let idle = setTimeout(stall, limit);
            // what it left running in the background (D187): Claude Code stays open for it after its last answer,
            // so a server it started would keep the turn at work. Its files, by task, and those still going
            const files = new Map<string, string>();
            let left: string[] = [];
            let answered = 0;
            let done = false;
            let look: NodeJS.Timeout | undefined;
            let folded: NodeJS.Timeout | undefined;
            const seeLeft = () => {
              look = undefined;
              if (!answered || run.child !== child) return;
              // helper agents and what it has no file of are its own to wait for
              const ours = left.length > 0 && left.every((id) => files.has(id));
              const serves = (id: string) => printed(tailOf(files.get(id)!).split(/\r?\n/)).length > 0;
              if (ours && (Date.now() - answered > LEFT_LIMIT || left.every(serves))) {
                done = true;
                kill(child);
              } else look = setTimeout(seeLeft, LEFT_EVERY);
            };
            /** The last answer is there: the input closes and the CLI finishes, or what it left is looked at. */
            const lastSaid = () => {
              pending = 0;
              if (!child.stdin!.writableEnded) child.stdin!.end();
              answered = Date.now();
              look ??= setTimeout(seeLeft, LEFT_EVERY);
            };
            const hard = setTimeout(() => {
              opts = { ...opts, asking: undefined };
              stall();
            }, HARD_LIMIT);
            const take = (chunk: string) => {
              clearTimeout(idle);
              idle = setTimeout(stall, limit);
              const lines = (rest + chunk).split(/\r?\n/);
              rest = lines.pop() ?? '';
              for (const l of lines) {
                const session = sessionIn(l);
                if (session) threads.add(session);
                const spawned = /"receiver_thread_ids":\[([^\]]*)\]/.exec(l)?.[1];
                for (const [, one] of spawned?.matchAll(/"([\w-]{1,80})"/g) ?? []) threads.add(one!);
                const id = opts.session ? session : null;
                if (id) {
                  state = {
                    ...{ id, run: run.id, folder: run.copy, rules: hash(rules) },
                    ...(resumed?.totals ? { totals: resumed.totals } : {}),
                  };
                  keep({});
                }
                const leaves = cli === 'claude' ? leftIn(l) : null;
                if (leaves?.file) files.set(leaves.file.id, leaves.file.path);
                if (leaves?.tasks) left = leaves.tasks;
                // it took up its work again: a command ended, and it goes on from there
                if (answered && l.includes('"type":"assistant"')) answered = 0;
                // it answers the next message apart
                if (/"subtype":"init"|"type":"(assistant|stream_event)"/.test(l)) clearTimeout(folded);
                // the CLI summed the conversation up to fit: the rules go again with the next message
                if (l.includes('"compact_boundary"')) keep({ rules: '' });
                hit = limitIn(l, () => (cli === 'claude' ? limits.claude : codexLimits(envNow()))) ?? hit;
                try {
                  if (!writing(l)) {
                    helperLines(l).forEach(tell);
                    activity(l, run.copy, opts.output).forEach(tell);
                  }
                } catch (e) {
                  failure = e;
                }
                // it got over what it said before
                if (turnDone(l)) failure = null;
                // each answer ends one message, or several when it took them in
                if (cli === 'claude' && l.includes('"type":"result"')) {
                  if (extra) extra = false;
                  else pending = Math.max(0, pending - 1);
                  clearTimeout(folded);
                  if (helpers!.waits()) held = true;
                  else if (pending <= 0) lastSaid();
                  else folded = setTimeout(lastSaid, FOLDED);
                } else if (held && !helpers!.waits()) {
                  // the last of them ended: the AI says what came of it, or has nothing to add
                  held = false;
                  extra = true;
                  clearTimeout(folded);
                  folded = setTimeout(lastSaid, FOLDED);
                }
              }
            };
            // whole letters, however the output is cut (an accent, an Arabic letter)
            child.stdout!.setEncoding('utf8').on('data', take);
            // a CLI that ends before reading everything: its exit says why
            child.stdin!.on('error', () => {});
            child.stderr!.on('data', (d: Buffer) =>
              stderr.push(
                ...d
                  .toString('utf8')
                  .split(/\r?\n/)
                  .filter((l) => l.trim()),
              ),
            );
            child.on('error', (e) => reject(e));
            child.on('close', (code, signal) => {
              over.abort();
              clearTimeout(idle);
              clearTimeout(hard);
              clearTimeout(look);
              clearTimeout(folded);
              clearInterval(looking);
              if (rest.trim() && !done)
                try {
                  activity(rest, run.copy, opts.output).forEach(tell);
                } catch (e) {
                  failure = e;
                }
              others?.look().forEach(tell);
              (helpers ?? others)!.end().forEach(tell);
              // stopped in the middle of a sentence: what was read stays
              const cut = written();
              if (cut) tell(cut);
              if (run.child === null) return reject(new AiError(499, run.stalled ? 'ai_stalled' : 'ai_stopped'));
              if (codex?.unready) return reject(new Unready(codex.unready));
              if (done && !failure) return resolve();
              if (!signal && !failure && code === 0) return resolve();
              if (hit) return reject(new AiError(429, 'ai_limit', { ...hit }));
              reject(failure ?? failureIn(stderr.findLast((l) => /^error:/i.test(l.trim()))));
            });
            // files named with @ as plain paths, so the CLI does not read them in by itself (D156)
            const message = withSkill(cli, opts.skill, plainPaths(messageFor(resumed), run.copy));
            const go = () => {
              // stopped, or ended by itself, meanwhile
              if (run.child !== child || child.exitCode !== null) return;
              if (cli === 'codex') {
                child.stdin!.end(message);
                if (codex) run.steer = (text) => run.child === child && codex.tell(text);
                return;
              }
              const send = (text: string) =>
                child.stdin!.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`);
              send(message);
              run.steer = (text) => {
                if (child.stdin!.writableEnded || run.child !== child) return false;
                pending += 1;
                send(text);
                return true;
              };
              run.stopHelper = (id) => {
                const task_id = helpers!.taskOf(id);
                if (!task_id || child.stdin!.writableEnded || run.child !== child) return false;
                const request = { subtype: 'stop_task', task_id };
                child.stdin!.write(
                  `${JSON.stringify({ type: 'control_request', request_id: crypto.randomUUID(), request })}\n`,
                );
                return true;
              };
            };
            if (run.starting) void run.starting.then(go);
            else go();
          });
        try {
          const either = (resumed?: SessionState) =>
            attempt(resumed).catch((e) => {
              if (!(e instanceof Unready)) throw e;
              // not that way on this computer: the way it has always been, for this request and the next ones
              console.error(`Codex's live protocol: ${e.message}`);
              liveAgain = Date.now() + LIVE_LATER;
              live = false;
              rules = rulesNow();
              return attempt(resumed);
            });
          await either(resumable).catch((e) => {
            // its session is gone, or cannot be opened: the same request again, with the conversation as text
            if (!resumable || worked || !(e instanceof AiError && ['ai_failed', 'ai_too_long'].includes(e.code)))
              throw e;
            state = undefined;
            return either();
          });
        } catch (e) {
          // the CLI's own diagnostics stay out of the reply, but for a run that failed
          if (!(e instanceof AiError && e.status === 499)) stderr.slice(-12).forEach((l) => log(l));
          throw e;
        }
        if (cli === 'codex' && state) {
          const { context, compacted } = codexSession(envNow(), (state as SessionState).id, startedAt);
          if (context !== undefined) log(`context ${context}`);
          if (compacted) keep({ rules: '' });
        }
        run.child = null;
        run.steer = undefined;
        run.stopHelper = undefined;
        // Codex saves its images in its own folder: those made during the run join the copy (D115)
        if (cli === 'codex') for (const f of codexImagesSince(startedAt, envNow(), threads)) log(`image ${f}`);
        const made = await settled();
        run.changes = made;
        return { run: run.id, changes: made };
      } catch (e) {
        // a run that stops or fails keeps what it did (D129): its copy stays for review, Apply or a follow-up;
        // only a first turn that changed nothing is cleared away
        run.child = null;
        run.steer = undefined;
        run.stopHelper = undefined;
        run.stalled = false;
        // null when git could not say: not known is not nothing, and the copy stays (D202)
        run.changes = await settled().catch(() => null);
        // a copy whose setup failed is kept, so the person can look at it in the terminal (D135)
        if (!carried && run.changes?.length === 0 && !(e instanceof AiError && SETUP_FAILED.includes(e.code)))
          discard(run.id);
        throw e;
      } finally {
        clearInterval(beat);
        rest();
        try {
          await run.starting;
          const tree = run.before && fs.existsSync(run.copy) ? await treeOf(run) : null;
          const diff = tree ? await betweenTrees(run, run.before!, tree) : null;
          if (diff) opts.changed?.(diff);
          if (tree && run.base && runs.has(run.id)) {
            await keepTrees(run, [tree, run.base]);
            opts.left?.({ run: run.id, tree, base: run.base });
          }
        } catch {
          // only a view of the turn: the review has the changes
        }
        mcp.claude?.cleanup();
        if (runs.has(run.id)) saveRun(run, { working: false });
        busy.delete(lane);
        giveSlot();
      }
    },

    /** A run's changes, while its copy is kept (a conversation reopened, D105). */
    changesOf(id: string): Change[] | null {
      const run = runOf(id);
      return run && !run.child && !run.stopSetup ? (run.changes ??= changes(run)) : null;
    },

    /**
     * The project moved while its AI works, by a pull it asked for (D184): the copy follows it, as if it had been made
     * now, with the AI's changes on top. A file both changed is merged; one that clashes stays the AI's, still
     * compared with what it started from, so Apply names it as it would have, until the AI says it has `settled` it.
     * All of it or nothing: `stuck` says why the copy is as it was.
     */
    async follow(
      id: string,
      patterns: string[] = [],
      settled: string[] = [],
      /** The commit it goes to (D185), for a copy of a pull request; the project as it is otherwise. */
      to?: string,
    ): Promise<{ clashes: string[]; stuck?: undefined } | { stuck: string }> {
      const run = runOf(id);
      if (!run?.worktree || !run.base) return { stuck: 'it is a plain copy, not a git worktree' };
      await run.starting;
      const { root, copy, base: from } = run;
      const now = snapshotOf(root, `${id}-now`, run.ignore, patterns, to);
      if (!now) return { stuck: "git could not read the project's files" };
      const index = path.join(os.tmpdir(), `craeftware-follow-${id}`);
      const git = (args: string[], input?: string | Buffer, other = false) => {
        const r = spawnSync('git', ['--literal-pathspecs', ...withIgnore(run), ...args], {
          cwd: copy,
          input,
          windowsHide: true,
          maxBuffer: 256 * 1024 * 1024,
          env: { ...process.env, ...PLATFORM, ...(other ? { GIT_INDEX_FILE: index } : {}) },
        });
        if (r.status !== 0) throw new Error(`git ${args[0]}: ${String(r.stderr).trim()}`);
        return r.stdout.toString('utf8');
      };
      const parts = (out: string) => out.split('\0').filter(Boolean);
      const list = (files: string[]) => files.map((f) => `${f}\0`).join('');
      /** Each file's mode and object in a tree. */
      const entries = (tree: string) =>
        new Map(
          parts(git(['ls-tree', '-r', '-z', '--full-tree', tree])).map((l) => {
            const [mode, , blob] = l.slice(0, l.indexOf('\t')).split(' ');
            return [l.slice(l.indexOf('\t') + 1), `${mode} ${blob}`] as const;
          }),
        );
      /** A tree with some files as given; a file without an entry goes. The other index holds it. */
      const treeWith = (tree: string, files: Map<string, string | undefined>) => {
        git(['read-tree', tree], undefined, true);
        const lines = [...files].map(([f, e]) => `${e ?? `0 ${'0'.repeat(tree.length)}`}\t${f}\0`).join('');
        if (lines) git(['update-index', '-z', '--index-info'], lines, true);
        return git(['write-tree'], undefined, true).trim();
      };
      const at = (f: string) => path.join(copy, f);
      /** The start of the copy, for git. What the AI added stays among its changes, though it is ignored by now. */
      const startAt = (tree: string, commit: string, added: string[]) => {
        git(['read-tree', tree]);
        git(['update-ref', '--no-deref', 'HEAD', commit]);
        if (added.length)
          git(['add', '--force', '--intent-to-add', '--pathspec-from-file=-', '--pathspec-file-nul'], list(added));
      };
      const saved = new Map<string, Buffer | null>();
      let undo = () => {};
      try {
        const moved = parts(git(['diff', '--name-only', '-z', '--no-renames', from, now.tree]));
        const wrote = moved.length ? changes(run).map((c) => c.path) : [];
        const mine = new Set(wrote);
        const [then, next] = [entries(from), entries(now.tree)];
        const plain: string[] = [];
        const clashes: string[] = [];
        const merged = new Map<string, { text: Buffer; was: Buffer; theirs: Buffer }>();
        for (const f of moved) {
          if (!mine.has(f)) {
            plain.push(f);
            continue;
          }
          if (run.clashed?.has(f) && settled.includes(f)) continue;
          const [was, theirs] = [startOf(run, f), startOf({ copy, base: now.tree }, f)];
          const own = linked(copy, f) ? null : fs.readFileSync(at(f));
          if (own && theirs && lf(own).equals(lf(theirs))) {
            plain.push(f);
            continue;
          }
          const both = own && was && theirs && mergeThree(lf(theirs), lf(was), lf(own));
          if (both) merged.set(f, { text: likeEndings(both, own), was, theirs });
          else clashes.push(f);
        }
        // two names for one place (README.md and Readme.md on Windows, a file where the AI made a folder): only one
        // can be in the copy
        const cased = spawnSync('git', ['config', '--type=bool', 'core.ignorecase'], { cwd: copy, encoding: 'utf8' });
        const place = (f: string) => (cased.stdout.trim() === 'true' ? f.toLowerCase() : f);
        const above = (f: string) =>
          f
            .split('/')
            .slice(0, -1)
            .map((_, i, all) => all.slice(0, i + 1).join('/'));
        const there = wrote.filter((f) => fs.existsSync(at(f)));
        const taken = new Map(there.map((f) => [place(f), f]));
        const folders = new Map(there.flatMap((f) => above(place(f)).map((d) => [d, f] as const)));
        const made = fs.readFileSync(run.ignore, 'utf8').split('\n');
        for (const f of plain.filter((x) => next.has(x))) {
          const p = place(f);
          const same = taken.get(p);
          const other =
            (same !== f && same) ||
            folders.get(p) ||
            above(p)
              .map((d) => taken.get(d))
              .find(Boolean);
          if (other) return { stuck: `${f} came with it and cannot be beside your ${other}` };
          // the AI wrote it where git does not look, so it is in no list of its changes
          const hidden = !then.has(f) && !mine.has(f) && !made.includes(anchored(f)) && fs.existsSync(at(f));
          if (hidden && !lf(fs.readFileSync(at(f))).equals(lf(startOf({ copy, base: now.tree }, f) ?? Buffer.alloc(0))))
            return { stuck: `${f} came with it and you already have another one` };
        }
        const base = treeWith(now.tree, new Map(clashes.map((f) => [f, then.get(f)])));
        const commit = git(['commit-tree', base, ...(now.head ? ['-p', now.head] : []), '-m', START]).trim();
        const head = git(['rev-parse', 'HEAD']).trim();
        const added = there.filter((f) => !next.has(f));
        // the files first, each kept as it was until all are there; what git and the review start from, last
        for (const f of [...plain, ...merged.keys()])
          if (!fs.existsSync(at(f))) saved.set(f, null);
          else if (!linked(copy, f)) saved.set(f, fs.readFileSync(at(f)));
        undo = () => {
          for (const [f, text] of saved)
            try {
              if (!text) fs.rmSync(at(f), { force: true });
              else if (!fs.existsSync(at(f)) || !fs.readFileSync(at(f)).equals(text)) {
                fs.mkdirSync(path.dirname(at(f)), { recursive: true });
                fs.writeFileSync(at(f), text);
              }
            } catch (e) {
              console.error(e);
            }
          startAt(
            from,
            head,
            there.filter((f) => !then.has(f)),
          );
        };
        const come = plain.filter((f) => next.has(f) && !next.get(f)!.startsWith('160000'));
        if (come.length) git(['checkout-index', '--force', '-z', '--stdin'], list(come), true);
        for (const f of plain) if (!next.has(f) && !linked(copy, f)) fs.rmSync(at(f), { force: true });
        for (const [f, { text }] of merged) fs.writeFileSync(at(f), text);
        startAt(base, commit, added);
        run.base = base;
        run.clashed = new Set(clashes);
        for (const f of plain) run.touched?.delete(f);
        undo = () => {};
        try {
          const record = readRun(id);
          if (record) keepLast(recordFile(id));
          replaceFile(
            recordFile(id),
            JSON.stringify({ ...record, base, ...(run.touched ? { touched: [...run.touched] } : {}) }),
          );
          // what came with the pull is not what the AI did in this turn (D158)
          if (run.before) {
            const start = { copy, base: run.before };
            const after = new Map(plain.map((f) => [f, next.get(f)]));
            for (const [f, { was, theirs }] of merged) {
              const had = startOf(start, f);
              const both = had && mergeThree(lf(theirs), lf(was), lf(had));
              const blob = both && git(['hash-object', '-w', '--stdin', '--path', f], likeEndings(both, had)).trim();
              after.set(f, blob ? `${next.get(f)!.split(' ')[0]} ${blob}` : next.get(f));
            }
            run.before = treeWith(run.before, after);
          }
        } catch (e) {
          // the copy has followed: only the view of the turn, or its record until the turn ends, is behind
          console.error(e);
        }
        return { clashes };
      } catch (e) {
        console.error(e);
        try {
          undo();
        } catch (again) {
          console.error(again);
        }
        return { stuck: String((e as Error).message ?? e).slice(0, 300) };
      } finally {
        run.changes = null;
        fs.rmSync(index, { force: true, maxRetries: 3 });
      }
    },

    /** A copy's files as they are now, as a moment to start again from (D190). */
    async stateOf(id: string): Promise<CopyState | null> {
      const run = runOf(id);
      if (!run?.base || run.child || !fs.existsSync(run.copy)) return null;
      const tree = await treeOf(run);
      if (!tree) return null;
      await keepTrees(run, [tree, run.base]);
      return { run: id, tree, base: run.base };
    },

    /**
     * Another copy, with the files one had at some moment (D190): what the AI had done by then is its changes, against
     * the same start. `keep`: the other moments it takes along. The first copy is only read. Null when that moment is
     * not there any more.
     */
    async fork(from: CopyState, folder: string, keep: CopyState[] = []): Promise<string | null> {
      const source = runOf(from.run);
      if (!source || !fs.existsSync(source.copy)) return null;
      const id = crypto.randomBytes(8).toString('hex');
      const ignore = path.join(path.dirname(source.ignore), path.basename(source.ignore).replace(source.id, id));
      const run: Run = {
        ...{ id, root: source.root, copy: copyFolder(id, folder), worktree: source.worktree, ignore },
        ...{ base: from.base, bare: true, child: null, changes: null },
        ...(source.touched ? { touched: new Map(source.touched) } : {}),
      };
      const git = (cwd: string, args: string[]) => promisify(execFile)('git', args, { cwd, windowsHide: true });
      try {
        for (const t of [from.tree, from.base]) await git(source.copy, ['cat-file', '-e', `${t}^{tree}`]);
      } catch {
        return null;
      }
      try {
        fs.copyFileSync(source.ignore, ignore);
        if (source.worktree) {
          const at = await git(source.copy, ['rev-parse', 'HEAD']);
          const who = { ...process.env, ...PLATFORM };
          const made = await promisify(execFile)(
            'git',
            ['commit-tree', from.base, '-p', at.stdout.trim(), '-m', START],
            { cwd: source.copy, windowsHide: true, env: who },
          );
          fs.mkdirSync(worktreeRoot, { recursive: true });
          await git(source.root, ['worktree', 'prune']);
          await git(source.root, [
            ...['worktree', 'add', '--detach', '--no-checkout', '--quiet'],
            ...[run.copy, made.stdout.trim()],
          ]);
        } else {
          fs.mkdirSync(run.copy, { recursive: true });
          fs.cpSync(path.join(source.copy, '.git'), path.join(run.copy, '.git'), { recursive: true });
        }
        // its files as they were, then the start they are compared with
        await git(run.copy, ['read-tree', from.tree]);
        await git(run.copy, ['checkout-index', '--all', '--force']);
        await git(run.copy, ['read-tree', from.base]);
        await keepTrees(run, [...new Set([from, ...keep].flatMap((x) => [x.tree, x.base]))]);
        runs.set(id, run);
        saveRun(run, { working: false });
        return id;
      } catch (e) {
        runs.set(id, run);
        discard(id);
        throw e;
      }
    },

    /** What a copy of a commit would hold, as a git tree (D185): without what stays out of every copy. */
    treeAt: (root: string, patterns: string[], commit: string): string | null => {
      const id = `tree-${crypto.randomBytes(6).toString('hex')}`;
      const ignore = ignoreFile(root, id, patterns);
      try {
        return snapshotOf(root, id, ignore, patterns, commit)?.tree ?? null;
      } finally {
        fs.rmSync(ignore, { force: true });
      }
    },

    /** What git shows as changed in the copy, before the AI's version runs in it (D151). */
    marksOf(id: string): string[] | null {
      const run = runOf(id);
      return run && fs.existsSync(run.copy) ? marks(run).map((x) => x.slice(3)) : null;
    },
    /** What the AI's version wrote in the copy since stays out of its changes. */
    leaveOut(id: string, before: string[]) {
      const run = runOf(id);
      if (!run || run.child || !fs.existsSync(run.copy)) return;
      leaveOut(run, 'the dev command', before);
      run.changes = null;
      saveRun(run, { working: false });
    },

    /** The person changed a file of the copy themselves (D188): its changes are read again. */
    edited(id: string) {
      const run = runOf(id);
      if (run && !run.child) run.changes = null;
    },

    /** Whether another platform on the same home folder is at work on it now (D138). */
    elsewhere(id: string) {
      try {
        const r = readRun(id);
        return !!r && elsewhere(r);
      } catch {
        return false;
      }
    },

    /**
     * Sign a CLI in with its own login (D108): Claude Code with the Claude subscription, Codex with
     * ChatGPT, never an API key. It opens the browser; what it prints (an address to open when it
     * cannot) goes to the log. Ends when the CLI does, within five minutes.
     */
    async login(cli: string, log: Log): Promise<{ signedIn: boolean }> {
      if (!(CLIS as readonly string[]).includes(cli)) throw new AiError(400, 'ai_unknown');
      const exec =
        which(cli) ??
        (() => {
          throw new AiError(400, 'ai_not_installed');
        })();
      const args = cli === 'claude' ? ['auth', 'login', '--claudeai'] : ['login'];
      await followed(exec, args, log);
      const info = (await detect(true)).find((c) => c.name === cli);
      return { signedIn: !!info?.signedIn };
    },

    /** Update Claude Code with its own command (D176), as the person asked for a model that needs it. */
    async updateClaude(log: Log): Promise<{ version: string }> {
      const exec = which('claude');
      if (!exec) throw new AiError(400, 'ai_not_installed');
      const code = await followed(exec, ['update'], log);
      const info = (await detect(true)).find((c) => c.name === 'claude');
      if (code !== 0 || !info) throw new AiError(502, 'ai_update_failed');
      return { version: info.version };
    },

    /** Stop a run that is still working. */
    cancel(id: string) {
      const run =
        runs.get(id) ??
        (() => {
          throw new AiError(404, 'ai_run_unknown');
        })();
      const child = run.child;
      run.child = null;
      if (child) kill(child);
      // a setup command at work stops too (D135)
      run.stopSetup?.();
    },

    /**
     * Write the chosen files the rules allow into the project, then drop the copy (D129). Each file is
     * checked against its version when the copy was made: unchanged in the project, the AI's version is
     * written; changed meanwhile, the two are merged line by line (git merge-file); when they clash, or the
     * project removed or added the file meanwhile, nothing is written and the files are named (409
     * ai_apply_conflict) unless `force`, which writes the AI's version over them. What Apply replaces is
     * kept, so `undo` can put it back. A deletion (D206) goes the same way: of the file as the copy had it, no other.
     */
    apply(
      root: string,
      id: string,
      files: string[],
      force = false,
      /** The Apply before it, not committed yet: a file it wrote too is committed with both changes (D148). */
      previous?: string,
      /** The deletions chosen (D206), named apart from the rest: nothing deletes a file by listing it. */
      deletions: string[] = [],
    ): { applied: string[]; deleted: string[]; merged: string[]; undo: string; only: string[] } {
      const run = runOf(id);
      if (!run || run.root !== root) throw new AiError(404, 'ai_run_unknown');
      if (run.child || run.stopSetup) throw new AiError(409, 'ai_busy');
      // kept from an earlier launch (D138), its changes are read again
      run.changes ??= changes(run);
      const plans: {
        path: string;
        target: string;
        now: Buffer | null;
        write: Buffer | null;
        remove?: boolean;
        mode?: number;
        merged: boolean;
      }[] = [];
      const conflicts: string[] = [];
      for (const c of run.changes) {
        if (!c.allowed || !(c.kind === 'deleted' ? deletions : files).includes(c.path)) continue;
        const target = path.join(root, inside(root, c.path));
        const now = readAt(target);
        const base = c.isNew ? null : startOf(run, c.path);
        if (c.kind === 'deleted') {
          // still in the copy: a name that only changed its letters' case, which is one file on Windows
          if (readAt(path.join(run.copy, c.path))) continue;
          // since it was listed, a link took its place or its folder's; or two names git has are one file here, and
          // the other is to stay
          const twin = run.changes.some(
            (x) =>
              x.kind === 'deleted' &&
              x.path !== c.path &&
              x.path.toLowerCase() === c.path.toLowerCase() &&
              !deletions.includes(x.path) &&
              isThere(path.join(root, x.path)),
          );
          if (now && (otherPlace(root, c.path) || twin)) throw new AiError(409, 'ai_apply_other', { files: [c.path] });
          if (now && !(base && lf(now).equals(lf(base)))) conflicts.push(c.path);
          const mode = now && !win ? fs.statSync(target).mode : undefined;
          plans.push({ path: c.path, target, now, write: null, remove: !!now, mode, merged: false });
          continue;
        }
        const mine = fs.readFileSync(path.join(run.copy, c.path));
        // the project's own line endings stay, whichever git gave the copy, unless the AI changed them on purpose
        const kept = !base || endings(mine) === 'mixed' || endings(mine) === endings(base);
        const fit = (b: Buffer) => (now && kept ? likeEndings(b, now) : b);
        const same = (a: Buffer, b: Buffer) => a.equals(b) || lf(a).equals(lf(b));
        let write: Buffer | null = null;
        let merged = false;
        if (now && now.equals(fit(mine)))
          write = null; // already there
        else if (c.isNew ? !now : now && base && same(now, base)) write = fit(mine);
        else if (now && base) {
          const m = mergeThree(lf(now), lf(base), lf(mine));
          if (m) [write, merged] = [likeEndings(m, now), true];
          else conflicts.push(c.path);
        } else conflicts.push(c.path);
        if (conflicts.at(-1) === c.path && force) write = fit(mine);
        plans.push({ path: c.path, target, now, write, merged });
      }
      if (conflicts.length && !force) throw new AiError(409, 'ai_apply_conflict', { files: conflicts });
      // what Apply replaces, kept to undo it: the file as it was (or that it was not there), and what was written
      const dir = path.join(undoRoot, id);
      const earlier = previous && this.canUndo(previous) ? this.appliedFiles(root, previous) : [];
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const kept: UndoFile[] = [];
      plans.forEach((p, i) => {
        if (!p.write && !p.remove) return;
        if (p.now) fs.writeFileSync(path.join(dir, String(i)), p.now);
        // and what was written, for the Commit button, which commits these changes only (D148)
        if (p.write) fs.writeFileSync(path.join(dir, `${i}.after`), p.write);
        const before = earlier.find(
          (f) => f.path === p.path && (f.removed ? !p.now : f.after && p.now?.equals(f.after)),
        );
        if (before?.before) fs.writeFileSync(path.join(dir, `${i}.base`), before.before);
        kept.push({
          path: p.path,
          existed: !!p.now,
          hash: p.write ? sha1(p.write) : '',
          ...(p.remove ? { removed: true, mode: p.mode } : {}),
          ...(before ? { base: before.before ? 'own' : 'none' } : {}),
        });
      });
      fs.writeFileSync(
        path.join(dir, 'undo.json'),
        JSON.stringify({ root, at: new Date().toISOString(), files: kept, slots: plans.map((p) => p.path) }),
      );
      const only = notInGit(
        root,
        plans.filter((p) => p.remove).map((p) => p.path),
      );
      const written: typeof plans = [];
      try {
        // what goes first: a folder can take the place of a file, or a file of a folder
        for (const p of [...plans.filter((x) => x.remove), ...plans.filter((x) => x.write)]) {
          written.push(p);
          putAt(root, p.target, p.write);
        }
      } catch {
        // one file refused (read-only, open in another program): all or nothing, so the others go back
        const lost: typeof plans = [];
        for (const p of [...written].reverse())
          try {
            putAt(root, p.target, p.now, p.mode);
          } catch {
            // the one that refused, most often: it never changed
            if (p.now && !readAt(p.target)?.equals(p.now)) lost.push(p);
          }
        // a file that could not go back is put where the person finds it, out of Clean up's way
        if (lost.length) {
          const folder = path.join(path.dirname(undoRoot), 'rescued', `${id}-${Date.now()}`);
          for (const p of lost) putAt(folder, path.join(folder, inside(root, p.path)), p.now);
          throw new AiError(500, 'ai_apply_rescued', { files: lost.map((p) => p.path), folder });
        }
        fs.rmSync(dir, { recursive: true, force: true });
        throw new AiError(409, 'ai_apply_write', { files: written.slice(-1).map((p) => p.path) });
      }
      discard(id);
      const named = (which: (p: (typeof plans)[number]) => boolean | undefined) =>
        plans.filter(which).map((p) => p.path);
      return {
        applied: plans.map((p) => p.path),
        deleted: named((p) => p.remove),
        merged: named((p) => p.merged),
        undo: id,
        only,
      };
    },

    /**
     * Put back what an Apply replaced (D129). Refused, naming the files, when any was changed since the
     * Apply wrote it, so nothing done afterwards is lost.
     */
    undo(root: string, id: string): { restored: string[] } {
      const dir = path.join(undoRoot, id);
      const file = path.join(dir, 'undo.json');
      if (!fs.existsSync(file)) throw new AiError(404, 'ai_undo_none');
      const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as UndoRecord;
      if (path.resolve(saved.root) !== path.resolve(root)) throw new AiError(404, 'ai_undo_none');
      const target = (p: string) => path.join(root, inside(root, p));
      const all = saved.files.map((f) => {
        const at = target(f.path);
        const was = f.existed ? fs.readFileSync(path.join(dir, String(saved.slots.indexOf(f.path)))) : null;
        const now = readAt(at);
        return { ...f, at, was, now, back: was && now ? was.equals(now) : was === now };
      });
      // one already as it was is no change: an undo cut short goes on (D205)
      const left = all.filter((f) => !f.back);
      const changed = left.filter((f) => (f.removed ? !!f.now : !f.now || sha1(f.now) !== f.hash)).map((f) => f.path);
      if (changed.length) throw new AiError(409, 'ai_undo_changed', { files: changed });
      const written: typeof left = [];
      try {
        // what it had added goes first, for the same reason as in Apply
        for (const f of [...left.filter((x) => !x.was), ...left.filter((x) => x.was)]) {
          written.push(f);
          putAt(root, f.at, f.was, f.mode);
        }
      } catch {
        // all or nothing, as Apply does: the others go back, and it can be tried again
        for (const f of [...written].reverse())
          try {
            putAt(root, f.at, f.now);
          } catch {
            // the one that refused: it never changed
          }
        throw new AiError(409, 'ai_undo_write', { files: written.slice(-1).map((f) => f.path) });
      }
      fs.rmSync(dir, { recursive: true, force: true });
      return { restored: saved.files.map((f) => f.path) };
    },

    /** What an Apply wrote (D148): each file before and after it; `after` null when it is no longer known. */
    appliedFiles(root: string, id: string): AppliedFile[] {
      const dir = path.join(undoRoot, id);
      const read = (name: string) => {
        const f = path.join(dir, name);
        return fs.existsSync(f) ? fs.readFileSync(f) : null;
      };
      let saved: UndoRecord;
      try {
        saved = JSON.parse(fs.readFileSync(path.join(dir, 'undo.json'), 'utf8'));
      } catch {
        throw new AiError(404, 'ai_undo_none');
      }
      if (path.resolve(saved.root) !== path.resolve(root)) throw new AiError(404, 'ai_undo_none');
      const own = saved.files.map((f) => {
        const i = saved.slots.indexOf(f.path);
        // applied before D148: what was written is what the file holds, if nothing changed it since
        const now = () => {
          const file = path.join(root, inside(root, f.path));
          const b = fs.existsSync(file) ? fs.readFileSync(file) : null;
          return b && sha1(b) === f.hash ? b : null;
        };
        const before =
          f.base === 'none' ? null : f.base === 'own' ? read(`${i}.base`) : f.existed ? read(`${i}`) : null;
        if (f.removed) return { path: f.path, before, after: null, removed: true as const };
        return { path: f.path, before, after: read(`${i}.after`) ?? now() };
      });
      const also = (saved.also ?? []).map((p, i) => ({
        path: p,
        before: read(`also-${i}.base`),
        after: read(`also-${i}.after`),
      }));
      return [...own, ...also];
    },
    /** A file of an Apply that Sinopis wrote again after it (the modules index): Undo expects it as it is now (D206). */
    wroteAgain(id: string, file: string, bytes: Buffer) {
      const dir = path.join(undoRoot, id);
      const record = path.join(dir, 'undo.json');
      const saved = JSON.parse(fs.readFileSync(record, 'utf8')) as UndoRecord;
      const of = saved.files.find((f) => f.path === file && !f.removed);
      if (!of) return;
      of.hash = sha1(bytes);
      fs.writeFileSync(path.join(dir, `${saved.slots.indexOf(file)}.after`), bytes);
      fs.writeFileSync(record, JSON.stringify(saved));
    },
    /** A file Sinopis itself wrote because of an Apply (the modules index): committed with it (D148). */
    alsoWrote(id: string, file: AppliedFile) {
      const dir = path.join(undoRoot, id);
      const record = path.join(dir, 'undo.json');
      const saved = JSON.parse(fs.readFileSync(record, 'utf8')) as UndoRecord;
      const i = (saved.also ??= []).push(file.path) - 1;
      if (file.before) fs.writeFileSync(path.join(dir, `also-${i}.base`), file.before);
      if (file.after) fs.writeFileSync(path.join(dir, `also-${i}.after`), file.after);
      fs.writeFileSync(record, JSON.stringify(saved));
    },

    /**
     * The chosen changes of a working copy, for a pull request (D179): each file as the copy started and as it
     * is now. Nothing is written, and the copy stays. `changed`: every file changed there, chosen or not.
     */
    workOf(root: string, id: string, chosen: string[]) {
      const run = runOf(id);
      if (!run || run.root !== root) throw new AiError(404, 'ai_run_unknown');
      if (run.child || run.stopSetup) throw new AiError(409, 'ai_busy');
      run.changes ??= changes(run);
      const files = run.changes
        .filter((c) => c.allowed && chosen.includes(c.path))
        .map((c) => {
          const file = path.join(run.copy, c.path);
          if (c.kind === 'deleted')
            return { path: c.path, before: startOf(run, c.path), after: null, removed: true as const };
          return {
            path: c.path,
            before: c.isNew ? null : startOf(run, c.path),
            after: fs.readFileSync(file) as Buffer | null,
            executable: !win && (fs.statSync(file).mode & 0o111) !== 0,
          };
        });
      return {
        files,
        skipped: run.changes.flatMap((c): { path: string; reason: 'deleted' | 'link' }[] =>
          c.kind === 'deleted'
            ? [{ path: c.path, reason: 'deleted' }]
            : c.reason === 'file_link'
              ? [{ path: c.path, reason: 'link' }]
              : [],
        ),
        changed: run.changes.map((c) => c.path),
      };
    },

    /** What the AI left of the clashes it was given (D183); a file it removed, or made a link of, is not there. */
    mergeOf(id: string, files: string[]): { path: string; text: Buffer }[] {
      const copy = runOf(id)?.copy;
      if (!copy) return [];
      return files.flatMap((f) => {
        const at = path.join('.atelier', 'merge', f);
        return linked(copy, at) ? [] : [{ path: f, text: fs.readFileSync(path.join(copy, at)) }];
      });
    },

    /** Whether an Apply can still be undone. */
    canUndo: (id: string) => fs.existsSync(path.join(undoRoot, id, 'undo.json')),
    /** Forget an Apply's undo (a newer Apply, or the conversation deleted). */
    dropUndo: (id: string) => fs.rmSync(path.join(undoRoot, id), { recursive: true, force: true }),

    discard,

    /** The working copies kept now (D136, Settings → Storage): busy ones are at work (the AI or the setup). */
    copies: () =>
      [...new Set([...runs.keys(), ...savedRuns().map((r) => r.id)])]
        .map(runOf)
        .filter((r): r is Run => !!r)
        .map((r) => ({
          id: r.id,
          root: r.root,
          copy: r.copy,
          worktree: !!r.worktree,
          busy: !!r.child || !!r.stopSetup,
        })),
    /** Whether a kept copy holds changes; true when unsure, so it is never cleared by mistake. */
    hasChanges(id: string) {
      try {
        const r = runOf(id);
        if (!r || r.child || r.stopSetup) return true;
        // as the copy is now, not as the run left it
        return changes(r).length > 0;
      } catch {
        return true;
      }
    },
    /** Whether a name in the copies' folder belongs to a run kept now (D138). */
    holds,
    /** Where the working copies and Apply's undo data live (D130, D129). */
    folders: { worktrees: worktreeRoot, undo: undoRoot },

    /** Stops the CLIs at work: the platform is closing (D138). Their runs come back as stopped. */
    /** Whether the platform is stopping: a run that ends now was cut, not stopped by the person (D207). */
    isClosing: () => closing,
    closeAll() {
      closing = true;
      for (const child of audits) kill(child);
      for (const run of runs.values()) {
        run.stopSetup?.();
        const child = run.child;
        run.child = null;
        if (child) kill(child);
      }
    },

    /**
     * At start (D130, D138): clears the working copies no conversation refers to, and settles the ones
     * that do: a run that was at work when the platform died is stopped, its copy kept. `used`: the runs
     * the conversations refer to, with their project's folder; null when a conversation could not be read,
     * and then nothing is cleared. Copies are looked for in this home folder only, so another platform's
     * on the same computer are never touched. Each project's repository forgets the worktrees that went.
     */
    sweep(roots: string[], used: Map<string, string> | null) {
      if (!homeDir) return;
      // worktrees made before runs were kept on disk are named after their run: taken in
      for (const [id, root] of used ?? []) {
        const copy = path.join(worktreeRoot, id);
        if (root && !runs.has(id) && !readRun(id) && fs.existsSync(path.join(copy, '.git'))) {
          const worktree = fs.statSync(path.join(copy, '.git')).isFile();
          const ignore = path.join(worktreeRoot, `${id}.ignore`);
          saveRun({ id, root, copy, worktree, ignore, child: null, changes: null }, { working: false });
        }
      }
      const { found, whole } = recorded();
      // the folder of a run whose record cannot be read is not a leftover (D202)
      if (!whole) used = null;
      for (const r of found) {
        if (runs.has(r.id) || elsewhere(r)) continue;
        if (used && !used.has(r.id)) discard(r.id);
        else runOf(r.id);
      }
      if (used && fs.existsSync(worktreeRoot))
        for (const name of fs.readdirSync(worktreeRoot))
          if (!holds(name) && !used.has(name)) clear(path.join(worktreeRoot, name));
      for (const root of roots)
        if (fs.existsSync(path.join(root, '.git')))
          spawnSync('git', ['worktree', 'prune'], { cwd: root, windowsHide: true });
    },
  };
}
export type Ai = ReturnType<typeof createAi>;

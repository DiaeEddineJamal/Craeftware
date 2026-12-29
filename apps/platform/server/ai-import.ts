/*
 * Bringing a project's earlier AI work into Forge (DECISIONS.md D127, PLAN-import-ai-history.md): the
 * Claude Code and Codex sessions started in the project's folder on this computer, its instruction
 * files and its own skills. Everything is read from disk, here; nothing is written into the project's
 * folder or the CLIs' homes, and session file paths never go to the page. Cursor and Windsurf keep
 * their chats in formats Craeftware cannot read, and claude.ai and ChatGPT chats are online: the page
 * says so instead.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';
import type { Change, CliName } from './ai.js';
import { SIDE_RULE, titleFrom, type Conversation, type Turn } from './conversations.js';
import { claudeHome, codexHome, skillsUnder, type Skill } from './harness.js';

export type FoundSession = {
  cli: CliName;
  id: string;
  title: string;
  /** When it last changed (the file's time). */
  at: string;
  size: number;
  /** Started in a Claude desktop-app worktree of the project (<root>/.claude/worktrees/*). */
  worktree: boolean;
  /** Held in the CLI's desktop app (Claude Desktop, Codex's in ChatGPT's), which keeps it in the same place. */
  desktop: boolean;
  /** False when this Node cannot decode it (a Codex .zst before Node 22.15). */
  readable: boolean;
  /** Its log on disk: kept on the server, never sent to the page. */
  file: string;
};

/** The caps that keep an imported conversation small (Conversations.list parses every file). */
const MAX_PROMPT = 4000;
const MAX_SAID = 3000;
const MAX_TURN_ACTIONS = 20;
const MAX_TURNS = 200;
const MAX_FILE = 1_000_000;
/** How much of a session's start is read to find where it ran and what it was first asked. */
const HEAD = 256 * 1024;

/** Whether this Node opens a .zst, which Codex makes of its older sessions (22.15 on). */
export const zstd = typeof (zlib as { createZstdDecompress?: unknown }).createZstdDecompress === 'function';

/* ---------- where a session ran */

/** A path as compared: no \\?\ prefix, resolved, and without letter case on Windows. */
function norm(p: string, win: boolean) {
  const x = p.replace(/^\\\\\?\\/, '');
  return win ? path.win32.resolve(x).toLowerCase() : path.posix.resolve(x);
}

/**
 * Whether a session's folder is the project's folder or inside it. Git Bash and WSL spellings
 * (/c/…, /mnt/c/…) are not matched on Windows, and a sibling with the same start (D:\Neru-old) never is.
 */
export function samePlace(root: string, cwd: unknown, win = process.platform === 'win32'): boolean {
  if (typeof cwd !== 'string' || !cwd) return false;
  const clean = cwd.replace(/^\\\\\?\\/, '');
  if (win ? !/^([a-z]:[\\/]|\\\\)/i.test(clean) : !clean.startsWith('/')) return false;
  const p = win ? path.win32 : path.posix;
  const rel = p.relative(norm(root, win), norm(clean, win));
  return rel === '' || (!rel.startsWith('..') && !p.isAbsolute(rel));
}

/** Claude Code's folder name for a path under ~/.claude/projects: every other character becomes "-". */
export const claudeFolderName = (p: string) => p.replace(/[^A-Za-z0-9]/g, '-');

/* ---------- reading */

/** A request someone typed, not a wrapper the CLI or the app added (reminders, command output, AGENTS.md). */
const wrapper = (text: string) =>
  /^\s*</.test(text) ||
  /^# AGENTS\.md instructions/.test(text) ||
  /^Caveat: /.test(text) ||
  /^\[Request interrupted/.test(text);

/** Obvious secrets, replaced before anything is saved (D127, question 6). */
const SECRETS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[hidden]'],
  [/\bsk-[A-Za-z0-9_-]{16,}/g, '[hidden]'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, '[hidden]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[hidden]'],
  [/\bxox[abp]-[A-Za-z0-9-]{10,}/g, '[hidden]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, 'Bearer [hidden]'],
];
export const mask = (text: string) => SECRETS.reduce((t, [re, to]) => t.replace(re, to), text);

/** A session's lines, decompressed when it is a .zst. */
export function lines(file: string): readline.Interface {
  let input: Readable = fs.createReadStream(file);
  if (file.endsWith('.zst')) {
    const decode = (zlib as unknown as { createZstdDecompress(): NodeJS.ReadWriteStream }).createZstdDecompress();
    const raw = input;
    raw.on('error', (e) => decode.emit('error', e));
    input = raw.pipe(decode) as unknown as Readable;
  }
  return readline.createInterface({ input, crlfDelay: Infinity });
}

/**
 * The parsed records of a session's first `HEAD` bytes (after decoding), each line once; `enough` can stop
 * the reading earlier, once the records so far say all that is needed.
 */
async function head(file: string, limit = HEAD, enough?: (records: any[]) => boolean): Promise<any[]> {
  const out: any[] = [];
  let size = 0;
  const rl = lines(file);
  try {
    for await (const line of rl) {
      size += line.length + 1;
      try {
        out.push(JSON.parse(line));
      } catch {
        /* a broken line is skipped */
      }
      if (size > limit || enough?.(out)) break;
    }
  } finally {
    rl.close();
    (rl as unknown as { input: Readable }).input.destroy();
  }
  return out;
}

/** The text a user record carries, if it is a typed request: images become "[image]", tool results are not requests. */
function claudeUserText(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  if (content.some((b) => b?.type === 'tool_result')) return null;
  const parts = content.map((b) => (b?.type === 'text' ? String(b.text ?? '') : b?.type === 'image' ? '[image]' : ''));
  const text = parts.filter(Boolean).join('\n');
  return text || null;
}

const plainClaude = (r: any): string | null => {
  // a compaction's summary is a user record too ("This session is being continued…"), not a request
  if (r?.type !== 'user' || r.isSidechain || r.isMeta || r.isCompactSummary || r.isVisibleInTranscriptOnly) return null;
  const text = claudeUserText(r.message?.content);
  return text && text.trim() && !wrapper(text) ? text.trim() : null;
};

function codexUserText(content: unknown): string | null {
  if (!Array.isArray(content)) return null;
  const text = content
    .map((c) => (c?.type === 'input_text' ? String(c.text ?? '') : c?.type === 'input_image' ? '[image]' : ''))
    .filter(Boolean)
    .join('\n');
  return text.trim() && !wrapper(text) ? text.trim() : null;
}

const plainCodex = (r: any): string | null =>
  r?.type === 'response_item' && r.payload?.type === 'message' && r.payload.role === 'user'
    ? codexUserText(r.payload.content)
    : null;

const claudeDesktop = (records: any[]) => records.some((r) => r?.entrypoint === 'claude-desktop');
const codexDesktop = (meta: any) => /desktop|chatgpt/i.test(String(meta?.originator ?? ''));

const stamp = (file: string) => {
  const s = fs.statSync(file);
  return { at: s.mtime.toISOString(), size: s.size };
};

const isWorktree = (root: string, cwd: string, win = process.platform === 'win32') =>
  samePlace(path.join(root, '.claude', 'worktrees'), cwd, win);

/** The project's Claude Code sessions: its folder, its subfolders and its desktop-app worktrees. */
export async function claudeSessionsFor(root: string, env: NodeJS.ProcessEnv = process.env): Promise<FoundSession[]> {
  const dir = path.join(claudeHome(env), 'projects');
  const win = process.platform === 'win32';
  const want = claudeFolderName(root);
  const same = (a: string, b: string) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
  let folders: string[] = [];
  try {
    folders = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && (same(d.name, want) || same(d.name.slice(0, want.length + 1), `${want}-`)))
      .map((d) => path.join(dir, d.name));
  } catch {
    return [];
  }
  const out: FoundSession[] = [];
  for (const folder of folders) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(folder).filter((f) => /^[\w-]+\.jsonl$/.test(f));
    } catch {
      continue;
    }
    for (const name of names) {
      const file = path.join(folder, name);
      const id = name.replace(/\.jsonl$/, '');
      try {
        const records = await head(file);
        const cwd = records.find((r) => r?.type === 'user' && typeof r.cwd === 'string')?.cwd;
        if (!samePlace(root, cwd)) continue;
        const first = records.map(plainClaude).find((t) => t);
        // a question asked beside some work is not work to bring in (D203)
        if (!first || first.startsWith(SIDE_RULE.slice(0, 60))) continue;
        let title = '';
        try {
          title = String(
            JSON.parse(fs.readFileSync(path.join(folder, id, 'custom-title.json'), 'utf8')).customTitle ?? '',
          );
        } catch {
          title = String(records.findLast((r) => r?.type === 'custom-title')?.customTitle ?? '');
        }
        out.push({
          cli: 'claude',
          id,
          // masked like the rest: a title reaches the page, the job's log and the conversation file
          title: mask(title.trim() || titleFrom(first)).slice(0, 120),
          ...stamp(file),
          worktree: isWorktree(root, cwd),
          desktop: claudeDesktop(records),
          readable: true,
          file,
        });
      } catch {
        /* gone or locked since: not offered */
      }
    }
  }
  return out;
}

/** Codex's session files. */
function codexFiles(home: string): string[] {
  const files: string[] = [];
  const walk = (d: string, left: number) => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && left > 0) walk(p, left - 1);
      else if (e.isFile() && /^rollout-.*\.jsonl(\.zst)?$/.test(e.name)) files.push(p);
    }
  };
  walk(path.join(home, 'sessions'), 4);
  return files;
}

/** The project's Codex sessions: those whose first line says they ran in the folder or inside it. */
export async function codexSessionsFor(root: string, env: NodeJS.ProcessEnv = process.env): Promise<FoundSession[]> {
  const home = codexHome(env);
  const files = codexFiles(home);
  if (!files.length) return [];
  // titles Codex keeps for its threads
  const names = new Map<string, string>();
  try {
    for (const l of fs.readFileSync(path.join(home, 'session_index.jsonl'), 'utf8').split(/\r?\n/)) {
      try {
        const x = JSON.parse(l);
        if (x?.id && x.thread_name) names.set(String(x.id), String(x.thread_name));
      } catch {
        /* skipped */
      }
    }
  } catch {
    /* no index */
  }
  const out: FoundSession[] = [];
  for (const file of files) {
    const fallbackId = path.basename(file).replace(/\.jsonl(\.zst)?$/, '');
    if (file.endsWith('.zst') && !zstd) {
      // this Node cannot decode it: listed, not readable (where it ran can't be told either, so only by name)
      continue;
    }
    try {
      // the first line names the folder; it can be long (Codex's base instructions). Reading stops there when
      // the session ran elsewhere, else at the first typed request (1 MB at most).
      const records = await head(file, 1024 * 1024, (rs) => {
        const meta = rs.find((r) => r?.type === 'session_meta');
        return !!meta && (!samePlace(root, meta.payload?.cwd) || !!plainCodex(rs.at(-1)));
      });
      const meta = records.find((r) => r?.type === 'session_meta')?.payload;
      if (!samePlace(root, meta?.cwd)) continue;
      const first = records.map(plainCodex).find((t) => t);
      if (!first || first.startsWith(SIDE_RULE.slice(0, 60))) continue;
      const id = String(meta?.id ?? fallbackId);
      out.push({
        cli: 'codex',
        id,
        title: mask(names.get(id)?.trim() || titleFrom(first)).slice(0, 120),
        ...stamp(file),
        worktree: false,
        desktop: codexDesktop(meta),
        readable: true,
        file,
      });
    } catch {
      /* broken or gone: not offered */
    }
  }
  return out;
}

/** A folder with sessions (D181): how many each AI has there, how many of them its desktop app held. */
export type HistoryFolder = { path: string; claude: number; codex: number; desktop: number; at: string };

/**
 * The folders of this computer that have sessions, the latest first. One that is gone, or inside `skip`, is
 * left out; a worktree the desktop app made counts for its project.
 */
export async function historyFolders(
  env: NodeJS.ProcessEnv = process.env,
  skip: string[] = [],
): Promise<HistoryFolder[]> {
  const win = process.platform === 'win32';
  const found = new Map<string, HistoryFolder>();
  const add = (cwd: unknown, cli: CliName, desktop: boolean, file: string) => {
    if (typeof cwd !== 'string') return;
    const root = cwd.replace(/^\\\\\?\\/, '').replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, '');
    if (!samePlace(root, root) || skip.some((s) => samePlace(s, root))) return;
    const key = norm(root, win);
    let f = found.get(key);
    if (!f) {
      try {
        if (!fs.statSync(root).isDirectory()) return;
      } catch {
        return;
      }
      found.set(key, (f = { path: path.resolve(root), claude: 0, codex: 0, desktop: 0, at: '' }));
    }
    f[cli]++;
    if (desktop) f.desktop++;
    const { at } = stamp(file);
    if (at > f.at) f.at = at;
  };
  /** A few files at a time; one that is broken or locked is passed over. */
  const read = async (files: string[], one: (file: string) => Promise<void>) => {
    for (let i = 0; i < files.length; i += 8)
      await Promise.all(files.slice(i, i + 8).map((f) => one(f).catch(() => {})));
  };
  const dir = path.join(claudeHome(env), 'projects');
  const list = (d: string) => {
    try {
      return fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return [];
    }
  };
  const claude = list(dir)
    .filter((d) => d.isDirectory())
    .flatMap((d) => list(path.join(dir, d.name)).map((f) => path.join(dir, d.name, f.name)))
    .filter((f) => /[\\/][\w-]+\.jsonl$/.test(f));
  await read(claude, async (file) => {
    // where it ran, and that something was asked in it
    const records = await head(file, HEAD, (rs) => !!plainClaude(rs.at(-1)));
    if (records.some((r) => plainClaude(r)))
      add(records.find((r) => typeof r?.cwd === 'string')?.cwd, 'claude', claudeDesktop(records), file);
  });
  await read(
    codexFiles(codexHome(env)).filter((f) => zstd || !f.endsWith('.zst')),
    async (file) => {
      const records = await head(file, 1024 * 1024, (rs) => !!plainCodex(rs.at(-1)));
      const meta = records.find((r) => r?.type === 'session_meta')?.payload;
      if (records.some((r) => plainCodex(r))) add(meta?.cwd, 'codex', codexDesktop(meta), file);
    },
  );
  return [...found.values()].sort((a, b) => b.at.localeCompare(a.at));
}

/** Every session found for the folder, newest first. */
export async function sessionsFor(root: string, env: NodeJS.ProcessEnv = process.env) {
  const all = [...(await claudeSessionsFor(root, env)), ...(await codexSessionsFor(root, env))];
  return all.sort((a, b) => b.at.localeCompare(a.at));
}

/* ---------- a session as Forge turns */

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A path as Forge shows it: relative to the folder the session ran in (or the project), with "/". */
function relative(root: string, cwd: string, p: unknown): string | null {
  if (typeof p !== 'string' || !p) return null;
  const abs = path.resolve(cwd || root, p);
  for (const base of [cwd, root]) {
    if (!base) continue;
    const rel = path.relative(base, abs);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
  }
  return null;
}

/** A Claude Code tool call as an action line (the TOOL form of conversations.ts), and the file it changed. */
function claudeAction(
  root: string,
  cwd: string,
  name: string,
  input: any,
): { line: string; file?: { path: string; kind: Change['kind'] } } {
  const file = relative(root, cwd, input?.file_path ?? input?.notebook_path);
  const shown = file ?? String(input?.file_path ?? '');
  switch (name) {
    case 'Read':
      return { line: `Read ${shown}` };
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return { line: `${name} ${shown}`, ...(file ? { file: { path: file, kind: 'changed' as const } } : {}) };
    case 'Bash':
      return { line: `Bash ${cut(String(input?.command ?? '').split(/\r?\n/)[0] ?? '', 200)}` };
    case 'Glob':
    case 'Grep':
      return { line: `${name} ${cut(String(input?.pattern ?? ''), 200)}` };
    case 'WebFetch':
      return { line: `WebFetch ${cut(String(input?.url ?? ''), 200)}` };
    case 'WebSearch':
      return { line: `WebSearch ${cut(String(input?.query ?? ''), 200)}` };
    case 'Task':
      return { line: `Task ${cut(String(input?.description ?? ''), 200)}` };
    default:
      return { line: name.startsWith('mcp__') ? `MCP ${name}` : /^[A-Z]\w*$/.test(name) ? name : `MCP ${name}` };
  }
}

/** The files an apply_patch names, as Codex's activity lines and changed files. */
function patchFiles(patch: string) {
  const out: { line: string; file: { path: string; kind: Change['kind'] } }[] = [];
  for (const m of patch.matchAll(/^\*\*\* (Add|Update|Delete) File: (.+)$/gm)) {
    const p = m[2]!.trim().replace(/\\/g, '/');
    const kind = m[1] === 'Add' ? 'added' : m[1] === 'Delete' ? 'deleted' : 'changed';
    out.push({
      line: `${m[1] === 'Add' ? 'add' : m[1] === 'Delete' ? 'delete' : 'edit'} ${p}`,
      file: { path: p, kind },
    });
  }
  return out;
}

type Draft = Turn & { saidText: string };

/** A session's turns, read line by line: requests, answers, tool lines and changed files; never tool output or reasoning. */
export async function readSession(s: Pick<FoundSession, 'cli' | 'file'>, root: string): Promise<Turn[]> {
  const turns: Draft[] = [];
  let current: Draft | null = null;
  let model: string | undefined;
  let effort: string | undefined;
  let cwd = root;
  const start = (prompt: string, at: unknown) => {
    current = {
      id: crypto.randomBytes(6).toString('hex'),
      at: typeof at === 'string' ? at : new Date().toISOString(),
      cli: s.cli,
      prompt: cut(mask(prompt), MAX_PROMPT),
      web: false,
      said: [],
      saidText: '',
      actions: [],
      files: [],
      outcome: 'imported',
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
    };
    turns.push(current);
  };
  const say = (t: Draft, text: string) => {
    const left = MAX_SAID - t.saidText.length;
    if (left <= 0 || !text.trim()) return;
    const piece = cut(mask(text.trim()), left);
    t.said.push(piece);
    t.saidText += piece;
  };
  const act = (t: Draft, line: string, file?: { path: string; kind: Change['kind'] }) => {
    t.actions.push(mask(line));
    if (t.actions.length > MAX_TURN_ACTIONS) t.actions.shift();
    if (file && !t.files.some((f) => f.path === file.path)) t.files.push(file);
  };
  for await (const line of lines(s.file)) {
    let r: any;
    try {
      r = JSON.parse(line);
    } catch {
      continue;
    }
    if (s.cli === 'claude') {
      if (typeof r?.cwd === 'string' && !r.isSidechain) cwd = r.cwd;
      const typed = plainClaude(r);
      if (typed) {
        start(typed, r.timestamp);
        continue;
      }
      const t = current as Draft | null;
      if (!t || r?.type !== 'assistant' || r.isSidechain) continue;
      const m = r.message;
      if (typeof m?.model === 'string' && m.model !== '<synthetic>') t.model = m.model;
      for (const b of Array.isArray(m?.content) ? m.content : []) {
        if (b?.type === 'text') say(t, String(b.text ?? ''));
        else if (b?.type === 'tool_use') {
          const a = claudeAction(root, cwd, String(b.name ?? ''), b.input);
          act(t, a.line, a.file);
        }
      }
    } else {
      const p = r?.payload;
      if (r?.type === 'turn_context') {
        if (typeof p?.model === 'string') model = p.model;
        if (typeof p?.effort === 'string') effort = p.effort;
        if (typeof p?.cwd === 'string') cwd = p.cwd;
        continue;
      }
      if (r?.type !== 'response_item') continue;
      const typed = plainCodex(r);
      if (typed) {
        start(typed, r.timestamp);
        continue;
      }
      const t = current as Draft | null;
      if (!t) continue;
      if (model) t.model = model;
      if (effort) t.effort = effort;
      if (p?.type === 'message' && p.role === 'assistant') {
        for (const c of Array.isArray(p.content) ? p.content : [])
          if (c?.type === 'output_text') say(t, String(c.text ?? ''));
      } else if (p?.type === 'function_call' || p?.type === 'custom_tool_call') {
        const name = String(p.name ?? '');
        let args: any = p.input ?? p.arguments;
        if (typeof args === 'string' && p.type === 'function_call') {
          try {
            args = JSON.parse(args);
          } catch {
            /* as it is */
          }
        }
        const patch = typeof args === 'string' ? args : typeof args?.input === 'string' ? args.input : '';
        if (name === 'apply_patch' || patch.includes('*** Begin Patch')) {
          for (const f of patchFiles(patch)) act(t, f.line, f.file);
        } else if (/shell|exec_command|command/.test(name)) {
          const cmd = Array.isArray(args?.command) ? args.command.join(' ') : String(args?.command ?? args?.cmd ?? '');
          act(t, `Bash ${cut(cmd.split(/\r?\n/)[0] ?? '', 200)}`);
        } else if (name) act(t, `MCP ${name}`);
      }
    }
  }
  // the newest turns, and a conversation file near 1 MB at most
  let kept: Turn[] = turns.slice(-MAX_TURNS).map(({ saidText: _s, ...t }) => t);
  while (kept.length > 1 && JSON.stringify(kept).length > MAX_FILE) kept = kept.slice(1);
  return kept;
}

/** The conversation an imported session becomes: its id comes from the session, so a second import finds it. */
export const importedId = (cli: CliName, session: string) =>
  crypto.createHash('sha1').update(`${cli}:${session}`).digest('hex').slice(0, 12);

export function asConversation(s: Pick<FoundSession, 'cli' | 'id' | 'title' | 'at'>, turns: Turn[]): Conversation {
  const now = new Date().toISOString();
  return {
    id: importedId(s.cli, s.id),
    title: s.title.slice(0, 120),
    createdAt: turns[0]?.at ?? s.at,
    updatedAt: turns.at(-1)?.at ?? s.at,
    turns,
    run: null,
    imported: { cli: s.cli, session: s.id, at: now },
  };
}

/* ---------- instructions, skills, other apps */

export type InstructionFile = {
  file: string;
  /** The characters it adds to the instructions, its heading included. */
  size: number;
  /** The CLIs that already read it by themselves in Forge's working copy. */
  readBy: CliName[];
};

/** The heading a file's text comes under in the project's instructions. */
export const instructionBlock = (file: string, text: string) => `## From ${file}\n\n${mask(text.trim())}`;

/** The folder's instruction files: CLAUDE.md, AGENTS.md, GEMINI.md, .cursorrules and .cursor/rules/*. */
export function instructionFiles(root: string): (InstructionFile & { text: string })[] {
  const names = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.cursorrules'];
  try {
    names.push(
      ...fs
        .readdirSync(path.join(root, '.cursor', 'rules'))
        .filter((f) => /\.mdc?$/i.test(f))
        .sort()
        .map((f) => `.cursor/rules/${f}`),
    );
  } catch {
    /* no Cursor rules */
  }
  const out: (InstructionFile & { text: string })[] = [];
  for (const file of names) {
    try {
      const full = path.join(root, ...file.split('/'));
      if (!fs.statSync(full).isFile()) continue;
      const text = fs.readFileSync(full, 'utf8');
      if (!text.trim()) continue;
      // Claude Code reads CLAUDE.md, and Codex AGENTS.md, by themselves (checked with a real Codex run, D127)
      const readBy: CliName[] = file === 'CLAUDE.md' ? ['claude'] : file === 'AGENTS.md' ? ['codex'] : [];
      out.push({ file, size: instructionBlock(file, text).length + 2, readBy, text });
    } catch {
      /* not there */
    }
  }
  return out;
}

/** The project's own skills: .claude/skills (Claude Code) and .agents/skills (Codex), where each CLI finds them. */
export function projectSkills(root: string): { claude: Skill[]; codex: Skill[] } {
  return {
    claude: skillsUnder(path.join(root, '.claude', 'skills'), 2),
    codex: skillsUnder(path.join(root, '.agents', 'skills'), 2),
  };
}

/** Whether apps Craeftware cannot read are on this computer (only that they are there). */
export function otherApps(env: NodeJS.ProcessEnv = process.env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const there = (...p: string[]) => fs.existsSync(path.join(...p));
  return {
    cursor:
      there(appData, 'Cursor', 'User', 'workspaceStorage') ||
      there(home, 'Library', 'Application Support', 'Cursor') ||
      there(home, '.config', 'Cursor') ||
      there(home, '.cursor'),
    windsurf: there(home, '.codeium', 'windsurf'),
  };
}

/** The prompt of the optional summary into memory (D127, question 7). */
export const SUMMARY_PROMPT =
  'List at most 8 one-line facts worth remembering about this project from these earlier conversations: decisions, conventions, what was built. One fact per line, no numbering, no preamble. No secrets, no personal data.';

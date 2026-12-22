/*
 * The Commit button after Apply (DECISIONS.md D148): commits what that Apply wrote and nothing else. The
 * commit is prepared in an index of its own, so what the person staged stays staged; when a file also
 * holds changes of theirs, only the Apply's are committed (the two are told apart as Apply merges, D129).
 * The project's hooks run as with any commit, and nothing is ever pushed.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AiError } from './ai.js';
import { killCommand } from './commands.js';
import { titleFrom, type Turn } from './conversations.js';

/** A file an Apply wrote: as it was (null: not there) and as written (null: no longer known). */
export type AppliedFile = { path: string; before: Buffer | null; after: Buffer | null };
export type CommitProblem =
  'commit_no_git' | 'commit_merging' | 'commit_detached' | 'commit_locked' | 'commit_no_identity' | 'commit_nothing';
/** `mixed`: it also holds changes of the person that cannot be told apart. */
export type LeftOut = { path: string; reason: 'mixed' | 'gone' | 'ignored' | 'changed' };
export type CommitPlan = {
  problem: CommitProblem | null;
  branch: string | null;
  /** `edited`: the person changed it since; those changes stay uncommitted. */
  files: { path: string; kind: 'added' | 'changed'; edited: boolean }[];
  left: LeftOut[];
};
type Entry = { path: string; full: string; mode: string; blob: string; index: string };

const MAX_MESSAGE = 5000;
/** Hooks can run a project's tests. */
const LIMIT = 10 * 60_000;

/** git in a folder, away from any repository the platform itself was started from. */
const envOf = (extra: NodeJS.ProcessEnv = {}) => {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true' };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete env[k];
  return { ...env, ...extra };
};
const gitIn = (cwd: string) => (args: string[], input?: Buffer | string, extra?: NodeJS.ProcessEnv) => {
  const r = spawnSync('git', args, {
    cwd,
    input,
    env: envOf(extra),
    windowsHide: true,
    maxBuffer: 256 * 1024 * 1024,
  });
  return { ok: r.status === 0, bytes: r.stdout ?? Buffer.alloc(0), text: (r.stdout ?? '').toString().trim() };
};

/** `mine` brought from `base` onto `now`, line by line; null when they overlap, or are not text. */
function merged(now: Buffer, base: Buffer, mine: Buffer): Buffer | null {
  if (now.equals(base) || now.equals(mine)) return mine;
  if (base.equals(mine)) return now;
  if ([now, base, mine].some((b) => b.includes(0))) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-commit-'));
  try {
    const files = [now, base, mine].map((b, i) => {
      const f = path.join(dir, String(i));
      fs.writeFileSync(f, b);
      return f;
    });
    const r = spawnSync('git', ['merge-file', '-p', ...files], { maxBuffer: 256 * 1024 * 1024, windowsHide: true });
    return r.status === 0 ? r.stdout : null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function prepare(root: string, applied: AppliedFile[]) {
  const plan: CommitPlan = { problem: null, branch: null, files: [], left: [] };
  const entries: Entry[] = [];
  const stop = (problem: CommitProblem) => ({ plan: { ...plan, problem }, entries, top: root, head: null });
  const at = gitIn(root)(['rev-parse', '--show-toplevel']);
  if (!at.ok) return stop('commit_no_git');
  const top = path.resolve(at.text);
  const git = gitIn(top);
  const prefix = gitIn(root)(['rev-parse', '--show-prefix']).text;
  const inGit = (name: string) => fs.existsSync(path.resolve(top, git(['rev-parse', '--git-path', name]).text));
  if (['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'].some(inGit))
    return stop('commit_merging');
  const branch = git(['symbolic-ref', '--quiet', '--short', 'HEAD']);
  if (!branch.ok) return stop('commit_detached');
  plan.branch = branch.text;
  if (inGit('index.lock')) return stop('commit_locked');
  if (!git(['var', 'GIT_AUTHOR_IDENT']).ok || !git(['var', 'GIT_COMMITTER_IDENT']).ok)
    return stop('commit_no_identity');
  const head = git(['rev-parse', '--verify', '--quiet', 'HEAD']).text || null;

  // what the last commit, the person's index and .gitignore say of these files, asked once for all of them
  const paths = applied.map((f) => prefix + f.path);
  const table = (out: Buffer) =>
    new Map(
      out
        .toString()
        .split('\0')
        .filter(Boolean)
        .map((l) => [l.slice(l.indexOf('\t') + 1), l.slice(0, l.indexOf('\t')).split(' ')] as const),
    );
  const literal = ['--literal-pathspecs'];
  const inHead = head ? table(git([...literal, 'ls-tree', '-z', head, '--', ...paths]).bytes) : new Map();
  const inIndex = table(git([...literal, 'ls-files', '--stage', '-z', '--', ...paths]).bytes);
  const ignored = new Set(git(['check-ignore', '-z', '--stdin'], paths.join('\0')).bytes.toString().split('\0'));
  const blob = (id: string) => git(['cat-file', 'blob', id]).bytes;
  // already in git's own form, so no filter is applied again
  const raw = (b: Buffer) => git(['hash-object', '-w', '--stdin', '--no-filters'], b).text;

  for (const f of applied) {
    const full = prefix + f.path;
    const leave = (reason: LeftOut['reason']) => plan.left.push({ path: f.path, reason });
    const file = path.join(root, f.path);
    if (!fs.existsSync(file)) {
      leave('gone');
      continue;
    }
    if (!f.after) {
      leave('changed');
      continue;
    }
    const [mode, , id] = (inHead.get(full) ?? []) as (string | undefined)[];
    const staged = inIndex.get(full)?.[1] ?? null;
    if (mode && !mode.startsWith('100')) {
      leave('mixed');
      continue;
    }
    if (!id && !staged && ignored.has(full)) {
      leave('ignored');
      continue;
    }
    const was = id ? blob(id) : null;
    // as git would store it (line endings, filters), so it compares with what it already has
    const stored = (b: Buffer) =>
      was?.equals(b) ? was : blob(git(['hash-object', '-w', '--stdin', `--path=${full}`], b).text);
    const before = f.before && stored(f.before);
    const after = stored(f.after);
    if (was?.equals(after)) continue; // committed already
    // the person had it uncommitted, or had deleted it: committing it would commit that too
    const next = !was === !before ? (was && before ? merged(was, before, after) : after) : null;
    if (!next) {
      leave('mixed');
      continue;
    }
    if (was?.equals(next)) continue;
    const nextId = raw(next);
    // what they staged in it stays staged, on top of the commit
    let index: string | null = nextId;
    if (staged !== (id ?? null)) {
      const kept = staged && was ? merged(blob(staged), was, next) : staged && blob(staged).equals(next) ? next : null;
      index = kept && raw(kept);
      if (!index) {
        leave('mixed');
        continue;
      }
    }
    const runs = process.platform !== 'win32' && (fs.statSync(file).mode & 0o111) !== 0;
    entries.push({ path: f.path, full, mode: mode ?? (runs ? '100755' : '100644'), blob: nextId, index });
    plan.files.push({
      path: f.path,
      kind: id ? 'changed' : 'added',
      edited: !fs.readFileSync(file).equals(f.after),
    });
  }
  if (!plan.files.length) plan.problem = 'commit_nothing';
  return { plan, entries, top, head };
}

/** What a commit would hold now, or why there can be none. */
export const commitPlan = (root: string, applied: AppliedFile[]): CommitPlan => prepare(root, applied).plan;

/** One commit at a time per folder. */
const busy = new Set<string>();

/**
 * Commits what the Apply wrote. `shown`: the files the person was shown; refused when they are no longer
 * those. A failure (a hook's, a signature's) carries what git printed, and leaves everything as it was.
 */
export async function commitApplied(
  root: string,
  applied: AppliedFile[],
  message: string,
  shown?: string[],
): Promise<{ hash: string; branch: string; files: string[] }> {
  const text = message.trim();
  if (!text || text.length > MAX_MESSAGE) throw new AiError(400, 'commit_message');
  if (busy.has(root)) throw new AiError(409, 'commit_busy');
  busy.add(root);
  const index = path.join(os.tmpdir(), `frescokit-commit-${crypto.randomBytes(8).toString('hex')}`);
  try {
    const { plan, entries, top, head } = prepare(root, applied);
    if (plan.problem) throw new AiError(409, plan.problem);
    const files = plan.files.map((f) => f.path);
    if (shown && (shown.length !== files.length || files.some((f) => !shown.includes(f))))
      throw new AiError(409, 'commit_changed');
    const git = gitIn(top);
    const own = { GIT_INDEX_FILE: index };
    const lines = (of: (e: Entry) => string) => entries.map((e) => `${e.mode} ${of(e)}\t${e.full}\0`).join('');
    const ready =
      git(['read-tree', head ?? '--empty'], undefined, own).ok &&
      git(
        ['update-index', '-z', '--index-info'],
        lines((e) => e.blob),
        own,
      ).ok;
    if (!ready) throw new AiError(500, 'commit_failed', { output: '' });
    const { code, output } = await new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = spawn('git', ['commit', '--quiet', '--cleanup=whitespace', '-F', '-'], {
        cwd: top,
        env: envOf(own),
        windowsHide: true,
        detached: process.platform !== 'win32',
      });
      let out = '';
      const take = (d: string) => (out = (out + d).slice(-20_000));
      child.stdout.setEncoding('utf8').on('data', take);
      child.stderr.setEncoding('utf8').on('data', take);
      child.stdin.on('error', () => {});
      const timer = setTimeout(() => killCommand(child), LIMIT);
      child.on('error', (e) => resolve({ code: 1, output: e.message }));
      child.on('close', (c) => {
        clearTimeout(timer);
        resolve({ code: c, output: out.trim() });
      });
      child.stdin.end(text + '\n');
    });
    const hash = git(['rev-parse', '--verify', '--quiet', 'HEAD']).text;
    if (code !== 0 || !hash || hash === head) throw new AiError(409, 'commit_failed', { output });
    // the person's own index follows for these files: at the commit, or their staged changes on top of it. A
    // hook may have rewritten a file (a formatter), so the commit is what counts
    const now = entries.map((e) => {
      const id = git(['rev-parse', '--verify', '--quiet', `${hash}:${e.full}`]).text || e.blob;
      return { ...e, index: e.index === e.blob ? id : e.index };
    });
    git(['update-index', '-z', '--index-info'], now.map((e) => `${e.mode} ${e.index}\t${e.full}\0`).join(''));
    git(['update-index', '-q', '--refresh']);
    return { hash, branch: plan.branch!, files };
  } finally {
    busy.delete(root);
    for (const f of [index, `${index}.lock`]) fs.rmSync(f, { force: true });
  }
}

/** A request's first line as a line of a commit message: without its mentions, a capital first. */
const line = (prompt: string) => {
  const said = titleFrom(prompt.replace(/@(claude|codex)\b(?![./\\-]\w)[,:]?\s*/gi, '').trim());
  return said.charAt(0).toUpperCase() + said.slice(1);
};
/** The message suggested, from the requests that Apply settled; no AI is asked. */
export function commitMessage(title: string, turns: Pick<Turn, 'prompt'>[]): string {
  const all = [...new Set(turns.map((t) => line(t.prompt)).filter(Boolean))];
  // "My notes on your changes:" opens a list of notes (D150) and says nothing of the change
  const telling = all.filter((a) => !/[:：]$/.test(a));
  const asked = telling.length ? telling : all;
  if (asked.length < 2) return asked[0] ?? line(title);
  return `${line(title) || asked[0]}\n\n${asked.map((a) => `- ${a}`).join('\n')}`;
}

/*
 * The Commit button after Apply (DECISIONS.md D148): commits what that Apply wrote and nothing else. The
 * commit is prepared in an index of its own, so what the person staged stays staged; when a file also
 * holds changes of theirs, only the Apply's are committed (the two are told apart as Apply merges, D129).
 * The project's hooks run as with any commit, and nothing is ever pushed.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AiError } from './ai.js';
import { killCommand } from './commands.js';
import { titleFrom, untold, type Turn } from './conversations.js';

/** A file an Apply wrote: as it was (null: not there) and as written (null: no longer known, or `removed`, D206). */
export type AppliedFile = { path: string; before: Buffer | null; after: Buffer | null; removed?: true };
export type CommitProblem =
  'commit_no_git' | 'commit_merging' | 'commit_detached' | 'commit_locked' | 'commit_no_identity' | 'commit_nothing';
/** `mixed`: it also holds changes of the person that cannot be told apart. */
export type LeftOut = { path: string; reason: 'mixed' | 'gone' | 'ignored' | 'changed' };
export type CommitPlan = {
  problem: CommitProblem | null;
  branch: string | null;
  /** `edited`: the person changed it since; those changes stay uncommitted. */
  files: { path: string; kind: 'added' | 'changed' | 'deleted'; edited: boolean }[];
  left: LeftOut[];
};
type Entry = { path: string; full: string; mode: string; blob: string; index: string };

const MAX_MESSAGE = 5000;
/** Hooks can run a project's tests. */
const LIMIT = 10 * 60_000;

/** git in a folder, away from any repository the platform itself was started from. */
export const envOf = (extra: NodeJS.ProcessEnv = {}) => {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true' };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete env[k];
  return { ...env, ...extra };
};
type Said = { ok: boolean; bytes: Buffer; text: string };
/** Never in the way of the server: git starts slowly on a busy Windows, and an Apply can hold many files. */
export const gitIn =
  (cwd: string) =>
  (args: string[], input?: Buffer | string, extra?: NodeJS.ProcessEnv): Promise<Said> =>
    new Promise((resolve) => {
      const child = spawn('git', args, {
        cwd,
        env: envOf(extra),
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const out: Buffer[] = [];
      child.stdout.on('data', (d: Buffer) => out.push(d));
      child.stdin.on('error', () => {});
      const end = (ok: boolean) => {
        const bytes = Buffer.concat(out);
        resolve({ ok, bytes, text: bytes.toString().trim() });
      };
      child.on('error', () => end(false));
      child.on('close', (code) => end(code === 0));
      child.stdin.end(input);
    });
/** A few at a time. */
export async function each<T, R>(list: T[], of: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < list.length; i += 6) out.push(...(await Promise.all(list.slice(i, i + 6).map(of))));
  return out;
}
/** What `git cat-file --batch` printed, by object. */
export function contents(out: Buffer): Map<string, Buffer> {
  const found = new Map<string, Buffer>();
  for (let at = 0; at < out.length;) {
    const end = out.indexOf(10, at);
    if (end < 0) break;
    const [id, , size] = out.subarray(at, end).toString().split(' ');
    at = end + 1;
    if (!size) continue; // "<id> missing"
    found.set(id!, out.subarray(at, at + Number(size)));
    at += Number(size) + 1;
  }
  return found;
}

/**
 * `mine` brought from `base` onto `now`, line by line; null when they overlap, or are not text. With `--ours`,
 * `now` wins where they overlap.
 */
export async function merged(now: Buffer, base: Buffer, mine: Buffer, ...how: string[]): Promise<Buffer | null> {
  if (now.equals(base) || now.equals(mine)) return mine;
  if (base.equals(mine)) return now;
  if ([now, base, mine].some((b) => b.includes(0))) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-commit-'));
  try {
    const files = [now, base, mine].map((b, i) => {
      const f = path.join(dir, String(i));
      fs.writeFileSync(f, b);
      return f;
    });
    const r = await gitIn(dir)(['merge-file', '-p', ...how, ...files]);
    return r.ok ? r.bytes : null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** `ls-tree -z` and `ls-files --stage -z`, by path. */
export const table = (out: Buffer) =>
  new Map(
    out
      .toString()
      .split('\0')
      .filter(Boolean)
      .map((l) => [l.slice(l.indexOf('\t') + 1), l.slice(0, l.indexOf('\t')).split(' ')] as const),
  );

async function prepare(root: string, applied: AppliedFile[]) {
  const plan: CommitPlan = { problem: null, branch: null, files: [], left: [] };
  const entries: Entry[] = [];
  const stop = (problem: CommitProblem) => ({ plan: { ...plan, problem }, entries, top: root, head: null });
  const asked = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'index.lock'];
  const at = await gitIn(root)([
    'rev-parse',
    '--show-toplevel',
    '--show-prefix',
    ...asked.flatMap((name) => ['--git-path', name]),
  ]);
  if (!at.ok) return stop('commit_no_git');
  const [topLine, prefix = '', ...where] = at.bytes.toString().split(/\r?\n/);
  const top = path.resolve(topLine!);
  const git = gitIn(top);
  const there = asked.filter((_, i) => fs.existsSync(path.resolve(root, where[i]!)));
  const [branch, author, committer, last] = await Promise.all([
    git(['symbolic-ref', '--quiet', '--short', 'HEAD']),
    git(['var', 'GIT_AUTHOR_IDENT']),
    git(['var', 'GIT_COMMITTER_IDENT']),
    git(['rev-parse', '--verify', '--quiet', 'HEAD']),
  ]);
  if (there.some((name) => name !== 'index.lock')) return stop('commit_merging');
  if (!branch.ok) return stop('commit_detached');
  plan.branch = branch.text;
  if (there.length) return stop('commit_locked');
  if (!author.ok || !committer.ok) return stop('commit_no_identity');
  const head = last.text || null;

  // what the last commit, the person's index and .gitignore say of these files, asked once for all of them
  const paths = applied.map((f) => prefix + f.path);
  const literal = ['--literal-pathspecs'];
  const [tree, stage, skipped] = await Promise.all([
    head ? git([...literal, 'ls-tree', '-z', head, '--', ...paths]) : null,
    git([...literal, 'ls-files', '--stage', '-z', '--', ...paths]),
    git(['check-ignore', '-z', '--stdin'], paths.join('\0')),
  ]);
  const inHead = table(tree?.bytes ?? Buffer.alloc(0));
  const inIndex = table(stage.bytes);
  const ignored = new Set(skipped.bytes.toString().split('\0'));
  // as git would store them (line endings, filters), so they compare with what it already has
  const storing = applied.flatMap((f) =>
    f.after || f.removed ? [f.before, f.after].map((b) => ({ full: prefix + f.path, b })) : [],
  );
  const ids = new Map<Buffer, string>();
  await each(storing, async ({ full, b }) => {
    if (b) ids.set(b, (await git(['hash-object', '-w', '--stdin', `--path=${full}`], b)).text);
  });
  const wanted = new Set([
    ...ids.values(),
    ...paths.flatMap((full) => [inHead.get(full)?.[2], inIndex.get(full)?.[1]].filter((id) => id !== undefined)),
  ]);
  const held = contents((await git(['cat-file', '--batch'], [...wanted].map((id) => `${id}\n`).join(''))).bytes);
  const blob = (id: string) => {
    const b = held.get(id);
    if (!b) throw new AiError(500, 'commit_failed', { output: '' });
    return b;
  };
  // already in git's own form, so no filter is applied again
  const raw = async (b: Buffer) => (await git(['hash-object', '-w', '--stdin', '--no-filters'], b)).text;

  for (const f of applied) {
    const full = prefix + f.path;
    const leave = (reason: LeftOut['reason']) => plan.left.push({ path: f.path, reason });
    const file = path.join(root, f.path);
    if (f.removed) {
      // there again since, or never committed
      if (fs.existsSync(file)) leave('changed');
      const [mode, , id] = (inHead.get(full) ?? []) as (string | undefined)[];
      const staged = inIndex.get(full)?.[1] ?? null;
      if (fs.existsSync(file) || (!id && !staged)) continue;
      const before = f.before && ids.get(f.before);
      // what the person had changed in it and not committed would go with it
      const as = (x?: string | null) => !x || x === before || !!f.before?.equals(blob(x));
      if (!id || !mode?.startsWith('100') || !before || !as(id) || !as(staged)) {
        leave('mixed');
        continue;
      }
      // what `update-index` takes for a file that goes, as long as the repository's names are
      const none = '0'.repeat(id.length);
      entries.push({ path: f.path, full, mode: '0', blob: none, index: none });
      plan.files.push({ path: f.path, kind: 'deleted', edited: false });
      continue;
    }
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
    // a link or a submodule, in the commit or staged
    if ([mode, inIndex.get(full)?.[0]].some((m) => m && !m.startsWith('100'))) {
      leave('mixed');
      continue;
    }
    if (!id && !staged && ignored.has(full)) {
      leave('ignored');
      continue;
    }
    const was = id ? blob(id) : null;
    // unchanged since the commit, byte for byte: what it holds already, whatever the filters say now
    const stored = (b: Buffer) => (was?.equals(b) ? was : blob(ids.get(b)!));
    const before = f.before && stored(f.before);
    const after = stored(f.after);
    if (was?.equals(after)) continue; // committed already
    // the person had it uncommitted, or had deleted it: committing it would commit that too
    const next = !was === !before ? (was && before ? await merged(was, before, after) : after) : null;
    if (!next) {
      leave('mixed');
      continue;
    }
    if (was?.equals(next)) continue;
    const nextId = next === after ? ids.get(f.after)! : await raw(next);
    // what they staged in it stays staged, on top of the commit
    let index: string | null = nextId;
    if (staged !== (id ?? null)) {
      const kept =
        staged && was ? await merged(blob(staged), was, next) : staged && blob(staged).equals(next) ? next : null;
      index = kept && (await raw(kept));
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
export const commitPlan = async (root: string, applied: AppliedFile[]): Promise<CommitPlan> =>
  (await prepare(root, applied)).plan;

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
  const index = path.join(os.tmpdir(), `craeftware-commit-${crypto.randomBytes(8).toString('hex')}`);
  try {
    const { plan, entries, top, head } = await prepare(root, applied);
    if (plan.problem) throw new AiError(409, plan.problem);
    const files = plan.files.map((f) => f.path);
    if (shown && (shown.length !== files.length || files.some((f) => !shown.includes(f))))
      throw new AiError(409, 'commit_changed');
    const git = gitIn(top);
    const own = { GIT_INDEX_FILE: index };
    const lines = (of: (e: Entry) => string) => entries.map((e) => `${e.mode} ${of(e)}\t${e.full}\0`).join('');
    const ready =
      (await git(['read-tree', head ?? '--empty'], undefined, own)).ok &&
      (
        await git(
          ['update-index', '-z', '--index-info'],
          lines((e) => e.blob),
          own,
        )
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
    const hash = (await git(['rev-parse', '--verify', '--quiet', 'HEAD'])).text;
    if (code !== 0 || !hash || hash === head) throw new AiError(409, 'commit_failed', { output });
    // the person's own index follows for these files: at the commit, or their staged changes on top of it. A
    // hook may have rewritten a file (a formatter), so the commit is what counts
    const made = table(
      (await git(['--literal-pathspecs', 'ls-tree', '-z', hash, '--', ...entries.map((e) => e.full)])).bytes,
    );
    const now = entries.map((e) => {
      const id = made.get(e.full)?.[2] ?? e.blob;
      return { ...e, index: e.index === e.blob ? id : e.index };
    });
    await git(['update-index', '-z', '--index-info'], now.map((e) => `${e.mode} ${e.index}\t${e.full}\0`).join(''));
    await git(['update-index', '-q', '--refresh']);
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
/** What a request that opens a list says first: "Fix this problem:", then a place in the code, then the problem (D189). */
const inList = (prompt: string) => {
  const [, ...rest] = prompt.split(/\r?\n/).map((l) => l.trim());
  const said = rest.find((l) => l && !/^\S+(:\d+(-\d+)?|\.\w+)$/.test(l) && !/[:：]$/.test(l));
  return said ? line(said) : '';
};
/** The message suggested, from the requests that Apply settled; no AI is asked. */
export function commitMessage(named: string, turns: Pick<Turn, 'prompt'>[]): string {
  const title = untold(named);
  const all = [...new Set(turns.map((t) => line(t.prompt)).filter(Boolean))];
  // "My notes on your changes:" opens a list of notes (D150) and says nothing of the change
  const telling = all.filter((a) => !/[:：]$/.test(a));
  const listed = telling.length ? [] : [...new Set(turns.map((t) => inList(t.prompt)).filter(Boolean))];
  const asked = telling.length ? telling : listed.length ? listed : all;
  if (asked.length < 2) return asked[0] ?? line(title);
  return `${line(title) || asked[0]}\n\n${asked.map((a) => `- ${a}`).join('\n')}`;
}

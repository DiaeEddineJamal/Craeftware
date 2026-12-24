/*
 * A conversation's work as a pull request (DECISIONS.md D179), pushed only when the person asks. The commit is
 * made of git objects alone, on top of what GitHub has: the person's folder, branch, index and local commits are
 * never touched, so several conversations can each have theirs. The AI's changes are brought onto that version
 * line by line, as Apply and Commit do; what cannot be is left out by name. Once open, the conversation's later
 * changes go to the same pull request, above whatever others pushed to it. Nothing is ever forced.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AiError } from './ai.js';
import { killCommand } from './commands.js';
import { contents, each, envOf, gitIn, merged, table } from './commit.js';
import { addressOf, parseRemote, without, type Access, type Github, type PullState, type Repo } from './github.js';
import type { Log } from './jobs.js';

/** A file as the AI changed it, one step after the other (an Apply, then what came since). */
export type Step = { before: Buffer | null; after: Buffer | null };
export type Work = {
  files: { path: string; steps: Step[]; executable?: boolean }[];
  /** Changes the pull request does not take, by name (a file the AI deleted). */
  skipped: string[];
  /** The working copy it comes from, and every file changed there: one no longer changed went back. */
  run: string | null;
  changed: string[];
};
/** What the conversation keeps of its pull request. */
export type SavedPull = PullState & {
  repo: Repo;
  fullName: string;
  account: string;
  /** Our last commit on it, and the commit of the base it started from. */
  head: string;
  from: string;
  /**
   * What this conversation last put in each file, as git stores it, apart from what others changed there: the
   * next change is measured from it, so theirs is neither lost nor taken for a clash.
   */
  whole: Record<string, string>;
  run: string | null;
};
export type PrFile = { path: string; kind: 'added' | 'changed' | 'reverted' };
export type PrLeft = { path: string; reason: 'mixed' | 'missing' | 'changed' | 'ignored' | 'deleted' };
export type PrPlan = {
  repo: string;
  private: boolean;
  account: string;
  base: string;
  bases: string[];
  branch: string;
  /** The one it goes to, when the conversation has one open. */
  update: { number: number; url: string } | null;
  files: PrFile[];
  left: PrLeft[];
  /** Commits of the person's branch that GitHub's does not have: the change may count on them. */
  ahead: number;
};

const MAX_TITLE = 250;
const MAX_BODY = 60_000;
/** A pre-push hook can run a project's tests. */
const LIMIT = 10 * 60_000;
const EMPTY = '0'.repeat(40);

type Git = ReturnType<typeof gitIn>;

/** The project's repository, and the remote its pull requests go to. */
async function home(
  root: string,
): Promise<{ top: string; prefix: string; remote: string; repo: Repo; branch: string }> {
  const at = await gitIn(root)(['rev-parse', '--show-toplevel', '--show-prefix']);
  if (!at.ok) throw new AiError(409, 'pr_no_git');
  const [topLine, prefix = ''] = at.bytes.toString().split(/\r?\n/);
  const top = path.resolve(topLine!);
  const git = gitIn(top);
  const [names, here] = await Promise.all([git(['remote']), git(['symbolic-ref', '--quiet', '--short', 'HEAD'])]);
  const remotes = names.text.split(/\r?\n/).filter(Boolean);
  if (!remotes.length) throw new AiError(409, 'pr_no_remote');
  const branch = here.ok ? here.text : '';
  // the branch's own remote, then origin, then the only one
  const own = branch ? (await git(['config', '--get', `branch.${branch}.remote`])).text : '';
  const remote = [own, 'origin'].find((r) => remotes.includes(r)) ?? (remotes.length === 1 ? remotes[0]! : '');
  if (!remote) throw new AiError(409, 'pr_no_remote');
  // as written, then as git rewrites it (insteadOf)
  const [raw, real] = await Promise.all([
    git(['config', '--get', `remote.${remote}.url`]),
    git(['remote', 'get-url', remote]),
  ]);
  const repo = parseRemote(raw.text) ?? parseRemote(real.text);
  if (!repo) throw new AiError(409, 'pr_not_github');
  // a name of ~/.ssh/config, as people with two accounts have
  if (!repo.host.includes('.')) repo.host = (await sshHost(repo.host)) ?? repo.host;
  return { top, prefix, remote, repo, branch };
}
const sshHost = (alias: string) =>
  new Promise<string | null>((resolve) => {
    const child = spawn('ssh', ['-G', alias], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('error', () => resolve(null));
    child.on('close', () => {
      const host = /^hostname (\S+)$/m.exec(out)?.[1]?.toLowerCase();
      resolve(host && host !== alias ? host.replace(/^ssh\.github\.com$/, 'github.com') : null);
    });
  });

/**
 * What lets git reach the repository as the account: a credential helper of its own for that host, which reads
 * the token from the environment, in place of any other the computer has.
 */
const signedIn = (a: Access) => ({
  args: [
    '-c',
    `credential.https://${a.repo.host}.helper=`,
    '-c',
    `credential.https://${a.repo.host}.helper=!f() { test "$1" = get && echo username=x-access-token && echo "password=$SINOPIS_GIT_TOKEN"; }; f`,
  ],
  env: { SINOPIS_GIT_TOKEN: a.token, GCM_INTERACTIVE: 'never' },
});

/** git reaching the network: what it prints comes back, without the token. */
function reach(
  top: string,
  a: Access,
  args: string[],
  log?: Log,
): Promise<{ ok: boolean; out: string; code: number | null }> {
  const as = signedIn(a);
  return new Promise((resolve) => {
    const child = spawn('git', [...as.args, ...args], {
      cwd: top,
      env: envOf(as.env),
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    let out = '';
    const take = (d: string) => {
      const said = without(d, a.token);
      out = (out + said).slice(-20_000);
      if (log) for (const l of said.split(/\r?\n|\r/)) if (l.trim()) log(l.trimEnd());
    };
    child.stdout.setEncoding('utf8').on('data', take);
    child.stderr.setEncoding('utf8').on('data', take);
    child.stdin.end();
    const timer = setTimeout(() => killCommand(child), LIMIT);
    child.on('error', (e) => resolve({ ok: false, out: e.message, code: null }));
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, out: out.trim(), code });
    });
  });
}

const validBranch = async (git: Git, name: string) =>
  !!name && !name.startsWith('-') && (await git(['check-ref-format', `refs/heads/${name}`])).ok;

/** A branch as GitHub has it now, under the remote's own names here; null when it is not there. */
async function fetchBranch(top: string, remote: string, a: Access, branch: string): Promise<string | null> {
  const ref = `refs/remotes/${remote}/${branch}`;
  const git = gitIn(top);
  const url = addressOf(a.repo);
  const there = await reach(top, a, ['ls-remote', '--exit-code', url, `refs/heads/${branch}`]);
  const id = /^([0-9a-f]{40,64})\s+refs\/heads\//m.exec(there.out)?.[1];
  if (!id) {
    // git ends with 2 for "not there"; anything else is a failure to reach it
    if (there.code !== 2) throw new AiError(502, 'pr_offline', { output: there.out });
    return null;
  }
  const got = await reach(top, a, [
    'fetch',
    '--no-tags',
    '--no-write-fetch-head',
    '--quiet',
    url,
    `+refs/heads/${branch}:${ref}`,
  ]);
  if (!got.ok) throw new AiError(502, 'pr_offline', { output: got.out });
  return (await git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])).text || null;
}

type Entry = { full: string; mode: string; blob: string };
type Tree = { mode: string | null; was: Buffer | null; id: string | null };

/** Files of a commit, read together. */
async function filesAt(git: Git, commit: string, paths: string[]): Promise<Map<string, Tree>> {
  const out = new Map<string, Tree>();
  if (!paths.length) return out;
  const listed = table((await git(['--literal-pathspecs', 'ls-tree', '-z', commit, '--', ...paths])).bytes);
  const ids = [...listed.values()].filter((e) => e[1] === 'blob').map((e) => e[2]!);
  const held = contents((await git(['cat-file', '--batch'], ids.map((id) => `${id}\n`).join(''))).bytes);
  for (const p of paths) {
    const e = listed.get(p);
    out.set(p, { mode: e?.[0] ?? null, id: e?.[2] ?? null, was: e ? (held.get(e[2]!) ?? null) : null });
  }
  return out;
}
const same = (a: Buffer | null, b: Buffer | null) => (a && b ? a.equals(b) : a === b);

/** A change brought onto a content, step by step: the result, or why it cannot be. */
async function bring(now: Buffer | null, steps: Step[]): Promise<Buffer | PrLeft['reason']> {
  const last = steps.at(-1)!.after;
  if (!last) return 'changed';
  if (same(now, last)) return last;
  let at = now;
  // a step this content already holds, whole, is behind it
  const done = steps.findLastIndex((s) => same(at, s.after));
  for (const s of steps.slice(done + 1)) {
    if (!s.after) return 'changed';
    if (!s.before) {
      // a new file: nothing may be there, unless it is the same
      if (at && !at.equals(s.after)) return 'mixed';
      at = s.after;
    } else if (!at) return 'missing';
    else {
      const next = await merged(at, s.before, s.after);
      if (!next) return 'mixed';
      at = next;
    }
  }
  return at ?? 'missing';
}

/** The work on top of a commit: its new tree's entries, and what they are for the person. */
async function graft(
  git: Git,
  prefix: string,
  work: Work,
  target: string,
  saved: SavedPull | null,
): Promise<{ entries: Entry[]; files: PrFile[]; left: PrLeft[]; whole: Record<string, string> }> {
  const entries: Entry[] = [];
  const files: PrFile[] = [];
  const whole: Record<string, string> = {};
  const left: PrLeft[] = work.skipped.map((p) => ({ path: p, reason: 'deleted' }));
  // files the pull request changed that the same working copy no longer does: the AI took them back
  const back =
    saved && saved.run && saved.run === work.run
      ? Object.keys(saved.whole).filter((p) => !work.changed.includes(p))
      : [];
  const paths = [...work.files.map((f) => prefix + f.path), ...back.map((p) => prefix + p)];
  const [now, ours, from, skipped] = await Promise.all([
    filesAt(git, target, paths),
    // what is no longer there (git cleans up what no branch holds) is as if never known
    saved
      ? git(
          ['cat-file', '--batch'],
          Object.values(saved.whole)
            .map((id) => `${id}\n`)
            .join(''),
        ).then((r) => contents(r.bytes))
      : new Map<string, Buffer>(),
    saved ? filesAt(git, saved.from, paths) : new Map<string, Tree>(),
    git(['check-ignore', '-z', '--stdin'], paths.join('\0')),
  ]);
  const lately = (p: string) => ours.get(saved?.whole[p] ?? '') ?? null;
  const ignored = new Set(skipped.bytes.toString().split('\0'));
  /** As git stores it: line endings and filters, as for a commit. */
  const store = async (full: string, b: Buffer) => {
    const id = (await git(['hash-object', '-w', '--stdin', `--path=${full}`], b)).text;
    const bytes = id ? contents((await git(['cat-file', '--batch'], `${id}\n`)).bytes).get(id) : undefined;
    if (!bytes) throw new AiError(500, 'pr_failed', { output: '' });
    return bytes;
  };
  const write = async (b: Buffer) => {
    const id = (await git(['hash-object', '-w', '--stdin', '--no-filters'], b)).text;
    if (!id) throw new AiError(500, 'pr_failed', { output: '' });
    return id;
  };

  await each(work.files, async (f) => {
    const full = prefix + f.path;
    const t = now.get(full)!;
    if (t.mode && !t.mode.startsWith('100')) return void left.push({ path: f.path, reason: 'mixed' }); // a link, a submodule
    if (!t.mode && ignored.has(full)) return void left.push({ path: f.path, reason: 'ignored' });
    const steps: Step[] = [];
    for (const s of f.steps)
      steps.push({ before: s.before && (await store(full, s.before)), after: s.after && (await store(full, s.after)) });
    let next: Buffer | PrLeft['reason'] | null = null;
    if (saved) {
      // what this conversation now holds, against what it last put there, onto what is there: so a second
      // change to the same lines is not taken for a clash with the first
      const all = await bring(from.get(full)!.was, steps);
      const mine = lately(f.path);
      if (typeof all !== 'string' && mine) {
        next = t.was ? ((await merged(t.was, mine, all)) ?? 'mixed') : 'missing';
        if (typeof next !== 'string') whole[f.path] = await write(all);
      }
    }
    next ??= await bring(t.was, steps);
    if (typeof next === 'string') return void left.push({ path: f.path, reason: next });
    whole[f.path] ??= await write(next);
    if (same(t.was, next)) return; // there already
    entries.push({ full, mode: t.mode ?? (f.executable ? '100755' : '100644'), blob: await write(next) });
    files.push({ path: f.path, kind: t.was ? 'changed' : 'added' });
  });
  for (const p of back) {
    const full = prefix + p;
    const t = now.get(full)!;
    const start = from.get(full)!;
    if (same(t.was, start.was)) continue;
    // someone else changed it there since: theirs stays
    if (!t.was || !same(t.was, lately(p))) {
      left.push({ path: p, reason: 'mixed' });
      continue;
    }
    if (start.id) entries.push({ full, mode: start.mode!, blob: start.id });
    else entries.push({ full, mode: '0', blob: EMPTY });
    files.push({ path: p, kind: 'reverted' });
  }
  const order = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : 1);
  return { entries, files: files.sort(order), left: left.sort(order), whole };
}

/** The commit, made of objects alone: no hook of a commit runs, no file is written in the folder. */
async function commitOn(git: Git, parent: string, entries: Entry[], message: string): Promise<string> {
  const index = path.join(os.tmpdir(), `frescokit-pr-${crypto.randomBytes(8).toString('hex')}`);
  const own = { GIT_INDEX_FILE: index };
  try {
    const lines = entries.map((e) => `${e.mode} ${e.blob}\t${e.full}\0`).join('');
    const ready =
      (await git(['read-tree', parent], undefined, own)).ok &&
      (await git(['update-index', '-z', '--index-info'], lines, own)).ok;
    const tree = ready ? (await git(['write-tree'], undefined, own)).text : '';
    if (!tree) throw new AiError(500, 'pr_failed', { output: '' });
    // signed when the person's commits are
    const sign = (await git(['config', '--type=bool', '--get', 'commit.gpgsign'])).text === 'true' ? ['-S'] : [];
    const made = await git(['commit-tree', ...sign, tree, '-p', parent, '-F', '-'], `${message.trim()}\n`);
    if (!made.ok || !made.text) throw new AiError(409, sign.length ? 'pr_not_signed' : 'pr_failed', { output: '' });
    return made.text;
  } finally {
    for (const f of [index, `${index}.lock`]) fs.rmSync(f, { force: true });
  }
}

/** A branch's name from the conversation's title: Latin letters and digits, or the conversation's id. */
export function branchName(title: string, cid: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return `sinopis/${slug.length > 2 ? slug : cid.slice(0, 8)}`;
}

async function freeBranch(top: string, a: Access, wanted: string): Promise<string> {
  const r = await reach(top, a, ['ls-remote', addressOf(a.repo), `refs/heads/${wanted}`, `refs/heads/${wanted}-*`]);
  if (!r.ok) throw new AiError(502, 'pr_offline', { output: r.out });
  const taken = new Set([...r.out.matchAll(/refs\/heads\/(\S+)/g)].map((m) => m[1]!));
  let name = wanted;
  for (let n = 2; taken.has(name); n++) name = `${wanted}-${n}`;
  return name;
}

export type PrRequest = { cid: string; title: string; work: Work; saved: SavedPull | null };

/** Everything a pull request needs, read afresh from GitHub: the plan the person sees, and what makes it. */
async function prepare(gh: Github, root: string, req: PrRequest, base?: string) {
  const at = await home(root);
  const git = gitIn(at.top);
  const [author, committer] = await Promise.all([
    git(['var', 'GIT_AUTHOR_IDENT']),
    git(['var', 'GIT_COMMITTER_IDENT']),
  ]);
  if (!author.ok || !committer.ok) throw new AiError(409, 'commit_no_identity');
  const a = await gh.access(at.repo);
  // the one the conversation has, while it is open and in this repository
  let saved = req.saved && req.saved.fullName.toLowerCase() === a.fullName.toLowerCase() ? req.saved : null;
  const state = saved ? await gh.read(a, saved.number) : null;
  let target: string | null = null;
  if (saved && state?.state === 'open') {
    target = await fetchBranch(at.top, at.remote, a, saved.branch);
  }
  if (!target) saved = null;

  let into = saved?.base ?? base ?? '';
  const bases = [...new Set([at.branch, a.defaultBranch].filter(Boolean))];
  let from = saved?.from ?? null;
  if (!saved) {
    if (into && !(await validBranch(git, into))) throw new AiError(400, 'pr_no_base');
    // the person's branch when GitHub has it, or the repository's own
    for (const b of into ? [into] : bases) {
      from = await fetchBranch(at.top, at.remote, a, b);
      into = b;
      if (from) break;
    }
    if (!from) throw new AiError(409, 'pr_no_base');
    target = from;
  }
  const { entries, files, left, whole } = await graft(git, at.prefix, req.work, target!, saved);
  const ahead = Number((await git(['rev-list', '--count', `${from}..HEAD`])).text) || 0;
  return { at, git, a, saved, state, into, bases, from: from!, target: target!, entries, files, left, whole, ahead };
}

export async function pullPlan(gh: Github, root: string, req: PrRequest, base?: string): Promise<PrPlan> {
  const p = await prepare(gh, root, req, base);
  // the branches offered are those GitHub has
  const bases: string[] = [];
  for (const b of p.saved ? [p.into] : p.bases)
    if (b === p.into || (await fetchBranch(p.at.top, p.at.remote, p.a, b))) bases.push(b);
  if (!bases.includes(p.into)) bases.unshift(p.into);
  return {
    repo: p.a.fullName,
    private: p.a.private,
    account: p.a.account,
    base: p.into,
    bases,
    branch: p.saved?.branch ?? (await freeBranch(p.at.top, p.a, branchName(req.title, req.cid))),
    update: p.saved ? { number: p.saved.number, url: p.saved.url } : null,
    files: p.files,
    left: p.left,
    ahead: p.ahead,
  };
}

/** One at a time per repository folder. */
const busy = new Set<string>();

/**
 * Pushes the work and opens the pull request, or adds to the one that is open. `shown`: the plan the person
 * agreed to; refused when it is no longer that one (another repository, account, base or list of files).
 */
export async function pullRequest(
  gh: Github,
  root: string,
  req: PrRequest,
  asked: {
    title: string;
    body: string;
    draft: boolean;
    shown: Pick<PrPlan, 'repo' | 'account' | 'base' | 'update'> & { files: string[] };
  },
  log: Log,
): Promise<SavedPull> {
  const title = asked.title.trim();
  if (!title || title.length > MAX_TITLE || /[\r\n]/.test(title) || asked.body.length > MAX_BODY)
    throw new AiError(400, 'pr_text');
  if (busy.has(root)) throw new AiError(409, 'commit_busy');
  busy.add(root);
  try {
    log('step prepare');
    const p = await prepare(gh, root, req, asked.shown.base);
    const names = p.files.map((f) => f.path);
    const { shown } = asked;
    const other =
      p.a.fullName !== shown.repo ||
      p.a.account !== shown.account ||
      p.into !== shown.base ||
      (p.saved?.number ?? 0) !== (shown.update?.number ?? 0) ||
      names.length !== shown.files.length ||
      names.some((f) => !shown.files.includes(f));
    if (other) throw new AiError(409, 'commit_changed');
    if (!names.length) throw new AiError(409, 'pr_nothing');
    const hash = await commitOn(p.git, p.target, p.entries, p.saved ? title : `${title}\n\n${asked.body}`);
    const branch = p.saved?.branch ?? (await freeBranch(p.at.top, p.a, branchName(req.title, req.cid)));
    const url = addressOf(p.a.repo);
    log(`step push ${branch}`);
    // a lease on what was read: a new branch must not be there, an open one must not have moved. Never a force:
    // the commit is on top of what is there
    const lease = `--force-with-lease=refs/heads/${branch}:${p.saved ? p.target : ''}`;
    const pushed = await reach(p.at.top, p.a, ['push', lease, url, `${hash}:refs/heads/${branch}`], log);
    if (!pushed.ok) {
      const moved = /stale info|fetch first|non-fast-forward/.test(pushed.out);
      throw new AiError(409, moved ? 'pr_moved' : 'pr_push_failed', { output: pushed.out });
    }
    await p.git(['update-ref', `refs/remotes/${p.at.remote}/${branch}`, hash]);
    const keep = { repo: p.a.repo, fullName: p.a.fullName, account: p.a.account, head: hash, from: p.from };
    if (p.saved)
      return {
        ...p.saved,
        ...p.state!,
        ...keep,
        whole: { ...p.saved.whole, ...p.whole },
        run: req.work.run,
      };
    log('step open');
    try {
      const made = await gh.open(p.a, { branch, base: p.into, title, body: asked.body, draft: asked.draft });
      return { ...made, ...keep, whole: p.whole, run: req.work.run };
    } catch (e) {
      // GitHub said no: the branch just made goes, while it is still ours. When no one knows, it stays
      if (e instanceof AiError && e.code === 'pr_refused' && !(e.details as { unsure?: boolean }).unsure)
        await reach(p.at.top, p.a, [
          'push',
          `--force-with-lease=refs/heads/${branch}:${hash}`,
          url,
          `:refs/heads/${branch}`,
        ]);
      throw e;
    }
  } finally {
    busy.delete(root);
  }
}

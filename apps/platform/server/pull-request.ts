/*
 * A conversation's work as a pull request (DECISIONS.md D179), pushed only when the person asks. The commit is
 * made of git objects alone, on top of what GitHub has: the person's folder, branch, index and local commits are
 * never touched, so several conversations can each have theirs. The AI's changes are brought onto that version
 * line by line, as Apply and Commit do; what cannot be is left out by name. Once open, the conversation's later
 * changes go to the same pull request, above whatever others pushed to it.
 *
 * What it should hold of a file is made again each time: the file as it was when the conversation first sent it,
 * then every change of the AI that still stands, from its Applies and the copy that waits. An update is the
 * difference between that and what was sent last, brought onto what the branch holds: so what the AI took back or
 * the person undid goes, and what others put there stays.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AiError } from './ai.js';
import { killCommand } from './commands.js';
import { contents, each, envOf, gitIn, merged, table } from './commit.js';
import { parseRemote, without, type Access, type Github, type PullState, type Repo } from './github.js';
import type { Log } from './jobs.js';

/** One change of a file by the AI, from its working copy's start to what it left; `id`: the Apply it was in. */
export type Step = { before: Buffer | null; after: Buffer | null; id?: string };
export type Work = {
  /** Every change of the conversation that stands, in order: its Applies, then the copy that waits. */
  files: { path: string; steps: Step[]; executable?: boolean }[];
  /** Changes the pull request does not take, by name. */
  skipped: { path: string; reason: 'deleted' | 'link' | 'changed' }[];
  /** Files left as the pull request has them: changed in the copy and not chosen, or no longer known. */
  held: string[];
  /** The Applies that were committed: on GitHub already once their commit is. */
  commits: { id: string; hash: string; files: string[] }[];
};
/**
 * The conversation's side of a file it sent, as git objects: what it last put there, the content its changes were
 * brought onto the first time (null: no such file), and the Applies that content held already.
 */
type Own = { blob: string; on: string | null; out: string[] };
/** Its pull request once pushed: the commit, the base it started from, and its side of each file. */
type Pushed = {
  repo: Repo;
  repoId: number;
  fullName: string;
  account: string;
  branch: string;
  base: string;
  head: string;
  from: string;
  own: Record<string, Own>;
};
/** What the conversation keeps of its pull request, and of a push whose end is not known yet. */
export type SavedPull = PullState & Pushed;
export type TriedPull = Pushed;

export type PrFile = { path: string; kind: 'added' | 'changed' | 'reverted' };
export type PrLeft = { path: string; reason: 'mixed' | 'missing' | 'changed' | 'ignored' | 'deleted' | 'link' };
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
  /** All that would be sent and where, in one mark: asked for again before anything is. */
  print: string;
};

const MAX_TITLE = 250;
const MAX_BODY = 60_000;
/** A pre-push hook can run a project's tests. */
const LIMIT = 10 * 60_000;
const NONE = '0'.repeat(40);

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
  // the host can be a name of ~/.ssh/config, as people with two accounts have
  if (repo.ssh && repo.host !== 'github.com') repo.host = (await sshHost(repo.host)) ?? repo.host;
  return { top, prefix, remote, repo, branch };
}
export const sshHost = (alias: string) =>
  new Promise<string | null>((resolve) => {
    const child = spawn('ssh', ['-G', '--', alias], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('error', () => resolve(null));
    child.on('close', () => {
      const host = /^hostname (\S+)\r?$/m.exec(out)?.[1]?.toLowerCase();
      resolve(host ? host.replace(/^ssh\.github\.com$/, 'github.com') : null);
    });
  });

/**
 * What lets git reach the repository as the account: a credential helper for that host alone, in place of any
 * other the computer has, which asks `gh` for the token when git wants it. The token is in no argument, no
 * setting and no environment, so the hooks a push runs do not get it. The address is pinned: the person's
 * insteadOf rules would send it elsewhere, or as another account, than the window says.
 */
const signedIn = (a: Access, url: string) => ({
  args: [
    ...['-c', `url.${url}.insteadOf=${url}`, '-c', `url.${url}.pushInsteadOf=${url}`],
    // asked before anything else, so a .netrc of the computer does not answer for another account
    ...['-c', 'http.proactiveAuth=basic', '-c', `credential.https://${a.repo.host}.helper=`],
    '-c',
    `credential.https://${a.repo.host}.helper=!f() { test "$1" = get || exit 0; echo username=x-access-token; echo "password=$(gh auth token --hostname "$SINOPIS_GH_HOST" --user "$SINOPIS_GH_USER" || gh auth token --hostname "$SINOPIS_GH_HOST")"; }; f`,
  ],
  env: { SINOPIS_GH_HOST: a.repo.host, SINOPIS_GH_USER: a.account, GCM_INTERACTIVE: 'never' },
});

/**
 * git reaching the network, as an account or, without one, as the computer has it: what it prints comes back line
 * by line, and whole at the end, without the token. `silence`: it is ended after ten minutes without a word, instead
 * of ten minutes in all.
 */
export function reach(
  top: string,
  a: Access | null,
  url: string,
  args: string[],
  log?: Log,
  silence = false,
): Promise<{ ok: boolean; out: string; code: number | null }> {
  const as = a ? signedIn(a, url) : { args: [], env: { GCM_INTERACTIVE: 'never' } };
  const token = a?.token ?? '';
  return new Promise((resolve) => {
    const child = spawn('git', [...as.args, ...args], {
      cwd: top,
      env: envOf(as.env),
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    let out = '';
    const say = (line: string) => {
      // whole lines only: a token cut in two would pass unseen
      const l = without(line, token).trimEnd();
      if (!l.trim()) return;
      out = `${out}${l}\n`.slice(-20_000);
      log?.(l);
    };
    const reader = () => {
      let rest = '';
      return {
        take: (d: string) => {
          if (silence) timer.refresh();
          const lines = (rest + d).split(/\r?\n|\r/);
          rest = lines.pop()!;
          lines.forEach(say);
        },
        end: () => say(rest),
      };
    };
    const [stdout, stderr] = [reader(), reader()];
    child.stdout.setEncoding('utf8').on('data', stdout.take);
    child.stderr.setEncoding('utf8').on('data', stderr.take);
    child.stdin.end();
    const timer = setTimeout(() => killCommand(child), LIMIT);
    child.on('error', (e) => resolve({ ok: false, out: e.message, code: null }));
    child.on('close', (code) => {
      clearTimeout(timer);
      stdout.end();
      stderr.end();
      resolve({ ok: code === 0, out: without(out, token).trim(), code });
    });
  });
}

const validBranch = async (git: Git, name: string) =>
  !!name && !name.startsWith('-') && (await git(['check-ref-format', `refs/heads/${name}`])).ok;

/** A branch as GitHub has it now, under the remote's own names here; null when it is not there. */
async function fetchBranch(
  top: string,
  remote: string,
  a: Access,
  url: string,
  branch: string,
): Promise<string | null> {
  const ref = `refs/remotes/${remote}/${branch}`;
  const git = gitIn(top);
  const there = await reach(top, a, url, ['ls-remote', '--exit-code', url, `refs/heads/${branch}`]);
  if (!/^[0-9a-f]{40,64}\s+refs\/heads\//m.test(there.out)) {
    // git ends with 2 for "not there"; anything else is a failure to reach it
    if (there.code !== 2) throw new AiError(502, 'pr_offline', { output: there.out });
    return null;
  }
  const how = ['--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', '--quiet'];
  const got = await reach(top, a, url, ['fetch', ...how, url, `+refs/heads/${branch}:${ref}`]);
  if (!got.ok) throw new AiError(502, 'pr_offline', { output: got.out });
  return (await git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])).text || null;
}

type Entry = { full: string; mode: string; blob: string };
type At = { mode: string | null; id: string | null; was: Buffer | null };

/** Objects by their name, read together. */
const objects = async (git: Git, ids: string[]) =>
  contents((await git(['cat-file', '--batch'], ids.map((id) => `${id}\n`).join(''))).bytes);

/** What a commit has under these names, asked a part at a time: Windows limits a command's length. */
async function listAt(git: Git, commit: string, paths: string[]) {
  const all = new Map<string, readonly string[]>();
  for (let i = 0; i < paths.length;) {
    const some: string[] = [];
    for (let size = 0; i < paths.length && size < 16_000; i++) size += some[some.push(paths[i]!) - 1]!.length + 3;
    const out = await git(['--literal-pathspecs', 'ls-tree', '-z', commit, '--', ...some]);
    for (const [name, e] of table(out.bytes)) all.set(name, e);
  }
  return all;
}
async function filesAt(git: Git, commit: string, paths: string[]): Promise<Map<string, At>> {
  const listed = await listAt(git, commit, paths);
  const held = await objects(
    git,
    [...listed.values()].filter((e) => e[1] === 'blob').map((e) => e[2]!),
  );
  return new Map(
    paths.map((p) => {
      const e = listed.get(p);
      return [p, { mode: e?.[0] ?? null, id: e?.[2] ?? null, was: e ? (held.get(e[2]!) ?? null) : null }];
    }),
  );
}
const same = (a: Buffer | null, b: Buffer | null) => (a && b ? a.equals(b) : a === b);

/** Steps brought onto a content, one after the other: the result, or why they cannot be. */
async function bring(at: Buffer | null, steps: Step[]): Promise<Buffer | PrLeft['reason']> {
  // a step this content already holds, whole, is behind it
  const done = steps.findLastIndex((s) => !!s.after && same(at, s.after));
  for (const s of steps.slice(done + 1)) {
    if (!s.after) return 'changed';
    if (!s.before) {
      // a new file: nothing may be there, unless it was put there before and the AI went on from it
      if (at && s === steps.at(-1)) return 'mixed';
      at ??= s.after;
    } else if (!at) return 'missing';
    else {
      const next = await merged(at, s.before, s.after);
      if (!next) return 'mixed';
      at = next;
    }
  }
  return at ?? 'missing';
}
/** The difference between two versions of a file, brought onto what is there. */
async function onto(there: Buffer | null, was: Buffer | null, now: Buffer): Promise<Buffer | PrLeft['reason']> {
  if (same(there, was) || same(there, now)) return now;
  if (!there) return 'missing';
  return (was && (await merged(there, was, now))) || 'mixed';
}

/** How git keeps a file: as it is, with Unix line endings, those unless it has others already, or its own way. */
type Kept = 'raw' | 'lf' | 'auto' | 'git';
async function howKept(git: Git, names: string[]): Promise<Map<string, Kept>> {
  const asked = ['text', 'eol', 'filter', 'ident', 'working-tree-encoding'];
  const [said, crlf] = await Promise.all([
    git(['check-attr', '-z', '--stdin', ...asked], names.join('\0')),
    git(['config', '--get', 'core.autocrlf']),
  ]);
  const of = new Map<string, Record<string, string>>();
  const parts = said.bytes.toString().split('\0');
  for (let i = 0; i + 2 < parts.length; i += 3)
    of.set(parts[i]!, { ...of.get(parts[i]!), [parts[i + 1]!]: parts[i + 2]! });
  const set = (v?: string) => !!v && v !== 'unspecified' && v !== 'unset';
  return new Map(
    names.map((n): [string, Kept] => {
      const a = of.get(n);
      if (!a || set(a.filter) || set(a.ident) || set(a['working-tree-encoding'])) return [n, 'git'];
      if (a.text === 'unset') return [n, 'raw'];
      if (a.text === 'auto') return [n, 'auto'];
      if (set(a.text) || set(a.eol)) return [n, 'lf'];
      return [n, /^(true|input|yes|on|1)$/i.test(crlf.text) ? 'auto' : 'raw'];
    }),
  );
}
const unix = (b: Buffer) =>
  b.includes('\r\n') ? Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1') : b;
const windows = (b: Buffer) => Buffer.from(b.toString('latin1').replace(/\r?\n/g, '\r\n'), 'latin1');
/** As git tells text from the rest, at the start of a file. */
const binary = (b: Buffer) => b.subarray(0, 8000).includes(0);

type Grafted = { entries: Entry[]; files: PrFile[]; left: PrLeft[]; own: Record<string, Own> };

/** Writes objects with one git: their names, in order. */
async function writeAll(git: Git, list: Buffer[]): Promise<string[]> {
  if (!list.length) return [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-pr-'));
  try {
    const files = list.map((b, i) => {
      const f = path.join(dir, String(i));
      fs.writeFileSync(f, b);
      return f;
    });
    const r = await git(['hash-object', '-w', '--no-filters', '--stdin-paths'], `${files.join('\n')}\n`);
    const ids = r.text.split(/\r?\n/).filter(Boolean);
    if (!r.ok || ids.length !== list.length) throw new AiError(500, 'pr_failed', { output: '' });
    return ids;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The work on top of a commit: its new tree's entries, and what they are for the person. */
async function graft(
  git: Git,
  prefix: string,
  work: Work,
  target: string,
  sent: Record<string, Own>,
): Promise<Grafted> {
  const own = { ...sent };
  const files: PrFile[] = [];
  const left: PrLeft[] = [...work.skipped];
  const held = new Set(work.held);
  const list = [
    ...work.files.filter((f) => !(held.has(f.path) && own[f.path])),
    // sent before, and no change of it stands any more: taken back, or undone
    ...Object.keys(own)
      .filter((p) => !held.has(p) && !work.files.some((f) => f.path === p))
      .map((p) => ({ path: p, steps: [] as Step[], executable: false })),
  ];
  const full = (p: string) => prefix + p;
  const paths = list.map((f) => full(f.path));
  // a folder of a new file can be a file, a link or a submodule there: never replaced
  const folders = new Set(
    paths.flatMap((p) => p.split('/').flatMap((_, i, all) => (i ? [all.slice(0, i).join('/')] : []))),
  );
  const [now, above, ignoring, kept, objs, there] = await Promise.all([
    filesAt(git, target, paths),
    listAt(git, target, [...folders]),
    git(['check-ignore', '-z', '--stdin'], paths.join('\0')),
    howKept(git, paths),
    objects(git, [...new Set(Object.values(own).flatMap((o) => [o.blob, o.on].filter((x) => x !== null)))]),
    each(work.commits, async (c) => ((await git(['merge-base', '--is-ancestor', c.hash, target])).ok ? c : null)),
  ]);
  const taken = [...above].filter(([, e]) => e[0] !== '040000').map(([name]) => `${name}/`);
  const ignored = new Set(ignoring.bytes.toString().split('\0'));
  // objects are written together at the end: starting git for each would take minutes on Windows
  const wanted: Buffer[] = [];
  const write = (b: Buffer) => wanted.push(b) - 1;
  /** As git stores them: line endings and filters, as for a commit. */
  const stored = async (name: string, steps: Step[], on: Buffer | null): Promise<Step[]> => {
    const how = kept.get(name) ?? 'git';
    const ends = (b: Buffer | null, x: string) => (b && !binary(b) ? b.toString('latin1').split(x).length - 1 : 0);
    const crlf = ends(on, '\r\n');
    // git leaves a file that already has Windows line endings as it is in the folder
    if (how === 'raw' || (how === 'auto' && crlf && steps[0]?.before && same(on, steps[0].before))) return steps;
    // brought onto one that has them from another start: the way most of its lines are
    const mostly = crlf * 2 > ends(on, '\n');
    const one = async (b: Buffer | null) => {
      if (!b) return b;
      if (how === 'auto') return binary(b) ? b : mostly ? windows(b) : unix(b);
      if (how === 'lf') return unix(b);
      const id = (await git(['hash-object', '-w', '--stdin', `--path=${name}`], b)).text;
      const bytes = id ? (await objects(git, [id])).get(id) : undefined;
      if (!bytes) throw new AiError(500, 'pr_failed', { output: '' });
      return bytes;
    };
    const out: Step[] = [];
    for (const s of steps) out.push({ ...s, before: await one(s.before), after: await one(s.after) });
    return out;
  };
  const putting: { full: string; mode: string; blob: number | null }[] = [];
  const keeping: { path: string; blob: number; on: number | null; out: string[] }[] = [];

  await each(list, async (f) => {
    const name = full(f.path);
    const t = now.get(name)!;
    const leave = (reason: PrLeft['reason']) => void left.push({ path: f.path, reason });
    // a link, a submodule or a folder, there or above it
    if ((t.mode && !t.mode.startsWith('100')) || taken.some((d) => name.startsWith(d))) return leave('mixed');
    if (!t.mode && ignored.has(name)) return leave('ignored');
    // git may have cleaned up what no branch holds: then as if never sent
    const mine = own[f.path];
    const known = mine && objs.has(mine.blob) && (!mine.on || objs.has(mine.on)) ? mine : null;
    const on = known ? (known.on ? objs.get(known.on)! : null) : t.was;
    const was = known ? objs.get(known.blob)! : t.was;
    // Applies whose commit was on GitHub from the start are in that content already
    const out = known?.out ?? there.flatMap((c) => (c?.files.includes(f.path) ? [c.id] : []));
    const steps = await stored(
      name,
      f.steps.filter((x) => !x.id || !out.includes(x.id)),
      on,
    );
    if (!steps.length && !known) return mine && leave('mixed');
    // nothing of it stands any more: as it was before the conversation
    const next = steps.length ? await bring(on, steps) : on;
    if (typeof next === 'string') return leave(next);
    if (known && same(was, next)) return;
    const put = next ? await onto(t.was, was, next) : same(t.was, was) || !t.was ? null : 'mixed';
    if (typeof put === 'string') return leave(put);
    if (steps.length) keeping.push({ path: f.path, blob: write(next!), on: on && write(on), out });
    else delete own[f.path];
    if (same(t.was, put)) return; // there already
    const mode = t.mode ?? (f.executable ? '100755' : '100644');
    putting.push(put ? { full: name, mode, blob: write(put) } : { full: name, mode: '0', blob: null });
    files.push({ path: f.path, kind: !steps.length ? 'reverted' : t.was ? 'changed' : 'added' });
  });
  const ids = await writeAll(git, wanted);
  const entries = putting.map((e) => ({ ...e, blob: e.blob === null ? NONE : ids[e.blob]! }));
  for (const k of keeping) own[k.path] = { blob: ids[k.blob]!, on: k.on === null ? null : ids[k.on]!, out: k.out };
  const order = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : 1);
  return { entries, files: files.sort(order), left: left.sort(order), own };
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
    // nothing else than what was shown, whatever git made of it
    const how = ['-r', '-z', '--no-renames', '--name-only'];
    const changed = tree ? (await git(['diff-tree', ...how, parent, tree])).bytes.toString().split('\0') : [];
    const names = new Set(entries.map((e) => e.full));
    if (!tree || changed.some((f) => f && !names.has(f))) throw new AiError(500, 'pr_failed', { output: '' });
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

async function freeBranch(top: string, a: Access, url: string, wanted: string): Promise<string> {
  const r = await reach(top, a, url, ['ls-remote', url, `refs/heads/${wanted}`, `refs/heads/${wanted}-*`]);
  if (!r.ok) throw new AiError(502, 'pr_offline', { output: r.out });
  const taken = new Set([...r.out.matchAll(/refs\/heads\/(\S+)/g)].map((m) => m[1]!));
  let name = wanted;
  for (let n = 2; taken.has(name); n++) name = `${wanted}-${n}`;
  return name;
}

export type PrRequest = {
  cid: string;
  title: string;
  work: Work;
  saved: SavedPull | null;
  /** The push before, when no one knows how it ended. */
  tried?: TriedPull | null;
};

/** Told of the pull request a lost answer left unknown, once it is found again. */
type Found = (pull: SavedPull) => void;

/** Everything a pull request needs, read afresh from GitHub: the plan the person sees, and what makes it. */
async function prepare(gh: Github, root: string, req: PrRequest, found: Found, base?: string) {
  const at = await home(root);
  const git = gitIn(at.top);
  const [author, committer] = await Promise.all([
    git(['var', 'GIT_AUTHOR_IDENT']),
    git(['var', 'GIT_COMMITTER_IDENT']),
  ]);
  if (!author.ok || !committer.ok) throw new AiError(409, 'commit_no_identity');
  const a = await gh.access(at.repo);
  const url = gh.address(a.repo);
  // the pin gives way to a rule of the person's for this very address, which would send it elsewhere
  const rules = await git(['config', '-z', '--get-regexp', '^url\\..*\\.(push)?insteadof$']);
  if (
    rules.bytes
      .toString()
      .split('\0')
      .some((r) => r.slice(r.indexOf('\n') + 1) === url)
  )
    throw new AiError(409, 'pr_address_rule');
  const branchAt = (name: string) => fetchBranch(at.top, at.remote, a, url, name);
  const here = (p: Pushed) =>
    p.repo.host === a.repo.host &&
    (p.repoId && a.id ? p.repoId === a.id : p.fullName.toLowerCase() === a.fullName.toLowerCase());

  // the one the conversation has, while it is open; or one a lost answer left unknown
  let saved: SavedPull | null = null;
  let target: string | null = null;
  /** One that was merged: the next goes on from it, into the same branch. */
  let landed: SavedPull | null = null;
  /** A branch we pushed that has no pull request: used again. */
  let orphan: { branch: string; head: string } | null = null;
  if (req.saved && here(req.saved)) {
    const state = await gh.read(a, req.saved.number);
    if (state?.state === 'open' && state.branch === req.saved.branch) {
      target = await branchAt(state.branch);
      if (target) saved = { ...req.saved, ...state };
    } else if (state?.state === 'merged') landed = req.saved;
  }
  if (req.tried && here(req.tried)) {
    const { branch, head } = req.tried;
    const tip = saved?.branch === branch ? target : await branchAt(branch);
    // it arrived when the branch holds it, whatever others put on top since
    if (tip && (await git(['merge-base', '--is-ancestor', head, tip])).ok) {
      if (saved?.branch === branch) {
        saved = { ...saved, ...req.tried };
        found(saved);
      } else if (!saved) {
        const list = await gh.ofBranch(a, branch);
        const one = list.find((p) => p.state === 'open') ?? list.find((p) => p.state === 'merged' && p.sha === tip);
        if (one?.state === 'open') {
          [saved, target] = [{ ...req.tried, ...one }, tip];
          found(saved);
        } else if (one) landed = { ...req.tried, ...one };
        // our commit alone, which no pull request has or had: only then can it be replaced
        else if (tip === head && req.saved?.branch !== branch && !list.some((p) => p.sha === tip))
          orphan = { branch, head };
      }
    }
  }

  let into = saved?.base ?? base ?? '';
  const bases = [...new Set([into, at.branch, a.defaultBranch].filter(Boolean))];
  let from = saved?.from ?? null;
  if (!saved) {
    if (into && !(await validBranch(git, into))) throw new AiError(400, 'pr_no_base');
    // the person's branch when GitHub has it, or the repository's own
    for (const b of into ? [into] : bases) {
      from = await branchAt(b);
      into = b;
      if (from) break;
    }
    if (!from) throw new AiError(409, 'pr_no_base');
    target = from;
  }
  const sent = saved?.own ?? (landed?.base === into ? landed.own : {});
  const g = await graft(git, at.prefix, req.work, target!, sent);
  const ahead = Number((await git(['rev-list', '--count', `${from}..HEAD`])).text) || 0;
  const branch = saved?.branch ?? orphan?.branch ?? (await freeBranch(at.top, a, url, branchName(req.title, req.cid)));
  const all = g.entries.map((e) => `${e.mode} ${e.blob} ${e.full}`).sort();
  const where = [a.repo.host, a.fullName, a.private, a.account, into, saved?.number ?? 0];
  const print = crypto
    .createHash('sha256')
    .update(JSON.stringify([where, all]))
    .digest('hex');
  return {
    at,
    git,
    a,
    url,
    saved,
    orphan,
    into,
    bases,
    from: from!,
    target: target!,
    branch,
    ahead,
    print,
    branchAt,
    ...g,
  };
}

export async function pullPlan(
  gh: Github,
  root: string,
  req: PrRequest,
  base?: string,
  found: Found = () => {},
): Promise<PrPlan> {
  const p = await prepare(gh, root, req, found, base);
  // the branches offered are those GitHub has
  const bases: string[] = [];
  for (const b of p.saved ? [p.into] : p.bases) if (b === p.into || (await p.branchAt(b))) bases.push(b);
  return {
    repo: p.a.repo.host === 'github.com' ? p.a.fullName : `${p.a.repo.host}/${p.a.fullName}`,
    private: p.a.private,
    account: p.a.account,
    base: p.into,
    bases,
    branch: p.branch,
    update: p.saved ? { number: p.saved.number, url: p.saved.url } : null,
    files: p.files,
    left: p.left,
    ahead: p.ahead,
    print: p.print,
  };
}

/** One at a time per repository folder. */
const busy = new Set<string>();

/**
 * Pushes the work and opens the pull request, or adds to the one that is open. `base` and `print` are the
 * plan's the person agreed to: refused when anything in it is no longer so. `keep` is told of the push before it
 * leaves, so a lost answer is found again, and null when it is known not to have arrived; `found`, of one that was.
 */
export async function pullRequest(
  gh: Github,
  root: string,
  req: PrRequest,
  asked: { title: string; body: string; draft: boolean; base: string; print: string },
  log: Log,
  keep: (tried: TriedPull | null) => void = () => {},
  found: Found = () => {},
): Promise<SavedPull> {
  const title = asked.title.trim();
  if (!title || title.length > MAX_TITLE || /[\r\n]/.test(title) || asked.body.length > MAX_BODY)
    throw new AiError(400, 'pr_text');
  if (busy.has(root)) throw new AiError(409, 'pr_busy');
  busy.add(root);
  try {
    log('step prepare');
    const p = await prepare(gh, root, req, found, asked.base || undefined);
    if (p.print !== asked.print) throw new AiError(409, 'commit_changed');
    if (!p.files.length) throw new AiError(409, 'pr_nothing');
    const head = await commitOn(p.git, p.target, p.entries, p.saved ? title : `${title}\n\n${asked.body}`);
    const pushed: Pushed = {
      ...{ repo: p.a.repo, repoId: p.a.id, fullName: p.a.fullName, account: p.a.account },
      ...{ branch: p.branch, base: p.into, head, from: p.from, own: p.own },
    };
    keep(pushed);
    log(`step push ${p.branch}`);
    const ref = `refs/heads/${p.branch}`;
    // a lease on what was read: a new branch must not be there, an open one must not have moved since. What it
    // replaces is only ever a commit of ours that no pull request has
    const lease = (id: string) => `--force-with-lease=${ref}:${id}`;
    const only = ['--no-follow-tags', '--recurse-submodules=no'];
    const over = p.saved ? p.target : (p.orphan?.head ?? '');
    const push = await reach(p.at.top, p.a, p.url, ['push', ...only, lease(over), p.url, `${head}:${ref}`], log);
    if (!push.ok) {
      // whether it arrived is asked, not read from what was printed; when no one answers, it stays unknown
      const tip = await p.branchAt(p.branch).catch(() => undefined);
      if (tip !== undefined && tip !== head) keep(null);
      if (tip !== head) {
        const moved = /stale info|fetch first|non-fast-forward/.test(push.out);
        throw new AiError(409, moved ? 'pr_moved' : 'pr_push_failed', { output: push.out });
      }
    }
    await p.git(['update-ref', `refs/remotes/${p.at.remote}/${p.branch}`, head]);
    if (p.saved) return { ...p.saved, ...pushed, sha: head };
    log('step open');
    try {
      const words = { title, body: asked.body, draft: asked.draft };
      const made = await gh.open(p.a, { ...words, branch: p.branch, base: p.into });
      return { ...made, ...pushed };
    } catch (e) {
      // GitHub said no: the branch just made goes, while it is still ours
      if (e instanceof AiError && e.code === 'pr_refused') {
        const gone = await reach(p.at.top, p.a, p.url, ['push', ...only, lease(head), p.url, `:${ref}`]);
        if (gone.ok) keep(null);
      }
      throw e;
    }
  } finally {
    busy.delete(root);
  }
}

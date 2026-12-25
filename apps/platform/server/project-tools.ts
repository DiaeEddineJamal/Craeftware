/*
 * What an AI has Sinopis do for it (DECISIONS.md D184), because it cannot from its working copy: bring the project up to
 * date from its remote, and run it. Codex's commands have no network and cannot start other programs, git
 * keeps a worktree's own files outside the copy, and a server an AI starts ends with its request.
 */
import fs from 'node:fs';
import path from 'node:path';
import { gitIn } from './commit.js';
import { finishedAt } from './installs.js';
import { parseRemote, type Github } from './github.js';
import { reach, sshHost } from './pull-request.js';

/**
 * How a project says it is started: its package.json's `dev` script, else `start`, with the package manager of
 * its lockfile, and what installs its packages when they are not there. Read from the project itself, never from an
 * AI's copy: what it finds is run outside any sandbox.
 */
export function guessDev(root: string): { command: string; install?: string } | null {
  let pkg: { scripts?: Record<string, unknown>; dependencies?: object; devDependencies?: object };
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
  const script = ['dev', 'start'].find((s) => typeof pkg?.scripts?.[s] === 'string');
  if (!script) return null;
  const has = (f: string) => fs.existsSync(path.join(root, f));
  const pm = has('pnpm-lock.yaml')
    ? 'pnpm'
    : has('yarn.lock')
      ? 'yarn'
      : has('bun.lock') || has('bun.lockb')
        ? 'bun'
        : 'npm';
  const command = `${pm} run ${script}`;
  if (!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length) return { command };
  const lock = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'].find(has);
  // bun leaves no mark of a finished install
  const done = finishedAt(path.join(root, 'node_modules')) || (pm === 'bun' && has('node_modules') ? Infinity : 0);
  // never there, or stopped halfway
  if (!done) return { command, install: pm === 'npm' && lock ? 'npm ci' : `${pm} install` };
  // a pull brought another list of packages since: added to what is there, the lockfile left as it is
  if (lock && fs.statSync(path.join(root, lock)).mtimeMs > done)
    return { command, install: pm === 'npm' ? 'npm install --no-save' : `${pm} install` };
  return { command };
}

export type Forward = {
  /**
   * `moved`: it was, or can be. `current`: nothing to bring. `changed`: the person's own changes are in the way,
   * `apart`: their commits are; `busy`: a merge or a rebase is under way; `failed`: git said no.
   * `elsewhere`: the project is on a branch that does not follow this one (pull-land.ts).
   */
  state: 'moved' | 'current' | 'changed' | 'apart' | 'busy' | 'failed' | 'elsewhere';
  ahead: number;
  behind: number;
  files?: string[];
  said?: string;
  branch?: string;
};

/**
 * The person's branch moved forward to a commit, never back and never by a merge. What they have that the commit
 * holds too, to the letter, is not in the way (D185): files an Apply wrote, or commits made of it, that came back
 * through a pull request. Anything else of theirs that the commit changes stops it, and nothing is touched.
 */
export async function forward(top: string, ref: string, dry = false): Promise<Forward> {
  const git = gitIn(top);
  const to = (await git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])).text;
  const here = (await git(['symbolic-ref', '--quiet', '--short', 'HEAD'])).text;
  if (!to || !here) return { state: 'failed', ahead: 0, behind: 0, said: 'the project is not on a branch' };
  const count = (await git(['rev-list', '--left-right', '--count', `HEAD...${to}`])).text.split(/\s+/).map(Number);
  const [ahead = 0, behind = 0] = count;
  const is = (state: Forward['state'], more: Partial<Forward> = {}): Forward => ({ state, ahead, behind, ...more });
  if (count.length !== 2 || count.some((n) => !Number.isInteger(n))) return is('failed', { said: 'git rev-list' });
  if (!behind) return is('current');
  const names = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'index'];
  const places = (await git(['rev-parse', ...names.flatMap((n) => ['--git-path', n])])).text.split(/\r?\n/);
  const at = places.map((p) => path.resolve(top, p));
  const index = at.pop()!;
  if (at.some((p) => fs.existsSync(p))) return is('busy');

  const list = (b: Buffer) => b.toString().split('\0').filter(Boolean);
  const tree = async (c: string) =>
    new Map(
      list((await git(['ls-tree', '-r', '-z', '--full-tree', c])).bytes).map((l) => {
        const [mode = '', , id = ''] = l.slice(0, l.indexOf('\t')).split(' ');
        return [l.slice(l.indexOf('\t') + 1), { mode, id }] as const;
      }),
    );
  const between = async (a: string, b: string) =>
    list((await git(['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', a, b])).bytes);
  const [mine, theirs] = [await tree('HEAD'), await tree(to)];
  if (ahead) {
    const from = (await git(['merge-base', 'HEAD', to])).text;
    // two histories with nothing in common: all of it is theirs
    if (!from) return is('apart');
    const start = await tree(from);
    const alike = (a?: { id: string; mode: string }, b?: { id: string; mode: string }) =>
      a?.id === b?.id && a?.mode === b?.mode;
    // every file their commits touched, one changed and put back too: that work is only in them
    const how = ['--format=', '--name-only', '-z', '--no-renames', '--no-ext-diff', '-m'];
    const touched = list((await git(['log', ...how, `${to}..HEAD`])).bytes).map((f) => f.replace(/^\n+/, ''));
    const apart = [...new Set(touched)].filter(
      (f) => f && (!alike(mine.get(f), theirs.get(f)) || alike(mine.get(f), start.get(f))),
    );
    if (apart.length) return is('apart', { files: apart });
  }
  // the files the move changes that the person changed too
  const moves = await between('HEAD', to);
  const staged = new Map<string, string>();
  const split = new Set<string>();
  for (const l of list((await git(['ls-files', '-s', '-z'])).bytes)) {
    const [, id = '', stage] = l.slice(0, l.indexOf('\t')).split(' ');
    if (stage !== '0') split.add(l.slice(l.indexOf('\t') + 1));
    staged.set(l.slice(l.indexOf('\t') + 1), id);
  }
  const plain = (f: string) => fs.lstatSync(path.join(top, f), { throwIfNoEntry: false });
  // what differs from the index is git's to say: line endings, filters and files left out on purpose are not changes
  await git(['update-index', '-q', '--refresh']);
  const dirty = new Set(list((await git(['diff-files', '--name-only', '-z'])).bytes));
  const files = moves.filter((f) => plain(f)?.isFile() && !f.includes('\n'));
  const hash = async (...how: string[]) =>
    (await git(['hash-object', ...how, '--stdin-paths'], files.map((f) => `${f}\n`).join(''))).text.split(/\r?\n/);
  const [stored, raw] = [await hash(), await hash('--no-filters')];
  if (files.length && (stored.length !== files.length || raw.length !== files.length))
    return is('failed', { said: 'git hash-object' });
  // as git would store it, or byte for byte
  const held = new Map(files.map((f, i) => [f, raw[i] === theirs.get(f)?.id ? raw[i]! : stored[i]!]));
  // a name of theirs that only changes its capitals is one file on Windows: git's to judge
  const renamed = new Set([...mine.keys()].filter((f) => !theirs.has(f)).map((f) => f.toLowerCase()));
  const blocked: string[] = [];
  const same: string[] = [];
  for (const f of moves) {
    const [head, tip, stage] = [mine.get(f)?.id, theirs.get(f)?.id, staged.get(f)];
    if (!stage && !head && renamed.has(f.toLowerCase())) continue;
    // a link or a submodule is git's to judge; a folder where a file goes is not the commit's
    const odd = plain(f) && !held.has(f);
    const there = odd || (stage && !dirty.has(f)) ? stage : held.get(f);
    if (!split.has(f) && stage === head && (there === stage || (odd && !!stage))) continue;
    if (!split.has(f) && !odd && there === tip && (stage === head || stage === tip)) same.push(f);
    else blocked.push(f);
  }
  if (blocked.length) return is('changed', { files: blocked });
  if (dry) return is('moved');

  // git moves over what its index says is there already: told so for these files, and back if it refuses
  const before = fs.existsSync(index) ? fs.readFileSync(index) : null;
  const lines = same.map((f) => {
    const e = theirs.get(f);
    return `${e ? `${e.mode} ${e.id}` : `0 ${'0'.repeat(mine.get(f)!.id.length)}`}\t${f}\0`;
  });
  if (lines.length && !(await git(['update-index', '-z', '--index-info'], lines.join(''))).ok)
    return is('failed', { said: 'git update-index: its index is in use' });
  // neither writes over an ignored file, nor lets go of what is staged
  const how = ahead
    ? ['checkout', '--quiet', '--no-track', '--no-overwrite-ignore', '-B', here, to]
    : ['merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', '--quiet', to];
  const r = await reach(top, null, '', how);
  if (r.ok) return is('moved');
  if (lines.length && before) fs.writeFileSync(index, before);
  return is('failed', { said: r.out.slice(-1500) });
}

export type Pulled = {
  ok: boolean;
  /** For the AI, in English: what happened, or why nothing did. */
  said: string;
};

/**
 * The project's current branch, brought up to date from its remote as `git pull --ff-only` does: never a merge, never
 * a change of the person's lost. When it cannot be done that way nothing is touched, and what git said is told.
 */
export async function pullLatest(
  gh: Pick<Github, 'reader' | 'address'>,
  root: string,
  halt?: AbortSignal,
): Promise<Pulled> {
  const no = (said: string): Pulled => ({ ok: false, said });
  const at = await gitIn(root)(['rev-parse', '--show-toplevel']);
  if (!at.ok) return no('The project is not a git repository.');
  const top = path.resolve(at.text);
  const git = gitIn(top);
  const branch = (await git(['symbolic-ref', '--quiet', '--short', 'HEAD'])).text;
  if (!branch) return no('The project is not on a branch (detached HEAD): the person has to switch to one first.');
  const [names, own, theirs] = await Promise.all([
    git(['remote']),
    git(['config', '--get', `branch.${branch}.remote`]),
    git(['config', '--get', `branch.${branch}.merge`]),
  ]);
  const remotes = names.text.split(/\r?\n/).filter(Boolean);
  const remote = [own.text, 'origin'].find((r) => remotes.includes(r)) ?? (remotes.length === 1 ? remotes[0]! : '');
  if (!remote) return no('The project has no remote to pull from.');
  const name = (remote === own.text && /^refs\/heads\/(.+)$/.exec(theirs.text)?.[1]) || branch;
  const ref = `refs/remotes/${remote}/${name}`;
  const spec = `+refs/heads/${name}:${ref}`;
  const fetch = ['fetch', '--quiet', '--no-write-fetch-head', '--no-recurse-submodules', '--'];
  // as the person's own git would; then, when it has no way in, as their GitHub account that can see it
  let got = await reach(top, null, '', [...fetch, remote, spec]);
  if (!got.ok && !/couldn't find remote ref/i.test(got.out)) {
    const repo = parseRemote((await git(['remote', 'get-url', remote])).text);
    if (repo?.ssh && repo.host !== 'github.com') repo.host = (await sshHost(repo.host)) ?? repo.host;
    const as = repo && (await gh.reader(repo).catch(() => null));
    if (as) got = await reach(top, as, gh.address(as.repo), [...fetch, gh.address(as.repo), spec]);
  }
  if (!got.ok)
    return no(
      /couldn't find remote ref/i.test(got.out)
        ? `${remote} has no branch ${name}.`
        : `${remote} could not be reached:\n${got.out.slice(-1000)}`,
    );
  const line = async (rev: string) => (await git(['log', '-1', '--format=%h %s', rev])).text;
  if (halt?.aborted) return no('Stopped: nothing was changed.');
  const from = (await git(['rev-parse', 'HEAD'])).text;
  const { state, ahead, behind, files: stuck = [], said = '' } = await forward(top, ref);
  const nothing = (why: string) => no(`Nothing was changed: ${why}`);
  const some = stuck.slice(0, 20).join(', ') + (stuck.length > 20 ? '…' : '');
  if (state === 'current')
    return {
      ok: true,
      said: `${branch} already has everything from ${remote}/${name} (${await line(ref)}).${ahead ? ` It has ${ahead} commits ${remote} does not.` : ''}`,
    };
  if (state === 'apart')
    return nothing(
      `${branch} and ${remote}/${name} went separate ways (${ahead} commits only here, ${behind} only on ${remote}). Merging them is the person's choice.`,
    );
  if (state === 'changed')
    return nothing(`the person changed files that ${remote}/${name} changes too, and has not committed them: ${some}.`);
  if (state === 'busy') return nothing('a merge or a rebase is under way in the project, for the person to finish.');
  if (state !== 'moved') return nothing(`git refused:\n${said}`);
  const range = `${from}..HEAD`;
  const replaced = ahead
    ? ` ${ahead} commits of the person's that said nothing more were replaced by it (they ended at ${from.slice(0, 10)}).`
    : '';
  const [log, stat, files] = await Promise.all([
    git(['log', '--format=%h %s', '-10', range]),
    git(['diff', '--shortstat', range]),
    git(['diff', '--name-only', range]),
  ]);
  const packages = files.text
    .split(/\r?\n/)
    .some((f) => /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/.test(f));
  return {
    ok: true,
    said: `Pulled ${behind} commits into ${branch} from ${remote}/${name}: ${stat.text}.${replaced}\n${log.text}${packages ? '\nIts packages changed: project_run installs them.' : ''}`,
  };
}

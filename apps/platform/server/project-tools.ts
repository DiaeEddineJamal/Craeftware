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
  const count = (await git(['rev-list', '--left-right', '--count', `HEAD...${ref}`])).text.split(/\s+/).map(Number);
  const [ahead = 0, behind = 0] = count;
  if (count.length === 2 && !behind)
    return {
      ok: true,
      said: `${branch} already has everything from ${remote}/${name} (${await line(ref)}).${ahead ? ` It has ${ahead} commits ${remote} does not.` : ''}`,
    };
  if (ahead)
    return no(
      `Nothing was changed: ${branch} and ${remote}/${name} went separate ways (${ahead} commits only here, ${behind} only on ${remote}). Merging them is the person's choice.`,
    );
  const from = (await git(['rev-parse', 'HEAD'])).text;
  if (halt?.aborted) return no('Stopped: nothing was changed.');
  const moved = await reach(top, null, '', ['merge', '--ff-only', '--no-autostash', '--quiet', ref]);
  if (!moved.ok) return no(`Nothing was changed, git refused:\n${moved.out.slice(-1500)}`);
  const range = `${from}..HEAD`;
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
    said: `Pulled ${behind} commits into ${branch} from ${remote}/${name}: ${stat.text}.\n${log.text}${packages ? '\nIts packages changed: project_run installs them.' : ''}`,
  };
}

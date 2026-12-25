/*
 * The end of a pull request (DECISIONS.md D185): merging it, then what it leaves behind, its branch on GitHub and a
 * project that does not have it yet. All of it only from the person's click. GitHub's rules for the branch are read
 * and kept to: an administrator's merge would go around them without a word.
 */
import { AiError } from './ai.js';
import { gitIn } from './commit.js';
import type { Access, Github, MergeWay } from './github.js';
import type { Log } from './jobs.js';
import type { Follow } from './pull-follow.js';
import { forward, type Forward } from './project-tools.js';
import { busy, fetchBranch, home, isHere, reach, rulesAllow, type SavedPull } from './pull-request.js';

export type LandPlan = {
  number: number;
  url: string;
  repo: string;
  private: boolean;
  account: string;
  base: string;
  branch: string;
  /** Its last commit: what is merged is what was seen. */
  sha: string;
  ways: MergeWay[];
  /** Why it cannot be merged now. */
  stop: 'draft' | 'conflict' | 'behind' | 'blocked' | 'queue' | 'reading' | null;
  failed: number;
  running: number;
  review: Follow['review'];
  /** GitHub can merge it by itself once its rules are met (D191); there are rules it does not meet yet. */
  byItself: boolean;
  /** What becomes of its branch: GitHub deletes it by itself, or the person says. */
  branchGoes: 'itself' | 'ask';
};

/** The repository as an account that can write to it, once it is sure to be this pull request's. */
async function open(gh: Github, root: string, saved: SavedPull, found = gh.access) {
  const at = await home(root);
  const a = await found(at.repo);
  if (!isHere(saved, a)) throw new AiError(409, 'pr_gone');
  return { at, a, url: gh.address(a.repo), git: gitIn(at.top) };
}

const stopOf = (f: Follow, queue: boolean): LandPlan['stop'] =>
  f.pull.draft
    ? 'draft'
    : f.merge === 'conflict'
      ? 'conflict'
      : f.merge === 'unknown'
        ? 'reading'
        : f.behind
          ? 'behind'
          : f.blocked
            ? 'blocked'
            : queue
              ? 'queue'
              : null;

/** `found`: the account, asked for afresh to merge; the one found a moment ago to show what would be (D187). */
async function prepare(gh: Github, root: string, saved: SavedPull, found = gh.access) {
  const p = await open(gh, root, saved, found);
  // the rules of the base it had, read meanwhile: it seldom changes
  const [f, guess] = await Promise.all([
    gh.follow(p.a.repo, saved.number),
    gh.waysInto(p.a, saved.base, saved.number).catch(() => null),
  ]);
  if (f?.pull.state !== 'open') throw new AiError(409, 'pr_gone');
  const same = guess && f.pull.base === saved.base;
  const { ways, queue } = same ? guess : await gh.waysInto(p.a, f.pull.base, saved.number);
  return { ...p, f, ways, stop: stopOf(f, queue), repo: nameOf(p.a) };
}

const nameOf = (a: Access) => (a.repo.host === 'github.com' ? a.fullName : `${a.repo.host}/${a.fullName}`);

export async function landPlan(gh: Github, root: string, saved: SavedPull): Promise<LandPlan> {
  const { a, f, ways, stop, repo } = await prepare(gh, root, saved, gh.again);
  const count = (s: string) => f.checks.filter((c) => c.state === s).length;
  return {
    ...{ number: f.pull.number, url: f.pull.url, private: a.private, account: a.account },
    ...{ repo, base: f.pull.base, branch: f.pull.branch, sha: f.pull.sha, ways, stop },
    ...{ failed: count('failed'), running: count('running'), review: f.review },
    byItself: a.autoMerge && stop === 'blocked',
    branchGoes: a.dropsBranch ? 'itself' : 'ask',
  };
}

/** Merges the commit and into the branch the person was shown, in the way they chose. */
export async function land(
  gh: Github,
  root: string,
  saved: SavedPull,
  asked: { way: string; sha: string; base: string; repo: string; account: string },
  log: Log,
): Promise<SavedPull> {
  if (busy.has(root)) throw new AiError(409, 'pr_busy');
  busy.add(root);
  try {
    log('step merge');
    const { a, f, ways, stop, repo } = await prepare(gh, root, saved);
    if (f.pull.sha !== asked.sha || f.pull.base !== asked.base) throw new AiError(409, 'land_moved');
    // as someone else than the window said: another account answered this time
    if (repo !== asked.repo || a.account !== asked.account) throw new AiError(409, 'land_moved');
    const way = ways.find((w) => w === asked.way);
    if (!way) throw new AiError(409, 'land_way');
    if (stop) throw new AiError(409, 'land_stopped');
    return { ...saved, ...(await gh.merge(a, f.pull.number, f.pull.sha, way)) };
  } finally {
    busy.delete(root);
  }
}

/** `used`: another open pull request goes to it, or comes from it, and would be closed; `moved`: someone added to it since; `kept`: never deleted here. */
export type BranchLeft = 'there' | 'gone' | 'moved' | 'used' | 'kept' | 'deleted';
export type CleanPlan = {
  number: number;
  repo: string;
  branch: string;
  base: string;
  left: BranchLeft;
  project: Forward;
};

/** What it leaves: as the account found a moment ago, since the merge asked for it afresh (D187). */
async function after(gh: Github, root: string, saved: SavedPull) {
  const p = await open(gh, root, saved, gh.again);
  const state = await gh.read(p.a, saved.number);
  if (state?.state !== 'merged') throw new AiError(409, 'land_not_merged');
  await rulesAllow(p.git, p.url);
  const tip = await fetchBranch(p.at.top, p.at.remote, p.a, p.url, state.branch);
  let left = 'there' as BranchLeft;
  if (!tip) left = 'gone';
  else if ([state.base, p.a.defaultBranch].includes(state.branch)) left = 'kept';
  else if (tip !== state.sha) left = 'moved';
  else if (
    (await Promise.all([gh.isBase(p.a, state.branch), gh.isHead(p.a, state.branch, saved.number)])).some(Boolean)
  )
    left = 'used';
  const base = await fetchBranch(p.at.top, p.at.remote, p.a, p.url, state.base);
  return { ...p, state, tip, left, base };
}

/** The project's side: only the branch that has it is brought up to date, when the person is on it. */
async function project(p: { at: Awaited<ReturnType<typeof home>>; base: string | null; into: string }, dry: boolean) {
  const own = (await gitIn(p.at.top)(['config', '--get', `branch.${p.at.branch}.merge`])).text;
  const follows = own.replace(/^refs\/heads\//, '') || p.at.branch;
  if (!p.base || follows !== p.into) return { state: 'elsewhere' as const, branch: p.at.branch, ahead: 0, behind: 0 };
  return { ...(await forward(p.at.top, p.base, dry)), branch: p.at.branch };
}

export async function cleanPlan(gh: Github, root: string, saved: SavedPull): Promise<CleanPlan> {
  const p = await after(gh, root, saved);
  return {
    ...{ number: saved.number, repo: p.a.fullName, branch: p.state.branch, base: p.state.base, left: p.left },
    project: await project({ at: p.at, base: p.base, into: p.state.base }, true),
  };
}

/** What was asked for, each on its own: one that cannot be done says why, and stops nothing else. */
export async function clean(
  gh: Github,
  root: string,
  saved: SavedPull,
  asked: { branch: boolean; project: boolean },
  log: Log,
): Promise<Pick<CleanPlan, 'left' | 'branch' | 'base'> & { project: Forward | null }> {
  if (busy.has(root)) throw new AiError(409, 'pr_busy');
  busy.add(root);
  try {
    log('step clean');
    const p = await after(gh, root, saved);
    let { left } = p;
    if (asked.branch && left === 'there') left = await drop(p.at, p.a, p.url, p.state.branch, p.tip!, log);
    if (left === 'gone' || left === 'deleted')
      await p.git(['update-ref', '-d', `refs/remotes/${p.at.remote}/${p.state.branch}`]);
    return {
      ...{ left, branch: p.state.branch, base: p.state.base },
      project: asked.project ? await project({ at: p.at, base: p.base, into: p.state.base }, false) : null,
    };
  } finally {
    busy.delete(root);
  }
}

/** Deletes a branch while it still holds that commit. A pre-push hook checks what is sent: here nothing is. */
async function drop(
  at: Awaited<ReturnType<typeof home>>,
  a: Access,
  url: string,
  branch: string,
  tip: string,
  log: Log,
): Promise<BranchLeft> {
  const ref = `refs/heads/${branch}`;
  const how = ['--no-verify', '--no-follow-tags', '--recurse-submodules=no', `--force-with-lease=${ref}:${tip}`];
  const push = await reach(at.top, a, url, ['push', ...how, url, `:${ref}`], log);
  if (push.ok) return 'deleted';
  const now = await fetchBranch(at.top, at.remote, a, url, branch);
  return !now ? 'gone' : now !== tip ? 'moved' : 'there';
}

/**
 * Where the pull request a conversation carries on stands (D185): its last commit, brought here, for the AI's copy.
 * `head` is null once it is merged, closed or on another branch.
 */
export async function pullHead(gh: Github, root: string, saved: SavedPull) {
  const p = await open(gh, root, saved);
  const state = await gh.read(p.a, saved.number);
  if (!state) throw new AiError(409, 'pr_gone');
  if (state.state !== 'open' || state.branch !== saved.branch) return { state, head: null };
  await rulesAllow(p.git, p.url);
  const head = await fetchBranch(p.at.top, p.at.remote, p.a, p.url, state.branch);
  if (!head) throw new AiError(409, 'pr_gone');
  return { state: { ...state, sha: head }, head };
}

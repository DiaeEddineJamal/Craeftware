/*
 * What the lists show of a project's git, read without holding the server (DECISIONS.md D169):
 * git runs beside it, for four projects at a time at most. A list waits a moment for each answer, no more: a
 * project whose git is slow shows what was last known, says so, and its answer is there for the next look.
 */
import { execFile } from 'node:child_process';

export type GitInfo = {
  branch: string | null;
  changes: number;
  lastCommit: { date: string; subject: string } | null;
};

/** Projects whose git is read at the same time. */
const AT_ONCE = 4;
/** After this, git is taken as stuck and ended; the next look starts another. */
const LIMIT = 60_000;

/** Runs work for a few at a time; the others wait their turn. */
export function queue(max: number) {
  let busy = 0;
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (busy >= max) await new Promise<void>((r) => waiting.push(r));
    else busy++;
    try {
      return await work();
    } finally {
      // the place goes straight to the next one
      const next = waiting.shift();
      if (next) next();
      else busy--;
    }
  };
}

const git = (root: string, args: string[]) =>
  new Promise<string | null>((resolve, reject) => {
    execFile(
      'git',
      // a look never takes the lock the person's own git may need
      ['--no-optional-locks', '-C', root, ...args],
      { encoding: 'utf8', windowsHide: true, timeout: LIMIT, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout) => {
        // ended by the limit is not an answer; git saying no is one
        if (error?.killed) reject(error);
        else resolve(error ? null : stdout);
      },
    );
  });

/** A project's branch, how many files changed, and its last commit; null outside a git repository. */
export async function readGit(root: string): Promise<GitInfo | null> {
  const status = await git(root, ['status', '--porcelain=v2', '--branch']);
  if (status === null) return null;
  const lines = status.split('\n').filter(Boolean);
  const head = lines.find((l) => l.startsWith('# branch.head '))?.slice('# branch.head '.length) ?? null;
  // no commit yet: no branch to name either
  const empty = lines.includes('# branch.oid (initial)');
  const last = empty ? null : (await git(root, ['log', '-1', '--format=%cI%x09%s']))?.trim();
  return {
    branch: empty ? null : head === '(detached)' ? 'HEAD' : head,
    changes: lines.filter((l) => !l.startsWith('# ')).length,
    lastCommit: last ? { date: last.split('\t')[0]!, subject: last.split('\t').slice(1).join('\t') } : null,
  };
}

/** Reads git for the lists. `read` is replaced in tests. */
export function createGitInfo(read: (root: string) => Promise<GitInfo | null> = readGit) {
  const turn = queue(AT_ONCE);
  const known = new Map<string, GitInfo | null>();
  const reading = new Map<string, Promise<{ git: GitInfo | null; slow: boolean }>>();
  return async (root: string, waitMs: number): Promise<{ git: GitInfo | null; slow: boolean }> => {
    let work = reading.get(root);
    if (!work) {
      work = turn(() => read(root))
        .then((git) => {
          known.set(root, git);
          return { git, slow: false };
        })
        // no answer: what was last known, not "no git"
        .catch(() => ({ git: known.get(root) ?? null, slow: true }))
        .finally(() => reading.delete(root));
      reading.set(root, work);
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'late'>((r) => (timer = setTimeout(() => r('late'), waitMs)));
    const first = await Promise.race([work, late]);
    clearTimeout(timer);
    return first === 'late' ? { git: known.get(root) ?? null, slow: true } : first;
  };
}
export const gitInfo = createGitInfo();

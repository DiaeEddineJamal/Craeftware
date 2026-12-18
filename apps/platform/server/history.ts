/*
 * A project's FrescoKit history, for the upgrades view's timeline: every commit that changed
 * core/manifest.json, with the FrescoKit and package versions it recorded. Read from git; a
 * project with no commit yet has none.
 */
import { spawnSync } from 'node:child_process';

export type HistoryEntry = {
  commit: string;
  date: string;
  subject: string;
  frescokit: string | null;
  packages: Record<string, string>;
};

const git = (root: string, ...args: string[]) => {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
};

export function upgradeHistory(root: string): HistoryEntry[] {
  const log = git(root, 'log', '--format=%H%x09%cI%x09%s', '--', 'core/manifest.json');
  if (!log) return [];
  return log
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [commit, date, ...subject] = line.split('\t');
      let frescokit: string | null = null;
      let packages: Record<string, string> = {};
      try {
        const m = JSON.parse(git(root, 'show', `${commit}:core/manifest.json`) ?? '');
        frescokit = m.frescokit ?? null;
        packages = Object.fromEntries(
          Object.entries<{ version: string }>(m.packages ?? {}).map(([n, p]) => [n, p.version]),
        );
      } catch {
        /* a manifest git can't show: keep the commit */
      }
      return { commit: commit!, date: date!, subject: subject.join('\t'), frescokit, packages };
    });
}

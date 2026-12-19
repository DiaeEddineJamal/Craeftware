/*
 * A project's activity (D108): its commits over the last year, from its own git history (no GitHub
 * account, nothing leaves the machine), for the Activity tab's heatmap (Rare UI's GitHub activity).
 * Days run from a Sunday a year back to today, so every column of the heatmap is one week.
 */
import { spawnSync } from 'node:child_process';

export type Day = { date: string; count: number; level: 0 | 1 | 2 | 3 | 4 };
export type Commit = { hash: string; date: string; author: string; subject: string };
export type Activity = {
  /** Whether the project is a git repository with commits. */
  git: boolean;
  days: Day[];
  /** Who made the most commits this year, most first (three at most). */
  people: { name: string; count: number }[];
  recent: Commit[];
};

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The days from the Sunday 52 weeks back to today, each with its commits and a level 0–4. */
export function daysOf(dates: string[], today = new Date()): Day[] {
  const counts = new Map<string, number>();
  for (const d of dates) counts.set(d, (counts.get(d) ?? 0) + 1);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 364);
  start.setDate(start.getDate() - start.getDay());
  const days: { date: string; count: number }[] = [];
  for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    const date = iso(d);
    days.push({ date, count: counts.get(date) ?? 0 });
  }
  const max = Math.max(0, ...days.map((d) => d.count));
  // the busiest day is level 4, the others in quarters of it
  return days.map((d) => ({
    ...d,
    level: (d.count === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((d.count / max) * 4)))) as Day['level'],
  }));
}

export function activityOf(root: string, today = new Date()): Activity {
  const git = (...args: string[]) =>
    spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const year = git('log', '--since=1.year.ago', '--date=short', '--format=%ad%x09%an');
  if (year.status !== 0) return { git: false, days: daysOf([], today), people: [], recent: [] };
  const rows = year.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => l.split('\t') as [string, string]);
  const people = new Map<string, number>();
  for (const [, name] of rows) people.set(name, (people.get(name) ?? 0) + 1);
  const recent = git('log', '-10', '--date=iso-strict', '--format=%h%x09%ad%x09%an%x09%s')
    .stdout.split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [hash, date, author, ...subject] = l.split('\t');
      return { hash: hash!, date: date!, author: author!, subject: subject.join('\t') };
    });
  return {
    git: true,
    days: daysOf(
      rows.map(([d]) => d),
      today,
    ),
    people: [...people.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => ({ name, count })),
    recent,
  };
}

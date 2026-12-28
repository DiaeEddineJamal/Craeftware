/*
 * What the AIs' helpers and commands say of themselves (DECISIONS.md D195), and the way to the Tasks panel, which
 * shows one in full beside the conversation. The conversation at work tells the panel what it has so far; what is
 * finished is read from its turns.
 */
import { createContext, useContext, useEffect, useState } from 'react';
import { useI18n } from '@/i18n/i18n';
import type { Ran } from './Commands';

export type HelperState = 'waiting' | 'working' | 'done' | 'failed' | 'stopped';
/** A helper of an AI, as server/helpers.ts tells of it; `flow`: a workflow, whose helpers name it as their `group`. */
export type Helper = {
  id: string;
  kind?: 'agent' | 'flow';
  group?: string;
  name?: string;
  task?: string;
  state?: HelperState;
  at?: number;
  ms?: number;
  now?: string;
  tokens?: number;
  model?: string;
  result?: string;
  stops?: boolean;
  steps: string[];
  tools: Ran[];
};

const OWNED = /^@helper (\S+) ([\s\S]*)$/;
export const OF_HELPER = /^(?:helper \{|@helper \S+ )/;

/** The helpers of a turn at work, from its activity lines. */
export function helpersIn(lines: string[]): Helper[] {
  const all = new Map<string, Helper>();
  for (const l of lines) {
    if (!OF_HELPER.test(l)) continue;
    try {
      if (l.startsWith('helper {')) {
        const p = JSON.parse(l.slice(7));
        all.set(p.id, { ...(all.get(p.id) ?? { steps: [], tools: [] }), ...p });
        continue;
      }
      const [, id, line] = OWNED.exec(l)!;
      const h = all.get(id!);
      if (!h) continue;
      if (line!.startsWith('tool {')) h.tools = [...h.tools, JSON.parse(line!.slice(5))];
      else if (!/^(?:(?:doing|retry) \{|(?:todos|pages|denied) \[)/.test(line!)) h.steps = [...h.steps, line!];
    } catch {
      /* not ours */
    }
  }
  return [...all.values()];
}

export const atWork = (h: Helper) => h.state === 'working' || h.state === 'waiting';
/** A turn that is over has no helper at work, whatever was last heard of it. */
export const settled = (all: Helper[]) => all.map((h) => (atWork(h) ? { ...h, state: 'stopped' as const } : h));

/** What the conversation at work has so far. */
export type LiveTasks = { helpers: Helper[]; commands: Ran[]; doing?: string };
/** What the panel shows in full: a helper by its id, which its turn keeps, or a command. */
export type Shown = { helper: string } | { command: Ran };

type Tasks = {
  /** Opens the panel, on one of them or on the list. */
  open(shown?: Shown): void;
  publish(live: LiveTasks | null): void;
};
export const TasksCtx = createContext<Tasks | null>(null);
/** The way to the panel; null where there is none. */
export const useTasks = () => useContext(TasksCtx);

/** Now, each second while something runs. */
export function useNow(running: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);
  return now;
}

/** How long some helpers took together: from the first that began to the last that ended, or to now. */
export function spanOf(helpers: Helper[], now: number): number {
  const begun = helpers.filter((h) => h.at);
  if (!begun.length) return 0;
  const from = Math.min(...begun.map((h) => h.at!));
  const to = Math.max(...begun.map((h) => (atWork(h) ? now : h.at! + (h.ms ?? 0))));
  return Math.max(0, Math.round((to - from) / 1000));
}

/** Seconds in the interface language: "12 s", "1 min 05 s". */
export function useElapsed() {
  const { locale } = useI18n();
  return (seconds: number) => {
    const unit = (n: number, u: 'second' | 'minute') =>
      new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(n);
    return seconds < 60
      ? unit(seconds, 'second')
      : `${unit(Math.floor(seconds / 60), 'minute')} ${unit(seconds % 60, 'second')}`;
  };
}

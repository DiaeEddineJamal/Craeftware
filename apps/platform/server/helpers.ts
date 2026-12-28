/*
 * The helpers an AI starts (its subagents), followed from what each CLI says of them (DECISIONS.md D195). Two kinds
 * of activity lines carry them, beside the conversation's own:
 *   helper {json}      what is new of one helper: its name, its task, where it stands
 *   @helper <id> <line>  an activity line (a file read, a command with its output) that is the helper's, not the AI's
 * Claude Code tells everything in its output. Codex tells that one was started: the rest is in the helper's own
 * session file, read as it grows.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type HelperState = 'waiting' | 'working' | 'done' | 'failed' | 'stopped';
/** `flow`: a workflow, whose helpers name it as their `group`. */
export type HelperPatch = {
  id: string;
  kind?: 'agent' | 'flow';
  group?: string;
  name?: string;
  task?: string;
  state?: HelperState;
  /** When it began, and how long it took once it ended. */
  at?: number;
  ms?: number;
  /** What it does now, in the CLI's words. */
  now?: string;
  tokens?: number;
  model?: string;
  result?: string;
  /** It can be stopped by itself. */
  stops?: boolean;
};
type Tool = { command: string; output: string; exit: number | null; whole?: string };
export type Helper = HelperPatch & { steps: string[]; tools: Tool[] };

/** How a helper of Claude Code gives its answer, since 2.1.35x. */
export const HANDBACK = 'SubagentHandback';

/** Lines that are a helper's: they never end the words the AI is writing. */
export const OF_HELPER = /^(?:helper \{|@helper \S+ )/;
const OWNED = /^@helper (\S+) ([\s\S]*)$/;
export const ofHelper = (id: string, line: string) => `@helper ${id} ${line}`;

const cut = (s: unknown, n: number) => {
  const text = String(s ?? '').trim();
  return text.length > n ? `${text.slice(0, n)}…` : text;
};
const TASK = 4000;
const RESULT = 12_000;
const over = (s?: HelperState) => s === 'done' || s === 'failed' || s === 'stopped';

/** What is known of the helpers of one run, and what is new of them, as lines. */
function book() {
  const known = new Map<string, HelperPatch>();
  const note = (p: HelperPatch): string[] => {
    const was = known.get(p.id);
    // how it ended stays, though a late line may still say what it did
    if (over(was?.state)) delete p.state;
    if (over(p.state) && !over(was?.state) && p.ms === undefined && was?.at) p.ms = Date.now() - was.at;
    const news = Object.fromEntries(
      Object.entries(p).filter(([k, v]) => v !== undefined && v !== '' && was?.[k as keyof HelperPatch] !== v),
    );
    if (!Object.keys(news).length) return [];
    known.set(p.id, { ...was, ...news, id: p.id });
    return [`helper ${JSON.stringify({ ...news, id: p.id })}`];
  };
  /** The run is over: what still worked was stopped with it. */
  const end = () =>
    [...known.values()].filter((h) => !over(h.state)).flatMap((h) => note({ id: h.id, state: 'stopped' }));
  return { known, note, end };
}

const ENDS: Record<string, HelperState> = {
  completed: 'done',
  failed: 'failed',
  error: 'failed',
  killed: 'stopped',
  stopped: 'stopped',
  cancelled: 'stopped',
};
const textOf = (content: unknown) =>
  Array.isArray(content) ? content.map((x: any) => x?.text ?? '').join('\n') : String(content ?? '');

/** The helpers of a Claude Code run (stream-json). */
export function claudeHelpers() {
  const { known, note, end } = book();
  const ids = new Map<string, string>();
  const background = new Set<string>();
  /** Those that gave their answer by a call of its own: what comes back from the helper is then only a notice. */
  const handed = new Set<string>();
  /** A workflow says its whole list again with each step: only what moved is told. */
  const flow = (id: string, list: any[]): string[] =>
    list.flatMap((x, i) =>
      x?.type !== 'workflow_agent'
        ? []
        : note({
            ...{ id: `${id}.${x.index ?? x.agentId ?? i}`, kind: 'agent', group: id },
            name: cut(x.label, 200),
            task: cut(x.promptPreview, TASK),
            state: ENDS[x.state] ?? (/^(done|cached)$/.test(x.state) ? 'done' : x.startedAt ? 'working' : 'waiting'),
            at: typeof x.startedAt === 'number' ? x.startedAt : undefined,
            ms: x.durationMs,
            tokens: x.tokens,
            model: x.model,
            result: cut(x.resultPreview, RESULT),
          }),
    );
  return {
    read(e: any): string[] {
      if (e.type === 'assistant' && Array.isArray(e.message?.content))
        return e.message.content.flatMap((c: any) => {
          if (c.type === 'tool_use' && c.name === HANDBACK && known.has(e.parent_tool_use_id)) {
            handed.add(e.parent_tool_use_id);
            return note({ id: e.parent_tool_use_id, result: cut(c.input?.message, RESULT) });
          }
          if (c.type !== 'tool_use' || !c.id || !/^(Agent|Task|Workflow)$/.test(c.name)) return [];
          if (c.input?.run_in_background || c.name === 'Workflow') background.add(c.id);
          return note({
            ...{ id: c.id, kind: c.name === 'Workflow' ? 'flow' : 'agent', state: 'working', at: Date.now() },
            name: cut(c.input?.description ?? c.input?.name, 200),
            task: cut(c.input?.prompt, TASK),
          });
        });
      if (e.type === 'user' && Array.isArray(e.message?.content))
        return e.message.content.flatMap((c: any) => {
          const id = c.type === 'tool_result' ? c.tool_use_id : '';
          // one in the background is only told to have started; and an answer already here is the helper's own words,
          // where this one may be wrapped in Claude Code's notes to the AI
          if (!known.has(id) || (background.has(id) && !c.is_error)) return [];
          return note({
            id,
            state: c.is_error ? 'failed' : 'done',
            result: known.get(id)!.result ? undefined : cut(textOf(c.content), RESULT),
          });
        });
      if (e.type !== 'system') return [];
      if (e.subtype === 'task_started') {
        if (!/^local_(agent|workflow)$/.test(e.task_type)) return [];
        const id = String(e.tool_use_id ?? e.task_id);
        ids.set(e.task_id, id);
        if (e.is_backgrounded) background.add(id);
        return note({
          ...{ id, kind: e.task_type === 'local_workflow' ? 'flow' : 'agent', state: 'working', stops: true },
          at: known.get(id)?.at ?? Date.now(),
          name: cut(e.workflow_name ?? e.description, 200),
          task: cut(e.prompt, TASK),
        });
      }
      const id = ids.get(e.task_id);
      if (!id) return [];
      if (e.subtype === 'task_progress')
        return [
          ...(Array.isArray(e.workflow_progress) ? flow(id, e.workflow_progress) : []),
          ...note({ id, now: cut(e.description, 200), tokens: e.usage?.total_tokens }),
        ];
      if (e.subtype === 'task_updated') {
        if (e.patch?.is_backgrounded) background.add(id);
        return ENDS[e.patch?.status] ? closed(id, ENDS[e.patch.status]!) : [];
      }
      if (e.subtype === 'task_notification')
        return closed(id, ENDS[e.status] ?? 'done', cut(e.summary, RESULT), e.usage);
      return [];
    },
    /** Whether the AI still waits for one it left in the background, to answer again once it ends. */
    waits: () => [...background].some((id) => known.has(id) && !over(known.get(id)!.state)),
    /** What the CLI calls it, to stop it. */
    taskOf: (id: string) =>
      over(known.get(id)?.state) ? undefined : [...ids].find(([, helper]) => helper === id)?.[0],
    end,
  };

  /** One that ended; the helpers of a workflow that did not get to their end stopped with it. */
  function closed(id: string, state: HelperState, result?: string, usage?: any): string[] {
    return [
      ...[...known.values()]
        .filter((h) => h.group === id && !over(h.state))
        .flatMap((h) => note({ id: h.id, state: state === 'done' ? 'done' : 'stopped' })),
      ...note({
        id,
        state,
        result: handed.has(id) ? undefined : result,
        tokens: usage?.total_tokens,
        ms: usage?.duration_ms,
      }),
    ];
  }
}

/** The helpers of a Codex run (exec --json, then each helper's session file). */
export function codexHelpers(
  env: NodeJS.ProcessEnv,
  toolLine: (command: string, output: string, exit: number | null) => string,
) {
  const { note, end } = book();
  const root = path.join(env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
  type Source = { file?: string; at: number; starts: number };
  const open = new Map<string, Source>();
  const find = (id: string) => {
    try {
      const f = (fs.readdirSync(root, { recursive: true }) as string[]).find((x) => x.endsWith(`${id}.jsonl`));
      return f && path.join(root, f);
    } catch {
      return undefined;
    }
  };
  /** What was added to its file since the last look. */
  const more = (s: Source): string[] => {
    try {
      const fd = fs.openSync(s.file!, 'r');
      try {
        const size = fs.fstatSync(fd).size;
        const b = Buffer.alloc(Math.max(0, size - s.at));
        fs.readSync(fd, b, 0, b.length, s.at);
        // to the end of the last whole line: what follows is still being written
        const whole = b.lastIndexOf(10) + 1;
        s.at += whole;
        return b.toString('utf8', 0, whole).split('\n').filter(Boolean);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return [];
    }
  };
  const one = (id: string, s: Source, line: string): string[] => {
    let p: any;
    try {
      p = JSON.parse(line).payload;
    } catch {
      return [];
    }
    if (p?.agent_nickname) return note({ id, name: cut(p.agent_nickname, 200) });
    if (p?.type === 'task_started') s.starts++;
    // the file begins with a copy of the conversation it comes from: its own work starts at the second
    if (s.starts < 2) return [];
    if (p.type === 'token_count') return note({ id, tokens: p.info?.total_token_usage?.total_tokens });
    if (p.type === 'item_completed' && p.item?.command) {
      const x = p.item;
      const command = Array.isArray(x.command) ? x.command.join(' ') : String(x.command);
      const exit = typeof x.exit_code === 'number' ? x.exit_code : null;
      return [
        ofHelper(id, toolLine(command, String(x.aggregated_output ?? ''), exit)),
        ...note({ id, now: cut(command, 200) }),
      ];
    }
    if (p.type === 'task_complete') {
      open.delete(id);
      return note({ id, state: 'done', result: cut(p.last_agent_message, RESULT), ms: p.duration_ms });
    }
    if (p.type === 'turn_aborted') {
      open.delete(id);
      return note({ id, state: 'stopped' });
    }
    return [];
  };
  return {
    read(e: any): string[] {
      const x = e.item;
      if (x?.type !== 'collab_tool_call' || x.tool !== 'spawn_agent' || !Array.isArray(x.receiver_thread_ids))
        return [];
      return x.receiver_thread_ids.flatMap((id: unknown) => {
        // it names a file
        if (typeof id !== 'string' || !/^[\w-]{8,80}$/.test(id) || open.has(id)) return [];
        open.set(id, { at: 0, starts: 0 });
        return note({ id, kind: 'agent', state: 'working', at: Date.now() });
      });
    },
    /** What the helpers did since the last look. */
    look(): string[] {
      return [...open].flatMap(([id, s]) => {
        s.file ??= find(id);
        return s.file ? more(s).flatMap((l) => one(id, s, l)) : [];
      });
    },
    end,
  };
}

/** A turn's helpers, from its lines: what is kept with it. */
export function helpersIn(lines: string[]): Helper[] {
  const all = new Map<string, Helper>();
  for (const l of lines) {
    if (l.startsWith('helper {')) {
      const p = JSON.parse(l.slice(7)) as HelperPatch;
      all.set(p.id, { ...(all.get(p.id) ?? { steps: [], tools: [] }), ...p });
      continue;
    }
    const [, id, line] = OWNED.exec(l) ?? [];
    const h = id ? all.get(id) : undefined;
    if (!h) continue;
    if (line!.startsWith('tool {')) h.tools.push(JSON.parse(line!.slice(5)));
    // what it is at, and its own list, are of the moment
    else if (!/^(?:(?:doing|retry) \{|(?:todos|pages|denied) \[)/.test(line!)) h.steps.push(line!);
  }
  return [...all.values()];
}
/** The same, small enough to stay in the conversation: the end of what each did. */
export const keptHelpers = (lines: string[]): Helper[] =>
  helpersIn(lines).map(({ now: _now, stops: _stops, ...h }) => ({
    ...h,
    steps: h.steps.slice(-40),
    tools: h.tools.slice(-12).map((x) => ({ ...x, output: x.output.slice(-1500) })),
  }));

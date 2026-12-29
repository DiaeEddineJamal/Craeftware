/*
 * The AI's hands on the Atelier's browser (DECISIONS.md D116): a command from the atelier-browser MCP
 * server (open a page, read it, click, type…) waits here until the Atelier's browser panel, open in
 * the person's window, takes it, carries it out in the page and sends the result back. With no
 * Atelier open, a command fails at once and says so: the AI never waits on a browser nobody shows.
 *
 * A question or a permission request is for the person, not the browser (D139): it belongs to the
 * conversation that asked, waits here with or without a page open, and is given to every page that
 * connects until it is answered, its run ends, or its time is up.
 */
import crypto from 'node:crypto';
import type { Request, Response } from 'express';

export type BrowserCommand = {
  id: string;
  action: string;
  args: Record<string, unknown>;
  agent: string;
  /** The conversation whose AI sent it; none for a request outside one. */
  conversation: string | null;
};
/** What a following page receives: a command, the questions waiting (on connecting), or one that ended. */
export type BridgeEvent = BrowserCommand | { type: 'asks'; asks: BrowserCommand[] } | { type: 'settled'; id: string };
type Result = { ok: boolean; data?: unknown; error?: string };

const ACTIONS = new Set([
  'open',
  'snapshot',
  'click',
  'type',
  'scroll',
  'navigate',
  'back',
  'forward',
  'press',
  'screenshot',
  'view',
  'wait',
  'logs',
  'ask',
  'approve',
  'secret',
]);
/** A question or an approval waits for the person (D116); the browser's actions do not wait long. */
export const WAIT_PERSON = 30 * 60_000;
const WAIT = 60_000;
/** Whether an action is for the person: a question, a permission, or a password to type (D211). */
export const forPerson = (action: string) => action === 'ask' || action === 'approve' || action === 'secret';

export class BridgeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function createBridge(waits: { person: number; browser: number } = { person: WAIT_PERSON, browser: WAIT }) {
  /** A page that follows: its own name, and the conversation it shows. */
  type Page = { view: string; conversation: string; send(e: BridgeEvent): void };
  const listeners = new Map<string, Set<Page>>();
  const waiting = new Map<string, { projectId: string; command: BrowserCommand; settle: (r: Result) => void }>();
  const tell = (projectId: string, e: BridgeEvent) => listeners.get(projectId)?.forEach((p) => p.send(e));
  /** The one page that carries a command out, or two would click twice: the one on its conversation, else the latest. */
  const pageFor = (projectId: string, conversation: string | null) => {
    const pages = [...(listeners.get(projectId) ?? [])].reverse();
    return pages.find((p) => conversation && p.conversation === conversation) ?? pages[0];
  };
  const asks = (projectId: string) =>
    [...waiting.values()].filter((w) => w.projectId === projectId && forPerson(w.command.action));

  return {
    /** The Atelier's panel follows its project's commands. */
    follow(projectId: string, req: Request, res: Response) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.flushHeaders();
      // a comment line now and then keeps the stream open through idle time
      const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
      const send = (e: BridgeEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
      const set = listeners.get(projectId) ?? new Set();
      const page: Page = { view: String(req.query.view ?? ''), conversation: '', send };
      set.add(page);
      listeners.set(projectId, set);
      // what still waits for the person, for a page just opened or reloaded (D139)
      send({ type: 'asks', asks: asks(projectId).map((w) => w.command) });
      req.on('close', () => {
        clearInterval(ping);
        set.delete(page);
      });
    },
    /** A page says which conversation it shows. */
    shows(projectId: string, view: string, conversation: string) {
      for (const p of listeners.get(projectId) ?? []) if (view && p.view === view) p.conversation = conversation;
    },

    /** A command from the AI: sent to the panel, answered with what it did. `gone`: the AI stopped waiting. */
    async run(
      projectId: string,
      action: string,
      args: unknown,
      agent: string,
      conversation: string | null = null,
      gone?: AbortSignal,
    ): Promise<Result> {
      if (!ACTIONS.has(action)) throw new BridgeError(400, 'browser_action');
      if (!forPerson(action) && !listeners.get(projectId)?.size)
        return {
          ok: false,
          error:
            'Sinopis is not open in FrescoKit, so there is no browser to use. Ask the person to open Sinopis on this project.',
        };
      if (gone?.aborted) return { ok: false, error: 'The request ended.' };
      const command: BrowserCommand = {
        id: crypto.randomBytes(6).toString('hex'),
        action,
        args: args && typeof args === 'object' ? (args as Record<string, unknown>) : {},
        agent: agent === 'codex' ? 'Codex' : 'Claude',
        conversation,
      };
      return new Promise<Result>((resolve) => {
        const settle = (r: Result) => {
          if (!waiting.delete(command.id)) return;
          clearTimeout(timer);
          // every page showing the question takes it away
          if (forPerson(action)) tell(projectId, { type: 'settled', id: command.id });
          resolve(r);
        };
        const timer = setTimeout(
          () => settle({ ok: false, error: 'No answer came in time.' }),
          forPerson(action) ? waits.person : waits.browser,
        );
        waiting.set(command.id, { projectId, command, settle });
        gone?.addEventListener('abort', () => settle({ ok: false, error: 'The request ended.' }));
        if (forPerson(action)) tell(projectId, command);
        else pageFor(projectId, conversation)?.send(command);
      });
    },

    /** The questions and permissions of a project that wait for the person. */
    waiting: (projectId: string): BrowserCommand[] => asks(projectId).map((w) => w.command),
    /** A command that waits, as it was asked. */
    asked(projectId: string, id: string): BrowserCommand | null {
      const w = waiting.get(id);
      return w?.projectId === projectId ? w.command : null;
    },
    /** The page's answer to a command of its project. */
    answer(projectId: string, id: string, result: Result) {
      const w = waiting.get(id);
      if (w?.projectId !== projectId) throw new BridgeError(404, 'browser_command_unknown');
      w.settle({
        ok: !!result.ok,
        data: result.data,
        ...(result.error ? { error: String(result.error).slice(0, 2000) } : {}),
      });
    },

    /** Whether a conversation waits for the person (D139): its mark in the sidebar, and its run's patience. */
    asking: (projectId: string, conversation: string) =>
      asks(projectId).some((w) => w.command.conversation === conversation),

    /** A conversation's run ended or was stopped: its questions wait for no one. */
    drop(projectId: string, conversation: string) {
      for (const w of asks(projectId))
        if (w.command.conversation === conversation) w.settle({ ok: false, error: 'The run ended.' });
    },
  };
}
export type Bridge = ReturnType<typeof createBridge>;

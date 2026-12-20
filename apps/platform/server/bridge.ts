/*
 * The AI's hands on the Atelier's browser (DECISIONS.md D116): a command from the atelier-browser MCP
 * server (open a page, read it, click, type…) waits here until the Atelier's browser panel, open in
 * the person's window, takes it, carries it out in the page and sends the result back. With no
 * Atelier open, a command fails at once and says so: the AI never waits on a browser nobody shows.
 */
import crypto from 'node:crypto';
import type { Request, Response } from 'express';

export type BrowserCommand = { id: string; action: string; args: Record<string, unknown>; agent: string };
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
  'ask',
  'approve',
]);
/** A question or an approval waits for the person (D116); the browser's actions do not wait long. */
const WAIT_PERSON = 30 * 60_000;
const WAIT = 60_000;

export class BridgeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function createBridge() {
  const listeners = new Map<string, Set<(c: BrowserCommand) => void>>();
  const waiting = new Map<string, (r: Result) => void>();

  return {
    /** The Atelier's panel follows its project's commands. */
    follow(projectId: string, req: Request, res: Response) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.flushHeaders();
      // a comment line now and then keeps the stream open through idle time
      const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
      const send = (c: BrowserCommand) => res.write(`data: ${JSON.stringify(c)}\n\n`);
      const set = listeners.get(projectId) ?? new Set();
      set.add(send);
      listeners.set(projectId, set);
      req.on('close', () => {
        clearInterval(ping);
        set.delete(send);
      });
    },

    /** A command from the AI: sent to the panel, answered with what it did. */
    async run(projectId: string, action: string, args: unknown, agent: string): Promise<Result> {
      if (!ACTIONS.has(action)) throw new BridgeError(400, 'browser_action');
      const set = listeners.get(projectId);
      if (!set?.size)
        return {
          ok: false,
          error:
            'The Atelier is not open in FrescoKit, so there is no browser to use. Ask the person to open the Atelier on this project.',
        };
      const command: BrowserCommand = {
        id: crypto.randomBytes(6).toString('hex'),
        action,
        args: args && typeof args === 'object' ? (args as Record<string, unknown>) : {},
        agent: agent === 'codex' ? 'Codex' : 'Claude',
      };
      const result = new Promise<Result>((resolve) => {
        waiting.set(command.id, resolve);
        setTimeout(
          () => {
            if (waiting.delete(command.id)) resolve({ ok: false, error: 'No answer came in time.' });
          },
          action === 'ask' || action === 'approve' ? WAIT_PERSON : WAIT,
        );
      });
      for (const send of set) send(command);
      return result;
    },

    /** The panel's answer to a command. */
    answer(id: string, result: Result) {
      const resolve = waiting.get(id);
      if (!resolve) throw new BridgeError(404, 'browser_command_unknown');
      waiting.delete(id);
      resolve({
        ok: !!result.ok,
        data: result.data,
        ...(result.error ? { error: String(result.error).slice(0, 2000) } : {}),
      });
    },
  };
}
export type Bridge = ReturnType<typeof createBridge>;

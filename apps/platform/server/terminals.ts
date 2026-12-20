/*
 * The Atelier's terminal (DECISIONS.md D115): shell sessions on this computer, as in Claude's desktop
 * app, opened where the AI works: a conversation's working copy (like a Claude session's worktree),
 * or the project itself. Each session is one persistent shell (PowerShell on Windows, the user's
 * shell elsewhere) fed line by line: no native module, so the installed app carries nothing more.
 * Output is kept (capped) and streamed as server-sent events; Stop ends the shell and what it started.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';

export type TerminalInfo = { id: string; cwd: string; title: string; alive: boolean; startedAt: string };
type Session = TerminalInfo & { child: ChildProcess; output: string[]; listeners: Set<(chunk: string) => void> };

const MAX_OUTPUT = 4000;
const MAX_SESSIONS = 8;
const win = process.platform === 'win32';

export class TerminalError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** Stop a shell and everything it started (on Windows, its whole process tree). */
function killTree(child: ChildProcess) {
  if (!child.pid) return;
  if (win) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
}

export function createTerminals() {
  const sessions = new Map<string, Session>();

  const emit = (s: Session, chunk: string) => {
    s.output.push(chunk);
    if (s.output.length > MAX_OUTPUT) s.output.splice(0, s.output.length - MAX_OUTPUT);
    for (const l of s.listeners) l(chunk);
  };

  return {
    list: (): TerminalInfo[] =>
      [...sessions.values()].map(({ id, cwd, title, alive, startedAt }) => ({ id, cwd, title, alive, startedAt })),

    open(cwd: string, title: string): TerminalInfo {
      if ([...sessions.values()].filter((s) => s.alive).length >= MAX_SESSIONS)
        throw new TerminalError(429, 'terminal_limit');
      const child = win
        ? spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NoExit', '-Command', '-'], {
            cwd,
            windowsHide: true,
            env: { ...process.env, FORCE_COLOR: '0' },
          })
        : // not interactive, like PowerShell above: with no real terminal, an interactive shell writes its
          // prompt into the output ("$ bonjour" instead of "bonjour"); state still persists between commands
          spawn(process.env.SHELL || '/bin/sh', ['-s'], { cwd, env: { ...process.env, FORCE_COLOR: '0' } });
      const s: Session = {
        id: crypto.randomBytes(6).toString('hex'),
        cwd,
        title,
        alive: true,
        startedAt: new Date().toISOString(),
        child,
        output: [],
        listeners: new Set(),
      };
      sessions.set(s.id, s);
      const take = (d: Buffer) => emit(s, d.toString('utf8'));
      child.stdout?.on('data', take);
      child.stderr?.on('data', take);
      child.on('close', (code) => {
        s.alive = false;
        emit(s, `\n[exit ${code ?? 0}]\n`);
      });
      child.on('error', () => {
        s.alive = false;
        emit(s, '\n[the shell could not start]\n');
      });
      // UTF-8 out, and a prompt that says where it is
      if (win)
        child.stdin?.write(
          '[Console]::OutputEncoding = [Text.Encoding]::UTF8; function prompt { "PS $(Get-Location)> " }\n',
        );
      return { id: s.id, cwd, title, alive: true, startedAt: s.startedAt };
    },

    /** A line typed in the terminal, run by its shell. */
    write(id: string, line: string) {
      const s = sessions.get(id);
      if (!s || !s.alive) throw new TerminalError(404, 'terminal_unknown');
      if (line.length > 8000) throw new TerminalError(400, 'terminal_line');
      emit(s, `${line}\n`);
      s.child.stdin?.write(`${line}\n`);
    },

    stop(id: string) {
      const s = sessions.get(id);
      if (!s) throw new TerminalError(404, 'terminal_unknown');
      if (s.alive) killTree(s.child);
      sessions.delete(id);
    },

    /** Everything so far, then what comes, as server-sent events. */
    stream(id: string, req: Request, res: Response) {
      const s = sessions.get(id);
      if (!s) throw new TerminalError(404, 'terminal_unknown');
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.flushHeaders();
      const send = (chunk: string) => res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      send(s.output.join(''));
      s.listeners.add(send);
      req.on('close', () => s.listeners.delete(send));
    },

    /** Every shell stops with the platform. */
    closeAll() {
      for (const s of sessions.values()) if (s.alive) killTree(s.child);
      sessions.clear();
    },
  };
}
export type Terminals = ReturnType<typeof createTerminals>;

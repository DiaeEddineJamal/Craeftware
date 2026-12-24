/*
 * Installing a project's packages (npm install), so that a person can see it takes long, stop it and try
 * again (DECISIONS.md D169). One install per project at a time; whoever asks meanwhile (the wizard, a run) follows that one.
 * No time limit: a slow install goes on until it ends or the person stops it.
 * Each install that has not ended well keeps a record in the home folder (installs/<project>.json), so the
 * page finds the same state again after it was left, and after the platform was closed or died.
 * A node_modules is removed before another try only when the record says the platform's own install began it,
 * and no package manager has finished it since. Nothing else of the project is ever removed here.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { alive, killCommand, lineReader, stopOrphan } from './commands.js';
import { replaceFile } from './replace.js';

const win = process.platform === 'win32';
export const INSTALL = 'npm install --no-audit --no-fund';

export type InstallState =
  /** The project's files are being written; the install comes next. */
  | 'creating'
  /** Creating failed: nothing was kept. */
  | 'not_created'
  | 'running'
  | 'stopped'
  | 'failed'
  /** The platform closed or died before its end. */
  | 'interrupted'
  | 'done';
/** `name`: the project's folder. */
export type InstallStatus = { state: InstallState; name: string; startedAt: number; lines: string[] };

type Saved = {
  root: string;
  state: 'running' | 'stopped' | 'failed' | 'interrupted';
  startedAt: number;
  endedAt?: number;
  /** The install's process, and the platform that started it. */
  pid?: number;
  by: number;
  /** node_modules was not there when the install began: what is there now is its own. */
  made: boolean;
  lines: string[];
};
type Live = {
  root: string;
  lines: string[];
  listeners: Set<(line: string) => void>;
  child: ChildProcess | null;
  ended: 'stopped' | 'interrupted' | null;
  promise: Promise<void>;
};

const MAX_LINES = 400;
/** What each package manager leaves in a node_modules it has finished. */
const FINISHED = ['.package-lock.json', '.modules.yaml', '.yarn-integrity', '.yarn-state.yml'];

/** When a node_modules was finished, or 0 when it was not. */
export function finishedAt(modules: string) {
  for (const f of FINISHED)
    try {
      return fs.statSync(path.join(modules, f)).mtimeMs;
    } catch {
      // not this one
    }
  return 0;
}

const all = new Set<{ closeAll(): void }>();
/** Stops every install under way (the platform is stopping). */
export const closeAllInstalls = () => all.forEach((i) => i.closeAll());

export function createInstalls(homeDir: string, command = INSTALL) {
  const dir = path.join(homeDir, 'installs');
  const live = new Map<string, Live>();
  // a project being created, or whose install just ended well: for the page that follows it, in memory only
  const passing = new Map<string, InstallStatus>();

  const file = (id: string) => path.join(dir, `${id}.json`);
  const read = (id: string): Saved | null => {
    try {
      return JSON.parse(fs.readFileSync(file(id), 'utf8'));
    } catch {
      return null;
    }
  };
  const write = (id: string, s: Saved) => {
    fs.mkdirSync(dir, { recursive: true });
    replaceFile(file(id), JSON.stringify(s) + '\n');
  };
  const forget = (id: string) => fs.rmSync(file(id), { force: true });

  /** The record as it stands now: one left behind by a platform that is gone, or by a finished install, is put right. */
  function settled(id: string): Saved | null {
    const s = read(id);
    if (!s || live.has(id)) return s;
    // the person finished it by hand since
    if (finishedAt(path.join(s.root, 'node_modules')) > (s.endedAt ?? s.startedAt)) {
      if (s.state === 'running' && s.pid && alive(s.pid)) return s;
      forget(id);
      return null;
    }
    // another platform on this home folder is still at it
    // (no process yet: it is removing an unfinished node_modules)
    if (s.state === 'running' && !(alive(s.by) && s.by !== process.pid && (!s.pid || alive(s.pid))))
      return { ...s, state: 'interrupted' };
    return s;
  }

  /** Ends what a platform that died left at work, once its command line and its start show it is that one. */
  const endOrphan = (s: Saved) => {
    if (s.pid) stopOrphan({ pid: s.pid, mark: command, startedAt: s.startedAt });
  };

  async function install(id: string, root: string, l: Live) {
    const say = (line: string) => {
      l.lines.push(line);
      if (l.lines.length > MAX_LINES) l.lines.shift();
      l.listeners.forEach((f) => f(line));
    };
    const modules = path.join(root, 'node_modules');
    const before = read(id);
    const s: Saved = { root, state: 'running', startedAt: Date.now(), by: process.pid, made: false, lines: [] };
    const check = () => {
      if (l.ended) throw new Error('install_stopped');
    };
    try {
      if (before?.state === 'running') endOrphan(before);
      const there = fs.lstatSync(modules, { throwIfNoEntry: false });
      // begun by the platform's own install, not finished by it or anyone: npm would take its half-written
      // packages for whole ones. Kept in the record until it is gone
      s.made = !there || (!!before?.made && there.isDirectory() && !finishedAt(modules));
      write(id, s);
      if (there && s.made) {
        say('Removing the unfinished node_modules…');
        await fs.promises.rm(modules, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      }
      check();
      say(`$ ${command}`);
      const code = await new Promise<number | null>((resolve, reject) => {
        const child = spawn(command, {
          cwd: root,
          shell: true,
          windowsHide: true,
          // its own process group elsewhere, so that a stop reaches what it started
          detached: !win,
          env: { ...process.env, FORCE_COLOR: '0' },
        });
        l.child = child;
        // the start the orphan check compares with
        s.startedAt = Date.now();
        s.pid = child.pid;
        write(id, s);
        const readers = [child.stdout, child.stderr].map((stream) => {
          const r = lineReader(say);
          stream.on('data', r.take);
          return r;
        });
        child.on('error', reject);
        child.on('close', (c) => {
          readers.forEach((r) => r.end());
          resolve(c);
        });
      });
      check();
      if (code !== 0) throw new Error(`${command} failed (exit ${code})`);
      forget(id);
      passing.set(id, { state: 'done', name: path.basename(root), startedAt: s.startedAt, lines: l.lines });
    } catch (e) {
      if (!l.ended) say(String((e as Error)?.message ?? e));
      write(id, { ...s, state: l.ended ?? 'failed', endedAt: Date.now(), lines: l.lines.slice(-50) });
      throw l.ended ? new Error('install_stopped') : e;
    } finally {
      live.delete(id);
    }
  }

  const api = {
    /** Installs a project's packages, or joins the install under way; its lines go to `log`. */
    start(id: string, root: string, log: (line: string) => void = () => {}): Promise<void> {
      let l = live.get(id);
      // left alone: only Stop, asked by the person, ends what another open platform is doing
      if (!l && settled(id)?.state === 'running') return Promise.reject(new Error('install_elsewhere'));
      if (!l) {
        passing.delete(id);
        l = { root, lines: [], listeners: new Set(), child: null, ended: null, promise: Promise.resolve() };
        live.set(id, l);
        l.listeners.add(log);
        l.promise = install(id, root, l);
      } else {
        l.lines.forEach(log);
        l.listeners.add(log);
      }
      return l.promise;
    },
    /** Before a run: installs when there is nothing yet, or when the last install did not end well. */
    async ensure(id: string, root: string, log: (line: string) => void) {
      if (live.has(id) || settled(id) || !fs.existsSync(path.join(root, 'node_modules')))
        await api.start(id, root, log);
    },
    /** Stops the install and everything it started, nothing else; whether there was one. */
    stop(id: string): boolean {
      const l = live.get(id);
      if (l) {
        l.ended ??= 'stopped';
        if (l.child) killCommand(l.child);
        return true;
      }
      const s = settled(id);
      if (s?.state !== 'running') return false;
      // started by another platform on this home folder
      endOrphan(s);
      write(id, { ...s, state: 'stopped', endedAt: Date.now() });
      return true;
    },
    status(id: string): InstallStatus | null {
      const l = live.get(id);
      const s = l ? read(id) : settled(id);
      if (l)
        return {
          state: 'running',
          name: path.basename(l.root),
          startedAt: s?.startedAt ?? Date.now(),
          lines: l.lines,
        };
      if (s) return { state: s.state, name: path.basename(s.root), startedAt: s.startedAt, lines: s.lines };
      return passing.get(id) ?? null;
    },
    /** What the lists say of a project: an install under way or not ended well, else nothing. */
    unfinished(id: string): InstallState | null {
      const state = api.status(id)?.state;
      return state && state !== 'done' && state !== 'not_created' ? state : null;
    },
    /** A project being created, for the page that follows it. */
    creating(id: string, name: string) {
      // the folder is new: what an earlier project of that name left says nothing about it
      forget(id);
      passing.set(id, { state: 'creating', name, startedAt: Date.now(), lines: [] });
    },
    created(id: string, error?: string) {
      const was = passing.get(id);
      if (was) passing.set(id, { ...was, state: error ? 'not_created' : 'done', lines: error ? [error] : [] });
    },
    /** At the platform's start: installs a platform that died left at work are ended, and say so. */
    recover() {
      let names: string[] = [];
      try {
        names = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
      } catch {
        return;
      }
      for (const id of names.map((f) => f.slice(0, -5))) {
        const s = read(id);
        if (s?.state !== 'running' || settled(id)?.state !== 'interrupted') continue;
        endOrphan(s);
        write(id, { ...s, state: 'interrupted', endedAt: Date.now() });
      }
    },
    closeAll() {
      for (const l of live.values()) {
        l.ended ??= 'interrupted';
        if (l.child) killCommand(l.child);
      }
    },
  };
  all.add(api);
  return api;
}
export type Installs = ReturnType<typeof createInstalls>;

/*
 * The AI's version, run before Apply (DECISIONS.md D151): what a conversation's working copy holds, on a
 * port of its own, for Sinopis's browser. Never on the project's own database:
 *   - a template project is copied beside (the working copy, without its installs), built there, and runs on
 *     a throwaway copy of its local database, with its own mail catcher; a project on a hosted database, or
 *     whose database is in use, is not started at all, and the answer says why;
 *   - a project from scratch runs its dev command in the working copy itself: it uses whatever its own
 *     files and variables point to, which the person accepts before the first time.
 * One at a time. It ends with Stop, Apply, Discard, a deletion or the platform; what a platform that died
 * left (a process, a folder, a database) is noted on disk and cleared by the next one.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { alive, killCommand, lineReader, runCommand, startCommand, stopOrphan } from './commands.js';
import { startMailSink, type CaughtMail } from './mailsink.js';
import { answers, freePort, healthy, serverEnv, type Runner } from './runner.js';

export type VersionStatus = {
  state: 'stopped' | 'starting' | 'running' | 'failed';
  /** What it is doing while it starts: copying the database, installing, building, starting. */
  step?: 'database' | 'install' | 'build' | 'start';
  port: number | null;
  path: string;
  scratch: boolean;
  /** A catalogue code: version_db_busy, version_db, version_build, version_exited, version_no_answer. */
  error: string | null;
  log: string[];
  admin: { email: string; password: string } | null;
  mails: CaughtMail[];
};
type Wanted = {
  key: string;
  pid: string;
  cid: string;
  root: string;
  name: string;
  run: string;
  copy: string;
  /** The platform's own origin, which shows it in a frame. */
  framer: string;
  env: NodeJS.ProcessEnv;
  /** A project from scratch's dev command and address. */
  dev?: { command: string; url: string } | null;
  /** Started by the AI at work in the copy (D214): what is written there from now on is its own. */
  working?: boolean;
};
type Version = Wanted & {
  state: VersionStatus['state'];
  step?: VersionStatus['step'];
  port: number | null;
  path: string;
  error: string | null;
  log: string[];
  mails: CaughtMail[];
  admin: VersionStatus['admin'];
  child: ChildProcess | null;
  stopStep?: () => void;
  gone: boolean;
  work: Promise<void>;
  left: Left;
  sink?: { close(): void };
  /** What the working copy's git showed before the dev server ran; none while the AI works in it. */
  before?: string[];
};
/** What must go when it ends, kept on disk while it lives. */
type Left = {
  platform: number;
  run: string;
  child?: { pid: number; mark: string; startedAt?: number };
  dir?: string;
  db?: string;
  before?: string[];
};
/** What the preview needs of the AI's working copies (ai.ts). */
type Copies = { marksOf(run: string): string[] | null; leaveOut(run: string, before: string[]): void };

const LIMIT = 240_000;
/** Never copied: installs, builds, git, the project's uploads and secrets. */
const LEFT_OUT = new Set(['node_modules', 'dist', '.git', '.atelier', 'uploads', '.env']);

/** What decides which packages a project installs. */
function packagesOf(root: string): string | null {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const lock = path.join(root, 'package-lock.json');
    return JSON.stringify([
      p.dependencies,
      p.devDependencies,
      p.optionalDependencies,
      p.overrides,
      fs.existsSync(lock) ? fs.readFileSync(lock, 'utf8').replace(/\r\n/g, '\n') : null,
    ]);
  } catch {
    return null;
  }
}

/** Removes a version's folder; the link to the project's packages first, so they are never followed. */
export function removeFolder(dir: string) {
  const link = path.join(dir, 'node_modules');
  try {
    if (fs.lstatSync(link).isSymbolicLink()) fs.unlinkSync(link);
  } catch {
    // none
  }
  // a link still there: its folder is left alone rather than emptied through it
  if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // held open: cleared with the next start's leftovers
  }
}

/** The local addresses a dev server prints: it may take another port than the one asked for. */
const PRINTED = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/g;

export function createVersions(homeDir: string, runner: Runner, copies: Copies) {
  const home = path.join(homeDir, 'versions');
  let live: Version | null = null;
  const ending = new Map<string, Promise<void>>();
  const record = (cid: string) => path.join(home, `${cid}.json`);
  const note = (v: Version) => {
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(record(v.cid), JSON.stringify(v.left), { mode: 0o600 });
  };
  const say = (v: Version) => (line: string) => {
    v.log.push(line);
    if (v.log.length > 400) v.log.splice(0, v.log.length - 400);
  };
  class Failed extends Error {}
  const check = (v: Version) => {
    if (v.gone) throw new Failed('gone');
  };
  /** What the dev server wrote in the working copy is not the AI's: it stays out of the review. */
  const settle = (v: Version) => {
    if (v.before) copies.leaveOut(v.run, v.before);
    v.before = undefined;
    v.left.before = undefined;
    // on disk too, or after a crash the AI's later work would be taken for the dev server's
    if (v.child) note(v);
  };

  /** Whether nothing of it is left. */
  async function clear(left: Left, file: string) {
    if (left.dir) removeFolder(left.dir);
    if (left.db) await runner.dropDatabase(left.db);
    if (left.dir && fs.existsSync(left.dir)) return false;
    fs.rmSync(file, { force: true });
    return true;
  }
  /** What it used goes, whether it was ended or failed. */
  async function finish(v: Version) {
    v.sink?.close();
    settle(v);
    // what could not go stays noted: tried again when it is ended, or by the next platform
    const cleared = await clear(v.left, record(v.cid)).catch((e) => console.error(e));
    if (cleared) v.left = { platform: process.pid, run: v.run };
  }
  /** It could not start, or ended by itself: said until it is started again or ended. */
  function fail(v: Version, error: string) {
    const child = v.child;
    v.child = null;
    if (child) killCommand(child);
    Object.assign(v, { state: 'failed', error });
    v.work = finish(v);
  }

  /** Its process noted, its output read; when it ends by itself, the version has failed. */
  function watch(v: Version, child: ChildProcess, mark: string) {
    v.child = child;
    if (child.pid) {
      v.left.child = { pid: child.pid, mark, startedAt: Date.now() };
      note(v);
    }
    const lines = say(v);
    for (const s of [child.stdout, child.stderr]) s?.on('data', lineReader(lines).take);
    child.stdin?.end();
    child.on('error', () => void 0);
    child.on('close', (code) => {
      if (v.child !== child) return;
      v.child = null;
      lines(`[exit ${code ?? 0}]`);
      // while it starts, `until` sees it gone
      if (v.state === 'running') fail(v, 'version_exited');
    });
  }
  async function until(v: Version, ready: () => Promise<boolean>) {
    const end = Date.now() + (Number(v.env.CRAEFTWARE_VERSION_MS) || LIMIT);
    while (Date.now() < end) {
      check(v);
      if (!v.child) throw new Failed('version_exited');
      if (await ready()) return;
      await new Promise((r) => setTimeout(r, 400));
    }
    throw new Failed('version_no_answer');
  }

  async function template(v: Version) {
    const lines = say(v);
    const step = async (name: 'install' | 'build', command: string) => {
      v.step = name;
      lines(`$ ${command}`);
      const r = await runCommand(command, v.left.dir!, {
        env: { ...process.env },
        timeoutMs: 10 * 60_000,
        onLine: lines,
        started: (stop) => (v.stopStep = stop),
      });
      v.stopStep = undefined;
      check(v);
      if (r.exit !== 0) throw new Failed('version_build');
    };
    // the database first: it is what may be refused, and the project can run again right after
    v.step = 'database';
    v.left.db = `fkv_${v.cid}_${Date.now().toString(36)}`;
    note(v);
    const url = await runner.copyDatabase(v.pid, v.name, v.left.db).catch((e) => {
      lines(String(e?.message ?? e));
      // object_in_use: PostgreSQL copies a database only while nothing is connected to it
      throw new Failed(e?.code === '55006' ? 'version_db_busy' : 'version_db');
    });
    check(v);
    const dir = path.join(home, v.cid);
    removeFolder(dir);
    v.left.dir = dir;
    note(v);
    const keep = (from: string) => !LEFT_OUT.has(path.basename(from)) || from === v.copy;
    await fs.promises.cp(v.copy, dir, { recursive: true, filter: (from) => keep(from) });
    const { uploads: theirs, jwtSecret, admin } = runner.identity(v.pid, v.name);
    const uploads = path.join(dir, 'uploads');
    fs.mkdirSync(uploads, { recursive: true });
    if (fs.existsSync(theirs)) await fs.promises.cp(theirs, uploads, { recursive: true });
    check(v);
    // the project's installed packages, when the AI changed none of them
    const packages = path.join(v.root, 'node_modules');
    let linked = false;
    if (fs.existsSync(packages) && packagesOf(v.root) !== null && packagesOf(v.root) === packagesOf(dir))
      try {
        fs.symlinkSync(fs.realpathSync(packages), path.join(dir, 'node_modules'), 'junction');
        linked = true;
      } catch {
        // installed below
      }
    if (!linked) await step('install', 'npm install --no-audit --no-fund');
    await step('build', 'npm run build');
    v.step = 'start';
    const sink = await startMailSink((mail) => (v.mails = [mail, ...v.mails].slice(0, 20)));
    v.sink = sink;
    check(v);
    v.port = await freePort();
    v.admin = admin;
    const entry = path.join(dir, 'dist', 'core', 'server.js');
    const child = spawn(process.execPath, [entry], {
      cwd: dir,
      windowsHide: true,
      env: serverEnv({
        name: v.name,
        port: v.port,
        databaseUrl: url,
        // the project's: whoever is signed in to its back office here is signed in to this one too
        jwtSecret,
        admin,
        uploads,
        mailPort: sink.port,
        framer: v.framer,
      }),
    });
    watch(v, child, entry);
    await until(v, () => healthy(v.port!));
  }

  async function scratch(v: Version) {
    v.step = 'start';
    const address = new URL(v.dev!.url);
    const configured = Number(address.port || 80);
    // the project's own server, already there: never taken for this one
    const taken = await answers(v.dev!.url);
    v.before = v.working ? undefined : (copies.marksOf(v.run) ?? undefined);
    v.left.before = v.before;
    const port = await freePort();
    check(v);
    say(v)(`$ ${v.dev!.command}`);
    // most dev servers read PORT; another prints the port it took
    const child = startCommand(v.dev!.command, v.copy, { ...v.env, PORT: String(port) });
    watch(v, child, child.spawnargs.at(-1)!);
    await until(v, async () => {
      const printed = [...v.log.join('\n').matchAll(PRINTED)].map((m) => Number(m[1]));
      for (const p of new Set([port, ...printed, configured])) {
        if (p === configured && taken) continue;
        if (!(await answers(`http://localhost:${p}${address.pathname}`))) continue;
        v.port = p;
        return true;
      }
      return false;
    });
  }

  /** Ends a version: its processes at once, then its folder, its database and its record. */
  function end(key?: string): Promise<void> {
    const v = live;
    if (!v || (key !== undefined && v.key !== key)) return ending.get(key ?? '') ?? Promise.resolve();
    live = null;
    v.gone = true;
    v.stopStep?.();
    const child = v.child;
    v.child = null;
    const closed = child && child.exitCode === null ? new Promise((r) => child.once('close', r)) : null;
    if (child) killCommand(child);
    const done = (async () => {
      await Promise.race([closed, new Promise((r) => setTimeout(r, 5000))]);
      await v.work;
      await finish(v);
    })().finally(() => ending.delete(v.key));
    ending.set(v.key, done);
    return done;
  }
  runner.beforeClose(async () => {
    await end();
    await Promise.all(ending.values());
  });

  return {
    /** Whether another conversation's is on: one runs at a time. */
    busy: (key: string) => !!live && live.key !== key && (live.state === 'starting' || live.state === 'running'),
    status(key: string, isScratch: boolean): VersionStatus {
      const v = live?.key === key ? live : null;
      return {
        state: v?.state ?? 'stopped',
        ...(v?.state === 'starting' ? { step: v.step } : {}),
        port: v?.state === 'running' ? v.port : null,
        path: v?.path ?? '/',
        scratch: isScratch,
        error: v?.error ?? null,
        log: v?.log.slice(-200) ?? [],
        admin: v?.state === 'running' ? v.admin : null,
        mails: v?.mails ?? [],
      };
    },
    /** Starts one, in the place of any other; it goes on by itself, `status` follows it. */
    async start(o: Wanted) {
      if (live?.key === o.key && live.state === 'starting') return;
      const address = o.dev ? new URL(o.dev.url) : null;
      const previous = end();
      const v: Version = {
        ...o,
        state: 'starting',
        port: null,
        path: address ? address.pathname + address.search : '/admin/',
        error: null,
        log: [],
        mails: [],
        admin: null,
        child: null,
        gone: false,
        work: Promise.resolve(),
        left: { platform: process.pid, run: o.run },
      };
      live = v;
      v.work = (async () => {
        try {
          await previous;
          await ending.get(o.key);
          check(v);
          await (o.dev ? scratch(v) : template(v));
          check(v);
          v.state = 'running';
        } catch (e) {
          if (v.gone) return;
          if (!(e instanceof Failed)) say(v)(String((e as Error)?.message ?? e));
          fail(v, e instanceof Failed ? e.message : 'version_build');
          await v.work;
        }
      })();
    },
    end,
    /** The same for any conversation of a project taken off the list. */
    endOf: (pid: string) => (live?.pid === pid ? end(live.key) : Promise.resolve()),
    /** The AI starts working in a copy: what the dev server wrote until now is told apart from its work. */
    pause(key: string) {
      if (live?.key === key) settle(live);
    },
    /** The AI has ended: what the dev server writes from here on is not its work. */
    resume(key: string) {
      if (live?.key !== key || !live.dev || !live.child) return;
      live.before = copies.marksOf(live.run) ?? undefined;
      live.left.before = live.before;
      note(live);
    },
    /** What a platform that died left: its processes stop now, its folders and databases go after. */
    recover() {
      let names: string[] = [];
      try {
        names = fs.readdirSync(home).filter((n) => /^[0-9a-f]{12}\.json$/.test(n));
      } catch {
        return Promise.resolve();
      }
      const lost: [Left, string][] = [];
      for (const name of names) {
        const file = path.join(home, name);
        if (live?.cid === name.slice(0, 12)) continue;
        try {
          const left = JSON.parse(fs.readFileSync(file, 'utf8')) as Left;
          // another platform's on the same home folder
          if (left.platform !== process.pid && alive(left.platform)) continue;
          if (left.child) stopOrphan(left.child);
          if (left.before) copies.leaveOut(left.run, left.before);
          // only ever what this file makes
          if (left.dir && path.dirname(left.dir) !== home) left.dir = undefined;
          if (left.db && !/^fkv_[0-9a-f]{12}_[0-9a-z]+$/.test(left.db)) left.db = undefined;
          lost.push([left, file]);
        } catch {
          fs.rmSync(file, { force: true });
        }
      }
      return (async () => {
        for (const [left, file] of lost) await clear(left, file).catch((e) => console.error(e));
      })();
    },
  };
}
export type Versions = ReturnType<typeof createVersions>;

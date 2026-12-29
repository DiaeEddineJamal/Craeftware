/*
 * Running a project on this machine, to open its back office (D109). The platform keeps one local
 * PostgreSQL of its own (embedded-postgres, data in the platform's home), a database per project,
 * and per project its secrets and first administrator (home/runs/<id>.json), so the project's .env is
 * never read or written. A run installs the project when needed, builds it, starts its server
 * (`node dist/core/server.js`: Nest and Spring Boot cores start their second process themselves) on a
 * free port, and waits for /api/health. Its sign-in codes go to a mail catcher the platform reads.
 * Everything stops with the platform (closeAllRuns).
 * A project from scratch runs its own dev command instead (D135, `startDev`): no database, no build, just
 * the command in its folder until its address answers, with the same status, Stop and log.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { Client } from 'pg';
import { killCommand, lineReader, startCommand } from './commands.js';
import { createInstalls } from './installs.js';
import { run as shell } from './jobs.js';
import { startMailSink, type CaughtMail } from './mailsink.js';

/** Windows, with administrator rights (an elevated process): `net session` needs them. */
let elevated: boolean | undefined;
function elevatedOnWindows() {
  if (process.platform !== 'win32') return false;
  elevated ??= spawnSync('net', ['session'], { stdio: 'ignore', windowsHide: true }).status === 0;
  return elevated;
}

export type RunState = 'stopped' | 'starting' | 'running' | 'failed';
export type RunStatus = {
  state: RunState;
  port: number | null;
  url: string | null;
  /** The first administrator the platform created for local runs. */
  admin: { email: string; password: string } | null;
  log: string[];
  /** Mails the project sent (sign-in codes), newest first. */
  mails: CaughtMail[];
  error: string | null;
  /** Whether its back office lets the platform show it in a frame (an older core does not, D110). */
  embeddable: boolean;
  /** When its server was started: what changed in custom/brand.json since then needs a restart (D167). */
  startedAt: string | null;
  /** A project from scratch's dev server (D135), not a Craeftware run: no back office, no administrator. */
  dev?: boolean;
};

type Saved = { db: string; jwtSecret: string; admin: { email: string; password: string } };
type Live = {
  state: RunState;
  port: number | null;
  child: ChildProcess | null;
  log: string[];
  mails: CaughtMail[];
  error: string | null;
  embeddable: boolean;
  startedAt: string | null;
  /** The start under way: Stop, or another start, makes it give up at its next step. */
  attempt?: object;
  /** The address of a dev server (D135), for a project from scratch. */
  dev?: string;
};

type Pg = { port: number; password: string; stop(): Promise<void> };

const MAX_LOG = 400;
const MAX_MAILS = 20;

export const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });

/** Stop a process and what it started (on Windows, its whole tree; elsewhere its group when it has one). */
const killTree = (child: ChildProcess) => killCommand(child);

/** How long a dev server may take to answer at its address (D135). */
const DEV_LIMIT = 3 * 60_000;

/**
 * The local addresses a dev server printed, as http://localhost: it chooses its port when nobody named one, or when
 * the one named is taken. `local`: its line says so, as Vite's and Next's do; those come first. When it printed no
 * address, the port it says it listens on.
 */
export function printed(log: string[]): { url: string; local: boolean }[] {
  const found: { url: string; local: boolean }[] = [];
  const ports: { url: string; local: boolean }[] = [];
  for (const raw of log) {
    // eslint-disable-next-line no-control-regex
    const line = raw.replace(/\x1b\[[0-9;]*m/g, '');
    // "Port 5173 is in use, trying another one": that one is somebody else's
    if (/\b(in use|already|taken|occupied|unavailable)\b/i.test(line)) continue;
    const port = /\b(?:localhost:|port:?\s+)(\d{2,5})\b/i.exec(line)?.[1];
    if (port) ports.push({ url: `http://localhost:${port}/`, local: false });
    for (const m of line.matchAll(
      /http:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})(\/[^\s'"<>)\]]*)?/g,
    ))
      found.push({ url: `http://localhost:${m[1]}${m[2] ?? '/'}`, local: /\blocal\b/i.test(line) });
  }
  const all = found.length ? [...found.filter((f) => f.local), ...found] : ports;
  return all.filter((f, i) => all.findIndex((x) => x.url === f.url) === i);
}
/** Whether an address gives a page, not an API's answer or "not found". */
async function givesPage(url: string) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return r.ok && !!r.headers.get('content-type')?.includes('text/html');
  } catch {
    return false;
  }
}

/** Whether something answers at an address, whatever its status. */
export async function answers(url: string) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2000), redirect: 'manual' });
    return true;
  } catch {
    return false;
  }
}

/** Whether a Craeftware server answers on a port. */
export async function healthy(port: number) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

/** The environment a project's server runs with here: everything it needs, so its .env is never read. */
export const serverEnv = (o: {
  name: string;
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  admin: { email: string; password: string };
  uploads: string;
  mailPort: number;
  framer?: string;
}): NodeJS.ProcessEnv => ({
  ...process.env,
  NODE_ENV: 'development',
  PORT: String(o.port),
  DATABASE_URL: o.databaseUrl,
  JWT_SECRET: o.jwtSecret,
  UPLOAD_DIR: o.uploads,
  ADMIN_EMAIL: o.admin.email,
  ADMIN_PASSWORD: o.admin.password,
  ADMIN_NAME: 'Craeftware',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(o.mailPort),
  SMTP_AUTH: 'false',
  SMTP_STARTTLS: 'false',
  MAIL_FROM: `backoffice@${o.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.test`,
  CORS_ORIGINS: '',
  ADMIN_FRAME_ANCESTORS: o.framer ?? '',
  TRUST_PROXY: '',
});

const runners = new Set<{ closeAll(): Promise<void> }>();
/** Stops every project run and the local PostgreSQL (the platform is stopping). */
export async function closeAllRuns() {
  await Promise.all([...runners].map((r) => r.closeAll()));
}

export function createRunner(homeDir: string, installs = createInstalls(homeDir)) {
  const runsDir = path.join(homeDir, 'runs');
  const live = new Map<string, Live>();
  let pg: Pg | null = null;
  let pgStarting: Promise<Pg> | null = null;
  let sink: { port: number; close(): void } | null = null;
  // which project a mail is for: the catcher is shared, so each run's mails carry its address
  const mailTo = new Map<string, string>();

  const liveOf = (id: string): Live => {
    let l = live.get(id);
    if (!l)
      live.set(
        id,
        (l = {
          state: 'stopped',
          port: null,
          child: null,
          log: [],
          mails: [],
          error: null,
          embeddable: false,
          startedAt: null,
        }),
      );
    return l;
  };
  const say = (l: Live, line: string) => {
    l.log.push(line);
    if (l.log.length > MAX_LOG) l.log.splice(0, l.log.length - MAX_LOG);
  };

  /** The project's saved secrets and administrator, made once. */
  function saved(id: string, name: string): Saved {
    const file = path.join(runsDir, `${id}.json`);
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      const slug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'project';
      const s: Saved = {
        db: `fk_${slug.replace(/-/g, '_')}_${id.slice(0, 6)}`,
        jwtSecret: crypto.randomBytes(48).toString('base64url'),
        admin: { email: `admin@${slug}.test`, password: crypto.randomBytes(12).toString('base64url') },
      };
      fs.mkdirSync(runsDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(s, null, 2) + '\n', { mode: 0o600 });
      return s;
    }
  }

  /** The platform's own PostgreSQL, started once, on a free port. */
  async function postgres(): Promise<Pg> {
    if (pg) return pg;
    pgStarting ??= (async () => {
      const dataDir = path.join(homeDir, 'postgres');
      const secretFile = path.join(homeDir, 'postgres.json');
      let password: string;
      let lastPort = 0;
      try {
        ({ password, port: lastPort = 0 } = JSON.parse(fs.readFileSync(secretFile, 'utf8')));
      } catch {
        password = crypto.randomBytes(24).toString('base64url');
      }
      const save = (port: number) => {
        fs.mkdirSync(homeDir, { recursive: true });
        fs.writeFileSync(secretFile, JSON.stringify({ password, port }) + '\n', { mode: 0o600 });
      };
      // still running from a platform that was killed (no chance to stop it): use it as it is
      if (lastPort && (await reachable(lastPort, password))) return { port: lastPort, password, stop: async () => {} };
      const port = await freePort();
      save(port);
      const { default: EmbeddedPostgres } = await import('embedded-postgres');
      const said: string[] = [];
      const instance = new EmbeddedPostgres({
        databaseDir: dataDir,
        user: 'frescokit',
        password,
        port,
        persistent: true,
        initdbFlags: ['--encoding=UTF8', '--locale=C'],
        // kept, to say why when it does not start (it rejects without a message)
        onLog: (m: unknown) => void said.push(String(m).trim()),
        onError: (m: unknown) => void said.push(String(m).trim()),
      });
      // PostgreSQL refuses administrator rights, and embedded-postgres starts postgres.exe itself:
      // on Windows, run as administrator, pg_ctl starts it instead, dropping those rights (D113)
      let stop: () => Promise<void> = () => instance.stop();
      try {
        if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) await instance.initialise();
        // CRAEFTWARE_PG_CTL=1 takes this way without the rights, to test it
        if (elevatedOnWindows() || (process.platform === 'win32' && process.env.CRAEFTWARE_PG_CTL === '1')) {
          const binaries = '@embedded-postgres/windows-x64';
          const { pg_ctl } = (await import(binaries)) as { pg_ctl: string };
          const pgCtl = (args: string[]) => {
            const r = spawnSync(pg_ctl, args, { encoding: 'utf8', windowsHide: true, timeout: 90_000 });
            said.push(String(r.stdout ?? '').trim(), String(r.stderr ?? '').trim());
            if (r.status !== 0) throw new Error(`pg_ctl ${args[0]} failed (exit ${r.status})`);
          };
          const logFile = path.join(homeDir, 'postgres.log');
          pgCtl(['start', '-w', '-t', '60', '-D', dataDir, '-o', `-p ${port}`, '-l', logFile]);
          stop = async () => pgCtl(['stop', '-w', '-m', 'fast', '-D', dataDir]);
        } else await instance.start();
      } catch (e) {
        const why = said.filter(Boolean).slice(-8).join('\n');
        throw new Error(
          `PostgreSQL did not start${e instanceof Error && e.message ? ` (${e.message})` : ''}${why ? `:\n${why}` : '.'}`,
        );
      }
      pg = { port, password, stop };
      return pg;
    })();
    try {
      pg = await pgStarting;
      return pg;
    } finally {
      pgStarting = null;
    }
  }

  const addressOf = (at: Pg, db: string) =>
    `postgresql://frescokit:${encodeURIComponent(at.password)}@127.0.0.1:${at.port}/${db}`;
  /** Work on the platform's PostgreSQL itself, not one project's database. */
  async function sql<T>(work: (client: Client) => Promise<T>): Promise<T> {
    const at = await postgres();
    const { default: pgClient } = await import('pg');
    const client = new pgClient.Client({ connectionString: addressOf(at, 'postgres') });
    await client.connect();
    try {
      return await work(client);
    } finally {
      await client.end();
    }
  }
  const closing: (() => Promise<void>)[] = [];

  /** Whether the platform's PostgreSQL answers on that port. */
  async function reachable(port: number, password: string) {
    const { default: pgClient } = await import('pg');
    const c = new pgClient.Client({
      connectionString: `postgresql://frescokit:${encodeURIComponent(password)}@127.0.0.1:${port}/postgres`,
      connectionTimeoutMillis: 1500,
    });
    try {
      await c.connect();
      await c.end();
      return true;
    } catch {
      return false;
    }
  }

  async function mails() {
    sink ??= await startMailSink((mail) => {
      const id = [...mailTo.entries()].find(([, to]) => mail.to.includes(to))?.[0];
      // a mail to the local administrator, or to anyone while one project runs
      const target = id ?? (live.size === 1 ? [...live.keys()][0] : undefined);
      if (!target) return;
      const l = liveOf(target);
      l.mails.unshift(mail);
      if (l.mails.length > MAX_MAILS) l.mails.length = MAX_MAILS;
    });
    return sink;
  }

  /** Whether the back office names the platform among those that may frame it. */
  async function framable(port: number, framer: string) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/admin/`, { signal: AbortSignal.timeout(3000) });
      return (r.headers.get('content-security-policy') ?? '').includes(`frame-ancestors ${framer}`);
    } catch {
      return false;
    }
  }

  return {
    status(id: string, name: string): RunStatus {
      const l = liveOf(id);
      const s = fs.existsSync(path.join(runsDir, `${id}.json`)) ? saved(id, name) : null;
      return {
        state: l.state,
        port: l.port,
        url: l.port && l.state === 'running' ? (l.dev ?? `http://localhost:${l.port}`) : null,
        admin: l.dev ? null : (s?.admin ?? null),
        log: l.log.slice(-200),
        mails: l.mails,
        error: l.error,
        embeddable: l.state === 'running' && l.embeddable,
        startedAt: l.state === 'running' ? l.startedAt : null,
        ...(l.dev ? { dev: true } : {}),
      };
    },

    /**
     * A project from scratch's dev server (D135): its dev command, run in the project's folder through the
     * project's shell (commands.ts), until its address answers; failed when the command ends first or
     * nothing answers within three minutes. Something already answering there (a server the person
     * started in the terminal) counts as running. `error` is a catalogue code: dev_exited, dev_no_answer.
     * Without an address (D184), the one the server prints; also when it took another port than the one named.
     * `install` runs first, when the project's packages are not there.
     */
    async startDev(
      id: string,
      root: string,
      command: string,
      url: string | null,
      env: NodeJS.ProcessEnv = process.env,
      install?: string,
    ) {
      const l = liveOf(id);
      if (l.state === 'running' || l.state === 'starting') return;
      const attempt = (l.attempt = {});
      // another project of this list has the address now: what answers there is not this one
      const others = new Set(
        [...live.values()]
          .filter((x) => x !== l && (x.state === 'running' || x.state === 'starting'))
          .map((x) => x.port),
      );
      if (url && others.has(Number(new URL(url).port))) url = null;
      const at = (u: string | null) => ({ dev: u ?? 'dev', port: u ? Number(new URL(u).port) : null });
      Object.assign(l, { state: 'starting', error: null, log: [], ...at(url) });
      const log = (line: string) => say(l, line);
      if (url && (await answers(url))) {
        if (l.attempt === attempt) l.state = 'running';
        return;
      }
      if (l.attempt !== attempt) return;
      /** A command of the project's, its output in the log; when the server ends by itself, the run has failed. */
      const launch = (line: string, server: boolean) => {
        log(`$ ${line}`);
        const child = startCommand(line, root, env);
        l.child = child;
        for (const stream of [child.stdout, child.stderr]) stream?.on('data', lineReader(log).take);
        child.stdin?.end();
        child.on('error', () => void 0);
        const ended = new Promise<number | null>((r) => child.once('close', r));
        void ended.then((code) => {
          if (l.child !== child) return;
          l.child = null;
          log(`[exit ${code ?? 0}]`);
          if (l.state !== 'stopped' && (server || code !== 0))
            Object.assign(l, { state: 'failed', error: 'dev_exited' });
        });
        return { child, ended };
      };
      let child: ChildProcess;
      try {
        if (install) {
          await launch(install, false).ended;
          // stopped, started again meanwhile, or it did not install
          if (l.attempt !== attempt || (l.state as RunState) !== 'starting') return;
        }
        child = launch(command, true).child;
      } catch {
        Object.assign(l, { state: 'failed', error: 'dev_exited' });
        return;
      }
      const began = Date.now();
      const deadline = began + (Number(env.CRAEFTWARE_DEV_MS) || DEV_LIMIT);
      /** One that answers and may be the project's API: taken when nothing better comes. */
      let maybe: { url: string; since: number } | null = null;
      while (Date.now() < deadline) {
        // the address named has a few seconds before one it printed is taken for it
        const said = url && Date.now() - began < 5000 ? [] : printed(l.log);
        let there = url && (await answers(url)) ? url : null;
        for (const p of there ? [] : said) {
          if (others.has(Number(new URL(p.url).port)) || !(await answers(p.url))) continue;
          if (p.local || (await givesPage(p.url))) there = p.url;
          else maybe ??= { url: p.url, since: Date.now() };
          if (there) break;
        }
        if (l.child !== child) return;
        if (!there && maybe && Date.now() - maybe.since > 5000) there = maybe.url;
        if (there) return void Object.assign(l, { state: 'running', ...at(there) });
        await new Promise((r) => setTimeout(r, 300));
      }
      if (l.child === child) {
        l.child = null;
        killTree(child);
        Object.assign(l, { state: 'failed', error: 'dev_no_answer' });
      }
    },

    /** Start the project (install and build first when needed); returns once it answers, or fails. */
    /** `framer`: the platform's own origin, which may show the back office in a frame (D110). */
    async start(id: string, root: string, name: string, framer?: string, hostedUrl?: string) {
      const l = liveOf(id);
      if (l.state === 'running' || l.state === 'starting') return;
      const attempt = (l.attempt = {});
      /** Stopped meanwhile: what this start was preparing is not wanted any more. */
      const given = () => l.attempt !== attempt;
      l.state = 'starting';
      l.error = null;
      l.log = [];
      l.dev = undefined;
      const log = (line: string) => {
        if (!given()) say(l, line);
      };
      try {
        const s = saved(id, name);
        mailTo.set(id, s.admin.email);
        await installs.ensure(id, root, log);
        if (given()) return;
        await shell('npm run build', root, log);
        if (given()) return;
        // a hosted database (D117) is used as given; otherwise the platform's own PostgreSQL
        let databaseUrl = hostedUrl;
        if (!databaseUrl) {
          log('Starting the local database…');
          const db = await postgres();
          await sql(async (client) => {
            const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [s.db]);
            if (!exists.rowCount) await client.query(`CREATE DATABASE "${s.db}" ENCODING 'UTF8' TEMPLATE template0`);
          });
          databaseUrl = addressOf(db, s.db);
        } else log('Using the hosted database.');
        const sinkPort = (await mails()).port;
        const port = await freePort();
        const uploads = path.join(runsDir, id, 'uploads');
        fs.mkdirSync(uploads, { recursive: true });
        if (given()) return;
        log(`Starting ${name} on port ${port}…`);
        l.startedAt = new Date().toISOString();
        const child = spawn(process.execPath, [path.join('dist', 'core', 'server.js')], {
          cwd: root,
          windowsHide: true,
          env: serverEnv({ name, port, databaseUrl, ...s, uploads, mailPort: sinkPort, framer }),
        });
        l.child = child;
        l.port = port;
        const take = (chunk: Buffer) =>
          chunk
            .toString('utf8')
            .split(/\r?\n/)
            .filter((x) => x.trim())
            .forEach(log);
        child.stdout?.on('data', take);
        child.stderr?.on('data', take);
        child.on('close', (code) => {
          if (l.child !== child) return;
          l.child = null;
          if (l.state !== 'stopped') {
            l.state = 'failed';
            l.error = `The server stopped (exit ${code}).`;
          }
        });
        // a Spring Boot core builds and starts Java first: give it time
        const deadline = Date.now() + 240_000;
        while (Date.now() < deadline) {
          if (given()) return;
          if (l.child !== child) throw new Error(l.error ?? 'The server stopped.');
          if (await healthy(port)) {
            const embeddable = !!framer && (await framable(port, framer));
            if (given()) return;
            l.embeddable = embeddable;
            l.state = 'running';
            log(`Ready: http://localhost:${port}/admin`);
            return;
          }
          await new Promise((r) => setTimeout(r, 750));
        }
        throw new Error('The server did not answer within 4 minutes.');
      } catch (e) {
        if (given()) return;
        if (l.child) killTree(l.child);
        l.child = null;
        l.state = 'failed';
        l.error = e instanceof Error ? e.message : String(e);
        log(l.error);
      }
    },

    /** What a project runs with here: its uploads, its secret, its first administrator (D151). */
    identity(id: string, name: string) {
      const { jwtSecret, admin } = saved(id, name);
      return { jwtSecret, admin, uploads: path.join(runsDir, id, 'uploads') };
    },
    /**
     * A copy of a project's local database under another name (D151): its address. An empty one when the
     * project never ran here. PostgreSQL refuses while something is connected to it (code 55006).
     */
    async copyDatabase(id: string, name: string, to: string): Promise<string> {
      const { db } = saved(id, name);
      await sql(async (client) => {
        const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [db]);
        // a server just stopped takes a moment to let go
        for (let n = 0; ; n++)
          try {
            await client.query(
              `CREATE DATABASE "${to}" ${exists.rowCount ? `TEMPLATE "${db}"` : `ENCODING 'UTF8' TEMPLATE template0`}`,
            );
            return;
          } catch (e) {
            if ((e as { code?: string }).code !== '55006' || n >= 4) throw e;
            await new Promise((r) => setTimeout(r, 500));
          }
      });
      return addressOf(await postgres(), to);
    },
    /** Removes such a copy, whatever is still connected to it. */
    async dropDatabase(copy: string) {
      if (!copy.startsWith('fkv_')) throw new Error(`Not a throwaway database: ${copy}`);
      await sql((client) => client.query(`DROP DATABASE IF EXISTS "${copy}" WITH (FORCE)`));
    },
    /** Work to finish before the local PostgreSQL stops. */
    beforeClose(work: () => Promise<void>) {
      closing.push(work);
    },

    stop(id: string) {
      const l = liveOf(id);
      l.state = 'stopped';
      l.attempt = undefined;
      if (l.child) killTree(l.child);
      l.child = null;
      l.port = null;
    },

    async closeAll() {
      await Promise.allSettled(closing.map((work) => work()));
      for (const [, l] of live) {
        l.state = 'stopped';
        l.attempt = undefined;
        if (l.child) killTree(l.child);
        l.child = null;
      }
      sink?.close();
      sink = null;
      if (pg) await pg.stop().catch(() => {});
      pg = null;
    },
  };
}
export type Runner = ReturnType<typeof createRunner>;

/** Every runner, so the platform's exit stops them all. */
export function track(r: Runner) {
  runners.add(r);
  return r;
}

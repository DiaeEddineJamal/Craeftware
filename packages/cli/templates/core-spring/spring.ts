/*
 * Craeftware core: the Spring Boot side, started by the Node host. Do not edit (CLAUDE.md).
 *
 * The modules run in a Spring Boot app (core/spring, built into dist/spring/app.jar), which the
 * host starts as a child process on a local port, with the database, the site's languages and a
 * secret made for this start in its environment, then waits for. It listens on localhost only and
 * answers the engine only (the secret). When it stops on its own, the host stops too, so the
 * process manager restarts both (DECISIONS.md D72, D76).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type SpringSite = {
  locales: readonly string[];
  defaultLocale: string;
  localizeByDefault: boolean;
  /** "copy" in each of the site's languages, for duplicated items. */
  copySuffix: Record<string, string>;
};

/** A free local port (SPRING_PORT when set). */
async function freePort(env: NodeJS.ProcessEnv): Promise<number> {
  if (env.SPRING_PORT) return Number(env.SPRING_PORT);
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

/** postgres://user:pass@host:port/db?sslmode=… as Spring's datasource settings. */
export function jdbcSettings(databaseUrl: string): Record<string, string> {
  const u = new URL(databaseUrl);
  const query = u.search ? u.search : '';
  return {
    SPRING_DATASOURCE_URL: `jdbc:postgresql://${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}${query}`,
    SPRING_DATASOURCE_USERNAME: decodeURIComponent(u.username),
    SPRING_DATASOURCE_PASSWORD: decodeURIComponent(u.password),
  };
}

/**
 * Where the Spring app will listen and the secret it will check: known before the engine is
 * created, since the engine forwards to it. `start` launches it.
 */
export async function prepareSpring(env: NodeJS.ProcessEnv = process.env) {
  const port = await freePort(env);
  const secret = crypto.randomBytes(32).toString('hex');
  const url = `http://127.0.0.1:${port}`;
  const jar = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'spring', 'app.jar');
  let child: ChildProcess | undefined;
  let stopping = false;

  async function start(site: SpringSite, databaseUrl: string, timeoutMs = 120_000) {
    if (!fs.existsSync(jar)) throw new Error(`${jar} is missing: run \`npm run build\` first.`);
    const java = env.JAVA_HOME ? path.join(env.JAVA_HOME, 'bin', 'java') : 'java';
    child = spawn(java, ['-jar', jar], {
      env: {
        ...env,
        ...jdbcSettings(databaseUrl),
        SERVER_PORT: String(port),
        SERVER_ADDRESS: '127.0.0.1',
        CRAEFTWARE_SECRET: secret,
        CRAEFTWARE_SITE: JSON.stringify(site),
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    const exited = new Promise<never>((_, reject) => {
      child!.once('error', (e) => reject(new Error(`Spring Boot could not start (${java}): ${e.message}`)));
      child!.once('exit', (code) => {
        if (!stopping) {
          console.error(`Spring Boot stopped (exit ${code}); stopping the server.`);
          process.exit(1);
        }
        reject(new Error(`Spring Boot stopped (exit ${code}).`));
      });
    });
    exited.catch(() => {});
    const deadline = Date.now() + timeoutMs;
    const ready = (async () => {
      while (Date.now() < deadline) {
        try {
          const r = await fetch(`${url}/internal/ready`, { headers: { 'x-craeftware-secret': secret } });
          if (r.ok) return;
        } catch {
          /* not listening yet */
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      throw new Error(`Spring Boot did not start within ${timeoutMs / 1000} s.`);
    })();
    await Promise.race([ready, exited]);
  }

  /** Stop the Spring app (on SIGTERM). */
  async function stop() {
    stopping = true;
    if (!child || child.exitCode !== null) return;
    const done = new Promise((r) => child!.once('exit', r));
    child.kill('SIGTERM');
    await Promise.race([done, new Promise((r) => setTimeout(r, 10_000))]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }

  return { url, secret, start, stop };
}

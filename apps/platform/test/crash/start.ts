/** Starts a platform in its own process on a home folder, and talks to it (crash/platform.mjs). */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOKEN = 'crash-test-token';

export async function startPlatform(home: string, aiPath: string) {
  const child = spawn(
    process.execPath,
    [
      '--conditions=source',
      '--experimental-transform-types',
      '--no-warnings',
      '--import',
      pathToFileURL(path.join(here, 'ts-hooks.mjs')).href,
      path.join(here, 'platform.mjs'),
      home,
    ],
    {
      env: { ...process.env, AI_PATH: aiPath, TOKEN, CRAEFTWARE_KEEP_AWAKE: 'off' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  let out = '';
  child.stderr.on('data', (d) => (out += d));
  const port = await new Promise<number>((resolve, reject) => {
    child.stdout.on('data', (d) => {
      out += d;
      const m = /port (\d+)/.exec(out);
      if (m) resolve(Number(m[1]));
    });
    child.on('exit', () => reject(new Error(`the platform did not start:\n${out}`)));
  });
  const api = async (p: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
    const r = await fetch(`http://localhost:${port}/api${p}`, {
      method,
      headers: { authorization: `Bearer ${TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: (await r.json().catch(() => null)) as any };
  };
  /** Dies at once, as in a crash or a power cut: none of its own code runs. */
  const crash = () =>
    new Promise<void>((resolve) => {
      child.on('exit', () => resolve());
      child.kill('SIGKILL');
    });
  return { api, crash, port, pid: child.pid! };
}

/** Asks again until the answer is the one waited for. */
export async function until<T>(ask: () => Promise<T>, ok: (v: T) => boolean, what: string, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await ask();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`never: ${what}\n${JSON.stringify(v)?.slice(0, 1500)}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

/** Removes a test's folder once nothing holds it: on Windows a program that just ended can, for a moment. */
export async function removeFolder(dir: string) {
  for (let n = 0; n < 60 && fs.existsSync(dir); n++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

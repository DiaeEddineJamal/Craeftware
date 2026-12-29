/*
 * The server as the desktop app starts it (DECISIONS.md D205): the token it is given for a restart, kept from what it
 * runs, the line that says it was asked to stop, and a port that is taken.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, expect, it } from 'vitest';
import { removeFolder } from './crash/start.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-main-'));
const started: ReturnType<typeof spawn>[] = [];
afterEach(() => started.splice(0).forEach((c) => c.kill('SIGKILL')));
afterAll(() => removeFolder(dir));

const listen = () =>
  new Promise<net.Server>((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => resolve(s));
  });
const portOf = (s: net.Server) => (s.address() as AddressInfo).port;
async function freePort() {
  const s = await listen();
  const port = portOf(s);
  await new Promise((r) => s.close(r));
  return port;
}

/** main.ts in a process of its own, which says at its end what is left of the token in its environment. */
function start(port: number, env: NodeJS.ProcessEnv) {
  const child = spawn(
    process.execPath,
    [
      '--conditions=source',
      '--experimental-transform-types',
      '--no-warnings',
      '--import',
      pathToFileURL(path.join(import.meta.dirname, 'crash/ts-hooks.mjs')).href,
      '--import',
      `data:text/javascript,process.on('exit',()=>console.log('left:',process.env.CRAEFTWARE_TOKEN))`,
      path.join(import.meta.dirname, '../server/main.ts'),
    ],
    {
      env: {
        ...process.env,
        CRAEFTWARE_HOME: path.join(dir, String(port)),
        CRAEFTWARE_KEEP_AWAKE: 'off',
        PLATFORM_PORT: String(port),
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  started.push(child);
  let out = '';
  const ended = new Promise<number | null>((resolve) => child.on('close', resolve));
  const token = new Promise<string | undefined>((resolve) => {
    const read = (d: Buffer) => {
      out += d;
      const m = /\?token=([\w-]+)/.exec(out);
      if (m) resolve(m[1]);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    void ended.then(() => resolve(undefined));
  });
  return { token, ended, out: () => out };
}

it('goes on with the token the app gives, hides it from what it runs, and says when it is asked to stop', async () => {
  const port = await freePort();
  const p = start(port, { CRAEFTWARE_DESKTOP: '1', CRAEFTWARE_TOKEN: 'the-token-before' });
  expect(await p.token, p.out()).toBe('the-token-before');
  const quit = await fetch(`http://localhost:${port}/api/quit`, {
    method: 'POST',
    headers: { authorization: 'Bearer the-token-before' },
  });
  expect(quit.status).toBe(200);
  expect(await p.ended).toBe(0);
  const lines = p.out().split(/\r?\n/);
  expect(lines).toContain('Craeftware is stopping');
  expect(lines).toContain('left: undefined');
});

it('makes its own token otherwise: none given by the app, or not started by the app', async () => {
  const app = start(await freePort(), { CRAEFTWARE_DESKTOP: '1', CRAEFTWARE_TOKEN: '' });
  const alone = start(await freePort(), { CRAEFTWARE_DESKTOP: '', CRAEFTWARE_TOKEN: 'someone-elses' });
  expect(await app.token, app.out()).toMatch(/^[\w-]{32}$/);
  expect(await alone.token, alone.out()).toMatch(/^[\w-]{32}$/);
});

it('fails on a port that is taken, and gives no address', async () => {
  const other = await listen();
  const p = start(portOf(other), { CRAEFTWARE_DESKTOP: '1' });
  expect(await p.ended).not.toBe(0);
  expect(p.out()).toContain('EADDRINUSE');
  expect(await p.token).toBeUndefined();
  await new Promise((r) => other.close(r));
});

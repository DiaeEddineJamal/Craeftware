/*
 * The platform's side of the desktop app (DECISIONS.md D111): /api/quit exists only on the server the
 * app started, and /api/system lists the tools Craeftware uses, found or not.
 */
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createPlatform } from '../server/app.js';
import { createHome } from '../server/home.js';

const TOKEN = 'test-token-0123456789';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-desktop-'));
const servers: ReturnType<ReturnType<typeof createPlatform>['listen']>[] = [];
afterAll(async () => {
  for (const s of servers) await new Promise((r) => s.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

async function start(quit?: () => void | Promise<void>) {
  const server = createPlatform({
    home: createHome(path.join(dir, `home-${servers.length}`)),
    token: TOKEN,
    quit,
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  return (p: string, method = 'GET', body?: unknown) =>
    fetch(base + p, {
      method,
      headers: { authorization: `Bearer ${TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
}

describe('the desktop app’s server', () => {
  it('stops only when the app started it', async () => {
    const browser = await start();
    expect((await browser('/api/quit', 'POST')).status).toBe(404);
    expect((await (await browser('/api/session')).json()).desktop).toBe(false);

    let quit = 0;
    const app = await start(async () => {
      await new Promise((r) => setTimeout(r, 100));
      quit++;
    });
    expect(await (await app('/api/working')).json()).toEqual({ ais: 0 });
    expect((await (await app('/api/session')).json()).desktop).toBe(true);
    expect((await app('/api/quit', 'POST')).status).toBe(200);
    // it answers once everything has stopped, as the app ends the server at that answer (D202)
    expect(quit).toBe(1);
  });

  it('lists the tools Craeftware uses, with what each is for', async () => {
    const api = await start();
    const tools = (await (await api('/api/system')).json()) as { name: string; need: string; ok: boolean }[];
    expect(tools.map((t) => t.name)).toEqual(['node', 'npm', 'git', 'java', 'claude', 'codex']);
    expect(tools.find((t) => t.name === 'node')).toMatchObject({ need: 'required', ok: true });
    expect(tools.find((t) => t.name === 'java')!.need).toBe('spring');
  }, 60_000);
});

describe('the first-launch onboarding (D114)', () => {
  it('is due until it is finished, then not again', async () => {
    const api = await start();
    expect((await (await api('/api/session')).json()).setup).toBe(false);
    expect((await api('/api/setup', 'POST')).status).toBe(200);
    expect((await (await api('/api/session')).json()).setup).toBe(true);
  });

  it('installs only the tools it knows, with fixed commands', async () => {
    const api = await start();
    expect((await api('/api/system/install/rm -rf', 'POST')).status).toBe(404);
    const installer = await (await api('/api/system/installer')).json();
    expect(typeof installer.winget).toBe('boolean');
    if (process.platform !== 'win32') {
      const r = await api('/api/system/install/git', 'POST');
      expect(r.status).toBe(400);
      expect((await r.json()).error).toBe('install_unsupported');
    }
  }, 60_000);
});

describe('a project’s database (D117)', () => {
  it('refuses what is not a PostgreSQL connection string, and says when one does not connect', async () => {
    const api = await start();
    expect((await api('/api/database/test', 'POST', { provider: 'neon', url: 'mysql://x' })).status).toBe(400);
    const r = await (
      await api('/api/database/test', 'POST', {
        provider: 'neon',
        url: 'postgresql://nobody:x@127.0.0.1:1/none?sslmode=disable',
      })
    ).json();
    expect(r.ok).toBe(false);
    expect(typeof r.error).toBe('string');
  }, 30_000);
});

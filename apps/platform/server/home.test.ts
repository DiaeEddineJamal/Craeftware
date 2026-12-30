/* The platform's data, kept from before the name Craeftware (D218). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { createPlatform } from './app.js';
import { createHome, homeIn, installationIn } from './home.js';

it('takes over the data kept under the old name, once, and its old address still works', () => {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-home-'));
  const [home, old] = [path.join(user, '.craeftware'), path.join(user, '.frescokit')];
  expect(homeIn(user)).toBe(home);
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'platform.json'), '{"projects":[]}');
  expect(homeIn(user)).toBe(home);
  expect(fs.readFileSync(path.join(home, 'platform.json'), 'utf8')).toBe('{"projects":[]}');
  expect(fs.existsSync(path.join(old, 'platform.json'))).toBe(true);
  expect(homeIn(user)).toBe(home);
  fs.unlinkSync(old);
  // both there: the new one is the one in use, the old one is left alone
  fs.mkdirSync(old);
  expect(homeIn(user)).toBe(home);
  expect(fs.existsSync(old)).toBe(true);
  fs.rmSync(user, { recursive: true });
});

it('suggests a folder with the name of today, and keeps one that was chosen (D219)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-home-'));
  const kept = (projectsDir: string) => {
    fs.writeFileSync(path.join(dir, 'platform.json'), JSON.stringify({ projectsDir, projects: [] }));
    return createHome(dir).read().projectsDir;
  };
  expect(kept(path.join(os.homedir(), 'FrescoKit', 'clients'))).toBe(path.join(os.homedir(), 'Craeftware', 'clients'));
  const own = path.join(os.homedir(), 'Work', 'FrescoKit');
  expect(kept(own)).toBe(own);
  fs.rmSync(dir, { recursive: true });
});

it('shows the onboarding once for each installation, whatever was kept from before (D219)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-home-'));
  const mark = path.join(dir, 'installed.txt');
  fs.writeFileSync(
    path.join(dir, 'platform.json'),
    JSON.stringify({ projectsDir: dir, projects: [{ path: dir }], setupDone: '2026-12-26T20:55:24.096Z' }),
  );
  const asked = async (finish = false) => {
    const app = createPlatform({ home: createHome(dir), token: 't', installation: installationIn(dir) });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const api = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
    const headers = { authorization: 'Bearer t', 'content-type': 'application/json' };
    try {
      if (finish) await fetch(`${api}/setup`, { method: 'POST', headers, body: '{}' });
      return !((await (await fetch(`${api}/session`, { headers })).json()) as { setup: boolean }).setup;
    } finally {
      server.close();
    }
  };
  // no mark: the platform run from its code, or an app installed before there was one
  expect(await asked()).toBe(false);
  fs.writeFileSync(mark, '');
  expect(await asked()).toBe(true);
  expect(await asked(true)).toBe(false);
  expect(await asked()).toBe(false);
  fs.utimesSync(mark, new Date(), new Date(Date.now() + 60_000));
  expect(await asked()).toBe(true);
  fs.rmSync(dir, { recursive: true, force: true });
});

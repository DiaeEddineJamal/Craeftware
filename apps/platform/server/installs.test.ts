import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { alive } from './commands.js';
import { createInstalls } from './installs.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-installs-'));
const FAKE = path.resolve('apps/platform/test/fake-install/install.mjs');
const COMMAND = `node "${FAKE}"`;
const LONG = 120_000;
let n = 0;
/** A project folder and a home folder of their own. */
const project = (mode: string) => {
  const root = path.join(dir, `p${++n}`);
  fs.mkdirSync(path.join(root, 'custom'), { recursive: true });
  fs.writeFileSync(path.join(root, 'custom', 'mine.txt'), 'mine');
  const set = (m: string) => fs.writeFileSync(path.join(root, 'install-mode'), m);
  set(mode);
  const home = path.join(dir, `home${n}`);
  return {
    root,
    home,
    set,
    id: `id${n}`,
    tries: () => fs.readFileSync(path.join(root, 'install-log'), 'utf8').trim().split('\n'),
  };
};
const until = async (what: () => boolean) => {
  while (!what()) await new Promise((r) => setTimeout(r, 50));
};
const pidsOf = async (root: string): Promise<number[]> => {
  const file = path.join(root, 'install-pids');
  await until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').endsWith(']'));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
const mine = (root: string) => fs.readFileSync(path.join(root, 'custom', 'mine.txt'), 'utf8');

const open: ReturnType<typeof createInstalls>[] = [];
const make = (home: string) => {
  const i = createInstalls(home, COMMAND);
  open.push(i);
  return i;
};
afterEach(() => open.splice(0).forEach((i) => i.closeAll()));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

describe('installing a project', () => {
  it(
    'leaves no record when it ends well, and says it is done',
    async () => {
      const p = project('ok');
      const installs = make(p.home);
      const said: string[] = [];
      await installs.start(p.id, p.root, (l) => said.push(l));
      expect(said).toContain('installing (ok)');
      expect(installs.status(p.id)).toMatchObject({ state: 'done' });
      expect(installs.unfinished(p.id)).toBeNull();
      expect(make(p.home).status(p.id)).toBeNull();
    },
    LONG,
  );

  it(
    'stops the whole tree and only that, then tries again from a clean node_modules',
    async () => {
      const p = project('hang');
      const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      const installs = make(p.home);
      const end = installs.start(p.id, p.root).catch((e) => e.message);
      const pids = await pidsOf(p.root);
      expect(installs.status(p.id)).toMatchObject({ state: 'running' });
      // asked for again meanwhile: the same install, not a second one
      const joined = installs.start(p.id, p.root).catch((e) => e.message);
      expect(installs.stop(p.id)).toBe(true);
      expect(await end).toBe('install_stopped');
      expect(await joined).toBe('install_stopped');
      await until(() => !pids.some(alive));
      expect(alive(other.pid!)).toBe(true);
      other.kill();
      expect(installs.status(p.id)).toMatchObject({ state: 'stopped' });
      expect(installs.stop(p.id)).toBe(false);
      // stopping removes nothing
      expect(fs.existsSync(path.join(p.root, 'node_modules', 'half', 'left'))).toBe(true);

      p.set('ok');
      await installs.start(p.id, p.root);
      expect(p.tries()).toEqual(['hang clean', 'ok clean']);
      expect(installs.unfinished(p.id)).toBeNull();
      expect(mine(p.root)).toBe('mine');
    },
    LONG,
  );

  it(
    'keeps what a failed install said, also for the next platform',
    async () => {
      const p = project('fail');
      await expect(make(p.home).start(p.id, p.root)).rejects.toThrow('failed (exit 1)');
      const next = make(p.home);
      expect(next.status(p.id)).toMatchObject({ state: 'failed' });
      expect(next.status(p.id)!.lines).toContain('npm error network');
      p.set('ok');
      // a run of the project installs it first
      await next.ensure(p.id, p.root, () => {});
      expect(p.tries()).toEqual(['fail clean', 'ok clean']);
    },
    LONG,
  );

  it(
    'never removes a node_modules that was there before',
    async () => {
      const p = project('fail');
      fs.mkdirSync(path.join(p.root, 'node_modules', 'theirs'), { recursive: true });
      const installs = make(p.home);
      await expect(installs.start(p.id, p.root)).rejects.toThrow();
      p.set('ok');
      await installs.start(p.id, p.root);
      expect(p.tries()).toEqual(['fail clean', 'ok over the old one']);
      expect(fs.existsSync(path.join(p.root, 'node_modules', 'theirs'))).toBe(true);
    },
    LONG,
  );

  it(
    'never removes one the person finished by hand since, and takes it as installed',
    async () => {
      const p = project('fail');
      const installs = make(p.home);
      await expect(installs.start(p.id, p.root)).rejects.toThrow();
      const marker = path.join(p.root, 'node_modules', '.package-lock.json');
      fs.writeFileSync(marker, '{}');
      const later = new Date(Date.now() + 5000);
      fs.utimesSync(marker, later, later);
      expect(installs.status(p.id)).toBeNull();
      await installs.ensure(p.id, p.root, () => {});
      expect(p.tries()).toEqual(['fail clean']);
    },
    LONG,
  );

  it(
    'does not follow a node_modules that is a link elsewhere',
    async () => {
      const p = project('fail');
      const installs = make(p.home);
      await expect(installs.start(p.id, p.root)).rejects.toThrow();
      const elsewhere = path.join(dir, 'elsewhere');
      fs.mkdirSync(elsewhere);
      fs.writeFileSync(path.join(elsewhere, 'keep'), '');
      fs.rmSync(path.join(p.root, 'node_modules'), { recursive: true });
      fs.symlinkSync(elsewhere, path.join(p.root, 'node_modules'), 'junction');
      p.set('ok');
      await installs.start(p.id, p.root);
      expect(fs.existsSync(path.join(elsewhere, 'keep'))).toBe(true);
    },
    LONG,
  );

  it(
    'after a platform that died: ends what it left at work, says interrupted, and tries again',
    async () => {
      const p = project('hang');
      // the install as that platform started it, with its record
      const child = spawn(COMMAND, {
        cwd: p.root,
        shell: true,
        stdio: 'ignore',
        detached: process.platform !== 'win32',
      });
      const startedAt = Date.now();
      const pids = await pidsOf(p.root);
      const gone = spawn(process.execPath, ['-e', '0']);
      await new Promise((r) => gone.on('close', r));
      fs.mkdirSync(path.join(p.home, 'installs'), { recursive: true });
      const record = { root: p.root, state: 'running', startedAt, pid: child.pid, by: gone.pid, made: true, lines: [] };
      const file = path.join(p.home, 'installs', `${p.id}.json`);

      // the same process number, but a start long ago: another program, left alone
      fs.writeFileSync(file, JSON.stringify({ ...record, startedAt: startedAt - 3_600_000 }));
      make(p.home).recover();
      expect(pids.every(alive)).toBe(true);

      fs.writeFileSync(file, JSON.stringify(record));
      const installs = make(p.home);
      installs.recover();
      await until(() => !pids.some(alive));
      expect(installs.status(p.id)).toMatchObject({ state: 'interrupted' });
      p.set('ok');
      await installs.start(p.id, p.root);
      expect(p.tries()).toEqual(['hang clean', 'ok clean']);
    },
    LONG,
  );

  it(
    'leaves alone an install another open platform is doing',
    async () => {
      const p = project('hang');
      const child = spawn(COMMAND, {
        cwd: p.root,
        shell: true,
        stdio: 'ignore',
        detached: process.platform !== 'win32',
      });
      const startedAt = Date.now();
      const pids = await pidsOf(p.root);
      const platform = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      fs.mkdirSync(path.join(p.home, 'installs'), { recursive: true });
      fs.writeFileSync(
        path.join(p.home, 'installs', `${p.id}.json`),
        JSON.stringify({
          root: p.root,
          state: 'running',
          startedAt,
          pid: child.pid,
          by: platform.pid,
          made: true,
          lines: [],
        }),
      );
      const installs = make(p.home);
      installs.recover();
      expect(pids.every(alive)).toBe(true);
      expect(installs.status(p.id)).toMatchObject({ state: 'running' });
      // neither a run nor another try touches it
      await expect(installs.ensure(p.id, p.root, () => {})).rejects.toThrow('install_elsewhere');
      expect(pids.every(alive)).toBe(true);
      // the person can still stop it from here
      expect(installs.stop(p.id)).toBe(true);
      await until(() => !pids.some(alive));
      expect(installs.status(p.id)).toMatchObject({ state: 'stopped' });
      platform.kill();
    },
    LONG,
  );
});

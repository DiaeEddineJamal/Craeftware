/*
 * The AI's version run before Apply (DECISIONS.md D151), with the platform's real local PostgreSQL and
 * small stand-ins for a project's server: it never touches the project's own database, refuses when it
 * cannot copy it, and leaves nothing behind.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { create } from '@craeftware/cli';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { alive } from '../server/commands.js';
import { removeFolder, until } from './crash/start.js';
import { serve } from './serve.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-versions-'));
vi.setConfig({ testTimeout: 180_000 });

/** A project's server: counts its starts in its database, says which one it uses, and sends a mail. */
const SERVER = `
const http = require('node:http'), net = require('node:net'), fs = require('node:fs'), pg = require('pg');
(async () => {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  db.on('error', () => process.exit(1));
  await db.connect();
  await db.query('CREATE TABLE IF NOT EXISTS starts (n serial)');
  await db.query('INSERT INTO starts DEFAULT VALUES');
  const s = net.connect(process.env.SMTP_PORT, '127.0.0.1');
  s.write(['EHLO x', 'MAIL FROM:<a@b>', 'RCPT TO:<c@d>', 'DATA', 'Subject: Code', '', 'Your code is 123456', '.', 'QUIT', ''].join('\\r\\n'));
  http.createServer(async (req, res) => {
    if (req.url === '/api/health') return res.end('ok');
    const { rows } = await db.query('SELECT current_database() AS db, count(*)::int AS starts FROM starts');
    res.end(JSON.stringify({ ...rows[0], hooks: fs.readFileSync('hooks.txt', 'utf8') }));
  }).listen(process.env.PORT, '127.0.0.1');
})();`;
const BUILD = `
const fs = require('node:fs');
fs.mkdirSync('dist/core', { recursive: true });
fs.writeFileSync('dist/core/server.js', ${JSON.stringify(SERVER)});
fs.writeFileSync('hooks.txt', fs.readFileSync('custom/hooks.ts', 'utf8'));`;

let p: Awaited<ReturnType<typeof serve>>;
let root = '';
let pid = '';
const say = async (port: number) => (await fetch(`http://localhost:${port}/`)).json() as Promise<any>;
const settled = (at: string) =>
  until(
    async () => (await p.api(at)).body,
    (v) => v.state !== 'starting',
    'the version started or failed',
    150_000,
  );
const versions = () => {
  const home = path.join(p.home.dir, 'versions');
  return fs.existsSync(home) ? fs.readdirSync(home) : [];
};

beforeAll(async () => {
  ({ root } = await create(path.join(dir, 'client'), { from: 'starter', git: false }));
  fs.writeFileSync(path.join(root, 'build.cjs'), BUILD);
  const file = path.join(root, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(
    file,
    JSON.stringify({ ...pkg, type: 'commonjs', scripts: { ...pkg.scripts, build: 'node build.cjs' } }),
  );
  fs.symlinkSync(path.join(repo, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  p = await serve(dir);
  pid = (await p.api('/projects', { path: root })).body.id;
}, 120_000);
afterAll(async () => {
  await p.app.runner.closeAll();
  await p.close();
  fs.unlinkSync(path.join(root, 'node_modules'));
  await removeFolder(dir);
}, 60_000);

describe('a template project (D151)', () => {
  it('runs the AI’s files on a throwaway copy of the database, and leaves nothing', async () => {
    // the project ran here once: its own database holds one start
    await p.api(`/projects/${pid}/run`, {});
    const own = await until(
      async () => (await p.api(`/projects/${pid}/run`)).body,
      (r) => r.state === 'running' || r.state === 'failed',
      'the project ran',
      150_000,
    );
    expect(own.state).toBe('running');
    const { db } = await say(own.port);
    const c = await p.conversation(pid);
    await c.ask('make it better');

    // while it runs, its database cannot be copied: nothing starts, and the project is left alone
    const refused = await p.api(c.at('/version'), {});
    expect([refused.status, refused.body.error]).toEqual([409, 'version_db_busy']);
    expect((await say(own.port)).starts).toBe(1);

    expect((await p.api(c.at('/version'), { stopRun: true })).status).toBe(200);
    const v = await settled(c.at('/version'));
    expect(v, v.log.join('\n')).toMatchObject({ state: 'running', path: '/admin/', scratch: false });
    const shown = await say(v.port);
    expect(shown.hooks).toContain('written by the fake Claude Code');
    expect(shown.db).toMatch(/^fkv_/);
    // the copy had the project's data
    expect(shown.starts).toBe(2);
    const mailed = await until(
      async () => (await p.api(c.at('/version'))).body,
      (x) => x.mails.length > 0,
      'its mail was caught',
    );
    expect(mailed.mails[0].code).toBe('123456');
    // built aside: the working copy, so the review, has nothing of it
    expect((await c.read()).review.changes.map((x: any) => x.path)).not.toContain('hooks.txt');

    // Discard ends it: server, folder, database
    expect((await p.api(c.at('/discard'), {})).status).toBe(200);
    await expect(say(v.port)).rejects.toThrow();
    expect(versions()).toEqual([]);
    expect(fs.existsSync(path.join(repo, 'node_modules', 'pg'))).toBe(true);

    // the project's own data never moved
    await p.api(`/projects/${pid}/run`, {});
    const again = await until(
      async () => (await p.api(`/projects/${pid}/run`)).body,
      (r) => r.state === 'running' || r.state === 'failed',
      'the project ran again',
      150_000,
    );
    expect(await say(again.port)).toMatchObject({ db, starts: 2 });
    await p.api(`/projects/${pid}/run/stop`, {});
  });

  it('is never started on a hosted database', async () => {
    p.home.update((d) => {
      d.projects[0]!.database = { kind: 'hosted', provider: 'supabase', url: 'postgresql://u:p@db.example.com/x' };
    });
    const c = await p.conversation(pid);
    await c.ask('make it better');
    const r = await p.api(c.at('/version'), { stopRun: true, confirm: true });
    expect([r.status, r.body.error]).toEqual([409, 'version_hosted']);
    expect((await p.api(c.at('/version'))).body.state).toBe('stopped');
    p.home.update((d) => void delete d.projects[0]!.database);
    await p.api(c.at('/discard'), {});
  });

  it('says so when the AI’s version does not build', async () => {
    const c = await p.conversation(pid);
    await c.ask('make it better');
    const copy = path.join(p.home.dir, 'worktrees', c.cid);
    fs.writeFileSync(path.join(copy, 'build.cjs'), 'console.error("a type error"); process.exit(2);');
    await p.api(c.at('/version'), {});
    const v = await settled(c.at('/version'));
    expect(v).toMatchObject({ state: 'failed', error: 'version_build' });
    expect(v.log.join('\n')).toContain('a type error');
    await until(
      async () => versions(),
      (x) => !x.length,
      'its folder and database went',
    );
    await p.api(c.at('/discard'), {});
  });
});

describe('a project from scratch (D151)', () => {
  const DEV = `
const fs = require('node:fs');
fs.writeFileSync('made-by-dev.txt', 'cache');
const s = require('node:http').createServer((req, res) => res.end(fs.readFileSync('idea.txt', 'utf8')));
s.listen(process.env.PORT, '127.0.0.1', () => console.log('ready'));`;

  it('warns once, runs the dev command on another port, and keeps its files out of the review', async () => {
    const folder = path.join(dir, 'app');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'dev.cjs'), DEV);
    fs.writeFileSync(path.join(folder, 'idea.txt'), 'old\n');
    execFileSync('git', ['init', '-q'], { cwd: folder });
    const id = await p.scratch(folder);
    const c = await p.conversation(id);
    await c.ask('append fresh to idea.txt');
    expect((await p.api(c.at('/version'), {})).body.error).toBe('version_no_dev');
    // something of the person's answers at the project's address
    const own = spawn(process.execPath, [
      '-e',
      "require('http').createServer((q,s)=>s.end('own')).listen(0,'127.0.0.1',function(){console.log(this.address().port)})",
    ]);
    const ownPort = Number(await new Promise((r) => own.stdout.once('data', (d) => r(String(d)))));
    try {
      p.home.update((d) => {
        d.projects.find((x) => x.path === folder)!.forge = {
          devCommand: 'node dev.cjs',
          devUrl: `http://localhost:${ownPort}/`,
        } as never;
      });
      expect((await p.api(c.at('/version'), {})).body.error).toBe('version_confirm');
      expect((await p.api(c.at('/version'), { confirm: true })).status).toBe(200);
      const v = await settled(c.at('/version'));
      expect(v, v.log.join('\n')).toMatchObject({ state: 'running', scratch: true, admin: null });
      expect(v.port).not.toBe(ownPort);
      // git may give the copy Windows line ends
      const shown = async () => (await (await fetch(`http://localhost:${v.port}/`)).text()).replaceAll('\r', '');
      expect(await shown()).toBe('old\nfresh\n');

      // the AI carries on in the same copy: its change shows, the dev server's file does not
      await c.ask('append more to idea.txt');
      expect(await shown()).toBe('old\nfresh\nmore\n');
      expect((await c.read()).review.changes.map((x: any) => x.path)).not.toContain('made-by-dev.txt');
      // and what a crash would leave says the same: the AI's new file is not the dev server's
      await c.ask('write into second.txt');
      const left = JSON.parse(fs.readFileSync(path.join(p.home.dir, 'versions', `${c.cid}.json`), 'utf8'));
      expect(left.before).toContain('second.txt');
      const applied = await p.api(c.at('/apply'), { files: ['idea.txt'] });
      expect(applied.body.applied).toEqual(['idea.txt']);
      await expect(fetch(`http://localhost:${v.port}/`)).rejects.toThrow();
      expect(versions()).toEqual([]);

      // asked once for the project
      await c.ask('append last to idea.txt');
      expect((await p.api(c.at('/version'), {})).status).toBe(200);
      await settled(c.at('/version'));
      await p.api(c.at('/version'), undefined, 'DELETE');
      expect((await p.api(c.at('/version'))).body.state).toBe('stopped');
    } finally {
      own.kill();
    }
  });
});

describe('after a crash (D151)', () => {
  it('the next platform stops what was left and clears it', async () => {
    const home = fs.mkdtempSync(path.join(dir, 'home-'));
    const left = path.join(home, 'versions', 'abcdefabcdef');
    fs.mkdirSync(left, { recursive: true });
    fs.symlinkSync(path.join(repo, 'node_modules'), path.join(left, 'node_modules'), 'junction');
    const script = path.join(left, 'server.cjs');
    fs.writeFileSync(script, 'setInterval(() => {}, 1000)');
    const orphan = spawn(process.execPath, [script], { stdio: 'ignore' });
    const dead = spawn(process.execPath, ['-e', '0']);
    await new Promise((r) => dead.once('exit', r));
    fs.writeFileSync(
      `${left}.json`,
      JSON.stringify({ platform: dead.pid, run: '0', child: { pid: orphan.pid, mark: script }, dir: left }),
    );
    const { createHome } = await import('../server/home.js');
    const { createPlatform } = await import('../server/app.js');
    const app = createPlatform({ home: createHome(home), token: 't' });
    await until(
      async () => fs.readdirSync(path.join(home, 'versions')),
      (x) => !x.length,
      'cleared',
    );
    await until(
      async () => alive(orphan.pid!),
      (x) => !x,
      'stopped',
    );
    expect(fs.existsSync(path.join(repo, 'node_modules', 'pg'))).toBe(true);
    app.ai.closeAll();
  });
});

/*
 * The pull request's routes (DECISIONS.md D179) over a whole conversation with the fake Claude Code and a
 * pretend GitHub: from the review, with nothing applied, then again after an Apply. What it holds is tested on
 * its own in server/pull-request.test.ts.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-pull-route-'));
const root = path.join(dir, 'app');
const hub = path.join(dir, 'hub', 'Acme', 'app.git');
const state = path.join(dir, 'gh.json');
const at = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const git = (...args: string[]) => at(root, ...args);
let p: Awaited<ReturnType<typeof serve>>;
let pid = '';

beforeAll(async () => {
  fs.mkdirSync(root);
  fs.mkdirSync(hub, { recursive: true });
  at(hub, 'init', '--quiet', '--bare', '-b', 'main');
  fs.writeFileSync(path.join(root, 'README.md'), '# app\n');
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.test');
  git('config', 'core.autocrlf', 'false');
  git('config', `url.${path.join(dir, 'hub').replace(/\\/g, '/')}/.insteadOf`, 'https://github.com/');
  git('add', '-A');
  git('commit', '-qm', 'start');
  git('remote', 'add', 'origin', 'https://github.com/Acme/app.git');
  git('push', '-q', 'origin', 'main');
  fs.writeFileSync(
    state,
    JSON.stringify({ repo: 'Acme/app', pulls: [], accounts: { home: { active: true, sees: true, push: true } } }),
  );
  const fake = fileURLToPath(new URL('./fake-cli/gh.mjs', import.meta.url));
  p = await serve(dir, {}, { gh: [process.execPath, fake, state] });
  pid = await p.scratch(root);
});
afterAll(async () => {
  await p.close();
  await removeFolder(dir);
});
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

it('opens one from the review, adds to it from there, and again after an Apply; the project stays as it was', async () => {
  const c = await p.conversation(pid);
  expect((await p.api(c.at('/pull/plan'), {})).body.error).toBe('pr_nothing');
  await c.ask('write into notes.txt please');
  const send = async (files?: string[]) => {
    const plan = (await p.api(c.at('/pull/plan'), { files })).body;
    const shown = { ...plan, files: plan.files.map((f: any) => f.path) };
    const r = await p.api(c.at('/pull'), { title: plan.title, body: plan.body, files, shown });
    const job = await p.app.jobs.wait(r.body.job);
    return { plan, job, pull: (await c.read()).pull };
  };
  const first = await send(['notes.txt']);
  expect(first.plan).toMatchObject({ title: 'Write into notes.txt please', repo: 'Acme/app', account: 'home' });
  expect(first.plan.files).toEqual([{ path: 'notes.txt', kind: 'added' }]);
  expect(first.pull).toMatchObject({ number: 7, state: 'open' });
  expect(JSON.stringify(first.job)).not.toContain('token-of');
  expect(git('status', '--porcelain')).toBe('');
  expect(git('branch', '--format=%(refname:short)')).toBe('main');
  // the changes still wait for review
  expect((await c.read()).review.changes.map((x: any) => x.path)).toContain('notes.txt');

  await c.ask('append first to notes.txt');
  await send(['notes.txt']);
  expect(at(hub, 'show', `${first.pull.branch}:notes.txt`)).toBe('from the AI\nfirst');

  await p.api(c.at('/apply'), { files: ['notes.txt'] });
  expect((await p.api(c.at('/pull/plan'), {})).body).toMatchObject({ files: [], update: { number: 7 } });
  await c.ask('append second to notes.txt');
  const last = await send(['notes.txt']);
  expect(last.pull.number).toBe(7);
  expect(at(hub, 'show', `${first.pull.branch}:notes.txt`)).toBe('from the AI\nfirst\nsecond');
  expect(at(hub, 'rev-list', '--count', `main..${first.pull.branch}`)).toBe('3');
});

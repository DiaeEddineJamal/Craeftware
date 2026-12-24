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
  git('add', '-A');
  git('commit', '-qm', 'start');
  git('remote', 'add', 'origin', 'https://github.com/Acme/app.git');
  git('push', '-q', hub, 'main');
  fs.writeFileSync(
    state,
    JSON.stringify({ hub, repo: 'Acme/app', pulls: [], accounts: { home: { active: true, sees: true, push: true } } }),
  );
  const fake = fileURLToPath(new URL('./fake-cli/gh.mjs', import.meta.url));
  p = await serve(dir, {}, { gh: { command: [process.execPath, fake, state], address: () => hub } });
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
    const shown = { base: plan.base, print: plan.print };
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

it('never follows a link out of the project: its content is not sent, nor applied', async () => {
  const outside = path.join(dir, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'SECRET\n');
  const c = await p.conversation(pid);
  await c.ask('write into linked.txt please');
  const copy = path.join(p.home.dir, 'worktrees', c.cid);
  fs.symlinkSync(outside, path.join(copy, 'shared'), 'junction');
  let file = true;
  try {
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(copy, 'config.txt'), 'file');
  } catch {
    // Windows without the right to make file links: the folder's is enough
    file = false;
  }
  await c.ask('append more to linked.txt');
  const found = (await c.read()).review.changes as { path: string; allowed: boolean; reason?: string }[];
  // the pretend AI writes a core file too
  const own = ['core/x.ts', 'linked.txt'];
  const links = found.filter((x) => !own.includes(x.path));
  expect(links.length).toBeGreaterThan(0);
  expect(links.every((x) => !x.allowed && x.reason === 'file_link')).toBe(true);
  if (file) expect(links.map((x) => x.path)).toContain('config.txt');
  const files = found.map((x) => x.path);
  const plan = (await p.api(c.at('/pull/plan'), { files })).body;
  expect(plan.files.map((x: any) => x.path)).toEqual(own);
  expect(plan.left.map((x: any) => x.reason)).toEqual(links.map(() => 'link'));
  const applied = (await p.api(c.at('/apply'), { files })).body.applied;
  expect(applied.sort()).toEqual(own);
  expect(fs.existsSync(path.join(root, 'shared'))).toBe(false);
});

it('holds every Apply of the conversation, sent or not, and not one that was undone', async () => {
  const c = await p.conversation(pid);
  const apply = async (prompt: string, file: string) => {
    await c.ask(prompt);
    await p.api(c.at('/apply'), { files: [file] });
  };
  const plan = async () => (await p.api(c.at('/pull/plan'), {})).body;
  await apply('write into one.txt please', 'one.txt');
  await apply('write into two.txt please', 'two.txt');
  expect((await plan()).files.map((f: any) => f.path)).toEqual(['one.txt', 'two.txt']);
  await p.api(c.at('/undo'), {});
  const now = await plan();
  expect(now.files.map((f: any) => f.path)).toEqual(['one.txt']);
  // what it keeps for that never goes to the page
  expect((await c.read()).applies).toBeUndefined();
  // and goes with the conversation
  const kept = path.join(p.home.dir, 'applies', pid, c.cid);
  expect(fs.existsSync(kept)).toBe(true);
  await p.api(c.at(), undefined, 'DELETE');
  expect(fs.existsSync(kept)).toBe(false);
});

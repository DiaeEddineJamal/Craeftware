/* Start again from a message (D190): another conversation, with the files as they were then. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { serve } from './serve.js';

vi.setConfig({ testTimeout: 300_000 });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-again-'));
let s: Awaited<ReturnType<typeof serve>>;
beforeAll(async () => void (s = await serve(dir)));
afterAll(async () => {
  await s.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
const project = async (git = true) => {
  const root = fs.mkdtempSync(path.join(dir, 'app-'));
  fs.writeFileSync(path.join(root, 'notes.txt'), 'one\n');
  fs.writeFileSync(path.join(root, 'old.txt'), 'old\n');
  const run = (...args: string[]) => String(spawnSync('git', args, { cwd: root }).stdout).trim();
  if (git) {
    run('init', '--quiet');
    run('config', 'core.autocrlf', 'false');
    run('add', '-A');
    run('-c', 'user.name=T', '-c', 'user.email=t@t.test', 'commit', '-qm', 'start');
  }
  return { root, git: run, pid: await s.scratch(root) };
};
const at = (pid: string, cid: string, route = '') => `/projects/${pid}/conversations/${cid}${route}`;
const read = async (pid: string, cid: string) => (await s.api(at(pid, cid))).body;
const ask = async (pid: string, cid: string, prompt: string) => {
  const r = await s.api(at(pid, cid, '/turns'), { cli: 'claude', prompt });
  expect(r.body.error).toBeUndefined();
  return s.app.jobs.wait(r.body.job);
};
const notes = (c: any) => c.review?.changes.find((x: any) => x.path === 'notes.txt')?.diff ?? '';

it.each([true, false])('has the files as they were then, and leaves the first one alone (git: %s)', async (git) => {
  const { pid, root, git: run } = await project(git);
  const c = await s.conversation(pid);
  await c.ask('append two to notes.txt');
  await c.ask('append three to notes.txt');
  await c.ask('append four to notes.txt');
  const before = await c.read();
  expect(JSON.stringify(before)).not.toContain('"tree"');
  const made = (await s.api(c.at('/again'), { turn: before.turns[1].id })).body;
  const again = await read(pid, made.id);
  expect(again.turns.map((t: any) => t.prompt)).toEqual(['append two to notes.txt', 'append three to notes.txt']);
  expect(again).toMatchObject({ title: `(2) ${before.title}`, again: { cid: c.cid, files: 'then' } });
  expect(notes(again)).toContain('+three');
  expect(notes(again)).not.toContain('+four');
  // what a turn alone changed is still there to look at
  expect((await s.api(at(pid, made.id, `/turns/${again.turns[1].id}/changes`))).body.diff).toContain('+three');

  // each goes its own way, and only what is chosen reaches the project
  await ask(pid, made.id, 'append five to notes.txt');
  expect(notes(await read(pid, made.id))).toContain('+five');
  const told = fs
    .readdirSync(path.join(s.bin, 'sessions'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(s.bin, 'sessions', f), 'utf8')))
    .find((x) => path.basename(x.cwd) === made.id);
  expect(told.messages[0]).toContain('append three to notes.txt');
  expect(told.messages[0]).not.toContain('append four');
  expect(notes(await c.read())).toBe(notes(before));
  await s.api(at(pid, made.id, '/apply'), { files: ['notes.txt'] });
  expect(fs.readFileSync(path.join(root, 'notes.txt'), 'utf8')).toBe('one\ntwo\nthree\nfive\n');
  if (git) {
    // nothing of it among the project's branches, tags or files
    expect(run('for-each-ref')).toMatch(/^\S+ commit\trefs\/heads\/\S+$/);
  }
  // from the new one too, and with the first one gone
  const other = await read(pid, c.cid);
  const third = (await s.api(c.at('/again'), { turn: other.turns[1].id })).body.id;
  await s.api(at(pid, c.cid), undefined, 'DELETE');
  const last = (await s.api(at(pid, third, '/again'), { turn: other.turns[0].id })).body.id;
  expect(notes(await read(pid, last))).toContain('+two');
  expect(notes(await read(pid, last))).not.toContain('+three');
});

it('starts before a message too, and says when those files are gone', async () => {
  const { pid } = await project();
  const c = await s.conversation(pid);
  await c.ask('append two to notes.txt');
  await c.ask('append three to notes.txt');
  const [one, two] = (await c.read()).turns;
  const again = (body: object) => s.api(c.at('/again'), body);
  const id = (await again({ turn: two.id, before: true })).body.id;
  expect(notes(await read(pid, id))).not.toContain('+three');
  // before the first: nothing said, nothing changed
  const first = await read(pid, (await again({ turn: one.id, before: true })).body.id);
  expect(first).toMatchObject({ turns: [], review: null, again: { files: 'then' } });

  await s.api(c.at('/apply'), { files: ['notes.txt'] });
  // the project has it all: as after the last message, not as after the first
  expect((await again({ turn: one.id, before: true })).body.error).toBe('again_files');
  expect((await again({ turn: one.id })).body.error).toBe('again_files');
  const now = await read(pid, (await again({ turn: one.id, now: true })).body.id);
  expect(now).toMatchObject({ review: null, again: { files: 'now' } });
  expect((await again({ turn: 'nope' })).status).toBe(404);
});

it('has the files of the last answer though they were not noted then', async () => {
  const { pid } = await project();
  const c = await s.conversation(pid);
  await c.ask('append two to notes.txt');
  // a conversation of before D190
  const file = path.join(s.home.dir, 'conversations', pid, `${c.cid}.json`);
  const old = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete old.turns[0].state;
  fs.writeFileSync(file, JSON.stringify(old));
  const { id } = (await s.api(c.at('/again'), { turn: old.turns[0].id })).body;
  expect(notes(await read(pid, id))).toContain('+two');
});

it('sets the project up again without taking the AI’s work for the setup’s', async () => {
  const { pid } = await project();
  await s.api(
    '/forge/settings',
    { scope: pid, values: { setupCommand: "node -e \"fs.writeFileSync('made.txt','x')\"" } },
    'PUT',
  );
  const c = await s.conversation(pid);
  await c.ask('write into mine.txt');
  const id = (await s.api(c.at('/again'), { turn: (await c.read()).turns[0].id })).body.id;
  await ask(pid, id, 'append two to notes.txt');
  const files = (await read(pid, id)).review.changes.map((x: any) => x.path).sort();
  expect(files).toEqual(['core/x.ts', 'mine.txt', 'notes.txt']);
});

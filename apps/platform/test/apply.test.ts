/*
 * What Apply does with awkward files (review of 2026-12-22): names with accents or Arabic, Windows line ends,
 * a file that cannot be written, a module that is not valid JSON, an AI that uses git in its copy. And Stop
 * while a request waits for its turn.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { create } from '@frescokit/cli';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeFolder, until } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-apply-'));
vi.setConfig({ testTimeout: 90_000 });
let p: Awaited<ReturnType<typeof serve>>;
beforeAll(async () => {
  p = await serve(dir, { FRESCOKIT_AI_MAX_RUNS: '1' });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await p.close();
  await removeFolder(dir);
});

let n = 0;
const project = async (files: Record<string, string>, git = false) => {
  const folder = path.join(dir, `app-${++n}`);
  fs.mkdirSync(folder);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), text);
  if (git) {
    execFileSync('git', ['init', '-q'], { cwd: folder });
    execFileSync('git', ['add', '-A'], { cwd: folder, stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'start'], { cwd: folder });
  }
  const c = await p.conversation(await p.scratch(folder));
  const paths = async () => (await c.read()).review.changes.map((x: any) => x.path);
  const read = (name: string) => fs.readFileSync(path.join(folder, name), 'utf8');
  return { folder, c, paths, read, apply: (files: string[]) => p.api(c.at('/apply'), { files }) };
};

describe.each([
  ['a git repository', true],
  ['a plain folder', false],
])('Apply, in %s', (_, git) => {
  it('takes names with accents and in Arabic', async () => {
    const x = await project({ 'été.md': 'un\n' }, git);
    await x.c.ask('append deux to été.md');
    await x.c.ask('write into عربي.txt');
    const { changes } = (await x.c.read()).review;
    const of = (name: string) => changes.find((f: any) => f.path === name);
    expect(of('été.md')).toMatchObject({ kind: 'changed' });
    expect(of('été.md').diff).toContain('+deux');
    expect(of('عربي.txt').diff).toContain('+from the AI');
    expect((await x.apply(['été.md', 'عربي.txt'])).status).toBe(200);
    expect(x.read('été.md')).toBe('un\ndeux\n');
    expect(x.read('عربي.txt')).toBe('from the AI\n');
  });

  it.each(['true', 'false'])('keeps the project’s line ends, with core.autocrlf=%s', async (autocrlf) => {
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', 'core.autocrlf');
    vi.stubEnv('GIT_CONFIG_VALUE_0', autocrlf);
    const x = await project(
      { 'win.txt': 'one\r\ntwo\r\n', 'unix.txt': 'one\ntwo\n', 'both.txt': 'a\r\nb\r\nc\r\n' },
      git,
    );
    for (const f of ['win.txt', 'unix.txt', 'both.txt']) await x.c.ask(`append three to ${f}`);
    // changed by the person meanwhile: merged
    fs.writeFileSync(path.join(x.folder, 'both.txt'), 'A\r\nb\r\nc\r\n');
    const r = await x.apply(['win.txt', 'unix.txt', 'both.txt']);
    expect(r.body).toMatchObject({ merged: ['both.txt'] });
    expect(x.read('win.txt')).toBe('one\r\ntwo\r\nthree\r\n');
    expect(x.read('unix.txt')).toBe('one\ntwo\nthree\n');
    expect(x.read('both.txt')).toBe('A\r\nb\r\nc\r\nthree\r\n');
  });

  it('shows what the AI put in its copy’s git', async () => {
    const x = await project({ 'notes.txt': 'one\n' }, git);
    await x.c.ask('append two to notes.txt then commit');
    expect(await x.paths()).toContain('notes.txt');
    expect((await x.apply(['notes.txt'])).body.applied).toEqual(['notes.txt']);
    expect(x.read('notes.txt')).toBe('one\ntwo\n');
  });
});

describe('Apply, when something is wrong', () => {
  it('writes nothing when one file refuses, and works once it can', async () => {
    const x = await project({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
    await x.c.ask('append more to a.txt');
    await x.c.ask('append more to b.txt');
    fs.chmodSync(path.join(x.folder, 'b.txt'), 0o444);
    if (process.getuid?.() !== 0) {
      const refused = await x.apply(['a.txt', 'b.txt']);
      expect(refused).toMatchObject({ status: 409, body: { error: 'ai_apply_write', files: ['b.txt'] } });
      expect(x.read('a.txt')).toBe('a\n');
    }
    fs.chmodSync(path.join(x.folder, 'b.txt'), 0o644);
    expect((await x.apply(['a.txt', 'b.txt'])).status).toBe(200);
    expect((await p.api(x.c.at('/undo'), {})).body.restored).toEqual(['a.txt', 'b.txt']);
    expect([x.read('a.txt'), x.read('b.txt')]).toEqual(['a\n', 'b\n']);
  });

  it('is undone whole or not at all, and an undo cut short goes on (D205)', async () => {
    const x = await project({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
    await x.c.ask('append more to a.txt');
    await x.c.ask('append more to b.txt');
    await x.apply(['a.txt', 'b.txt']);
    const [a, b] = [x.read('a.txt'), path.join(x.folder, 'b.txt')];
    if (process.getuid?.() !== 0) {
      fs.chmodSync(b, 0o444);
      const refused = await p.api(x.c.at('/undo'), {});
      expect(refused).toMatchObject({ status: 409, body: { error: 'ai_undo_write', files: ['b.txt'] } });
      expect(x.read('a.txt')).toBe(a);
      fs.chmodSync(b, 0o644);
    }
    // one put back already, as a crash would leave it
    fs.writeFileSync(path.join(x.folder, 'a.txt'), 'a\n');
    expect((await p.api(x.c.at('/undo'), {})).body.restored).toEqual(['a.txt', 'b.txt']);
    expect([x.read('a.txt'), x.read('b.txt')]).toEqual(['a\n', 'b\n']);
  });

  it('gives each file its own diff, whatever its name or its words (D205)', async () => {
    const x = await project({ 'a.txt': 'a\n', 'gone.txt': 'g\n', 'z.txt': 'z\n' });
    await x.c.ask('append more to a.txt');
    const copy = p.app.ai.copyOf((await x.c.read()).run)!;
    fs.writeFileSync(path.join(copy, 'crème brûlée.txt'), 'one\rdiff --git a/x b/x\ndiff --git a/y b/y\n');
    fs.writeFileSync(path.join(copy, 'empty.txt'), '');
    fs.writeFileSync(path.join(copy, 'pic.bin'), Buffer.from([0, 1, 2]));
    fs.rmSync(path.join(copy, 'gone.txt'));
    await x.c.ask('append more to z.txt');
    const { changes } = (await x.c.read()).review;
    const diff = (f: string) => changes.find((c: any) => c.path === f).diff as string;
    expect(diff('a.txt')).toMatch(/^diff --git .*a\.txt[\s\S]*\+more\n$/);
    expect(diff('z.txt')).toContain('+more');
    expect(diff('z.txt')).not.toContain('a.txt');
    expect(diff('crème brûlée.txt').match(/^\+(one|diff --git)/gm)).toHaveLength(2);
    expect(diff('gone.txt')).toContain('-g');
    expect(diff('pic.bin')).toContain('Binary files');
    expect(diff('empty.txt')).toContain('new file');
  });

  it('can be undone when it brought a module that is not valid JSON', async () => {
    const { root } = await create(path.join(dir, 'client'), { from: 'starter', git: false });
    const pid = (await p.api('/projects', { path: root })).body.id;
    const c = await p.conversation(pid);
    await c.ask('make it better');
    const { run } = (await c.read()).review;
    const file = 'custom/modules/promo.module.json';
    const copy = p.app.ai.copyOf(run)!;
    fs.mkdirSync(path.join(copy, 'custom/modules'), { recursive: true });
    fs.writeFileSync(path.join(copy, file), '{ "name": "promo", }');
    await c.ask('again');
    const r = await p.api(c.at('/apply'), { files: [file] });
    expect(r).toMatchObject({ status: 200, body: { applied: [file], unread: true } });
    expect((await c.read()).undo.files).toEqual([file]);
    expect((await p.api(c.at('/undo'), {})).body.restored).toEqual([file]);
    expect(fs.existsSync(path.join(root, file))).toBe(false);
  });
});

it('Stop works on a request that waits for its turn, and leaves the turn to others', async () => {
  const busy = await project({ 'a.txt': 'a\n' });
  const waits = await project({ 'b.txt': 'b\n' });
  const first = await busy.c.start('slow');
  const second = await waits.c.start('append more to b.txt');
  expect([first.status, second.status]).toEqual([200, 200]);
  await p.api(waits.c.at('/stop'), {});
  const stopped = await until(
    () => waits.c.read(),
    (c: any) => c.turns[0].outcome !== 'working',
    'stopped while it waited',
    10_000,
  );
  expect(stopped.turns[0]).toMatchObject({ outcome: 'stopped' });
  await p.api(busy.c.at('/stop'), {});
  await until(
    () => busy.c.read(),
    (c: any) => c.turns[0].outcome === 'stopped',
    'stopped at work',
  );
  await waits.c.ask('append more to b.txt');
  expect(await waits.paths()).toContain('b.txt');
});

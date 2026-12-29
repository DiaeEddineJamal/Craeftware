/*
 * The Commit button's routes (DECISIONS.md D148) over a whole conversation: a request to the fake Claude
 * Code, Apply, Commit, then Undo. What a commit holds is tested on its own in server/commit.test.ts.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-commit-route-'));
const root = path.join(dir, 'app');
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
let p: Awaited<ReturnType<typeof serve>>;
let pid = '';

beforeAll(async () => {
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'README.md'), '# app\n');
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.test');
  git('config', 'core.autocrlf', 'false');
  git('add', '-A');
  git('commit', '-qm', 'start');
  p = await serve(dir);
  pid = await p.scratch(root);
});
afterAll(async () => {
  await p.close();
  await removeFolder(dir);
});

// many git and CLI starts each, slow on a busy computer
vi.setConfig({ testTimeout: 120_000 });

describe('Commit after Apply (D148)', () => {
  it('commits the applied files with the message given; Undo then leaves the commit in the history', async () => {
    const c = await p.conversation(pid);
    expect((await p.api(c.at('/commit'))).body.error).toBe('ai_undo_none');
    await c.ask('@Claude write into notes.txt please');
    await p.api(c.at('/apply'), { files: ['notes.txt', 'core/x.ts'] });
    fs.writeFileSync(path.join(root, 'mine.txt'), 'mine\n');

    const plan = (await p.api(c.at('/commit'))).body;
    expect(plan).toMatchObject({ problem: null, branch: 'main', left: [], message: 'Write into notes.txt please' });
    const files = plan.files.map((f: any) => f.path);
    expect(files.sort()).toEqual(['core/x.ts', 'notes.txt']);
    const done = await p.api(c.at('/commit'), { message: 'My own words', files });
    expect(done).toMatchObject({ status: 200, body: { branch: 'main', hash: git('rev-parse', 'HEAD') } });
    expect(git('log', '-1', '--format=%s')).toBe('My own words');
    expect(git('status', '--porcelain')).toBe('?? mine.txt');
    expect((await c.read()).undo.commit.hash).toBe(done.body.hash);
    // once is enough
    expect((await p.api(c.at('/commit'), { message: 'again' })).body.error).toBe('commit_nothing');

    const head = git('rev-parse', 'HEAD');
    expect((await p.api(c.at('/undo'), {})).body.restored.sort()).toEqual(['core/x.ts', 'notes.txt']);
    expect(git('rev-parse', 'HEAD')).toBe(head);
    // the files are as before, which now shows as a change to commit or not
    expect(
      git('status', '--porcelain')
        .split('\n')
        .map((l) => l.trim()),
    ).toEqual(['D core/x.ts', 'D notes.txt', '?? mine.txt']);
    git('checkout', '--', '.');
    fs.rmSync(path.join(root, 'mine.txt'));
  });

  it('commits a file two Applies in a row changed, whole; and a file Sinopis wrote along', async () => {
    const c = await p.conversation(pid);
    await c.ask('append first to notes.txt');
    await p.api(c.at('/apply'), { files: ['notes.txt'] });
    await c.ask('append second to notes.txt');
    await p.api(c.at('/apply'), { files: ['notes.txt'] });
    const { undo } = await c.read();
    p.app.ai.alsoWrote(undo.id, { path: 'index.ts', before: null, after: Buffer.from('made\n') });
    fs.writeFileSync(path.join(root, 'index.ts'), 'made\n');
    const plan = (await p.api(c.at('/commit'))).body;
    expect(plan).toMatchObject({ problem: null, left: [] });
    expect((await p.api(c.at('/commit'), { message: plan.message })).status).toBe(200);
    expect(git('show', 'HEAD:notes.txt')).toBe('from the AI\nfirst\nsecond');
    expect(git('show', 'HEAD:index.ts')).toBe('made');
    expect(git('status', '--porcelain')).toBe('');
  });
});

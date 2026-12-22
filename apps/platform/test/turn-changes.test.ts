/* What each turn changed (D158): its own step, not the whole proposal, and the review left as it was. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-turns-'));
let s: Awaited<ReturnType<typeof serve>>;
beforeAll(async () => void (s = await serve(dir)));
afterAll(async () => {
  await s.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

it.each([true, false])(
  'counts and shows one step (git: %s)',
  async (git) => {
    const root = fs.mkdtempSync(path.join(dir, 'app-'));
    fs.writeFileSync(path.join(root, 'notes.txt'), 'start\n');
    const run = (...args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (git) {
      run('init', '--quiet');
      run('add', '-A');
      run('-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'first');
    }
    const status = run('status', '--porcelain').stdout;
    const pid = await s.scratch(root);
    const c = await s.conversation(pid);
    await c.ask('append one to notes.txt');
    await c.ask('append two to notes.txt');
    await c.ask('hello there');
    const { turns, review } = await c.read();
    expect(turns[0].changed).toMatchObject({ added: expect.any(Number), removed: 0 });
    expect(turns[1].changed.files).toBeGreaterThan(0);
    const diffOf = async (n: number) => (await s.api(c.at(`/turns/${turns[n].id}/changes`))).body.diff as string;
    expect(await diffOf(0)).toContain('+one');
    const second = await diffOf(1);
    expect(second).toContain('+two');
    // the first step's line is only context by now
    expect(second).not.toContain('+one');
    expect(second).toContain(' one');
    // the review still holds everything, and the project itself is as it was
    const notes = review.changes.find((x: { path: string }) => x.path === 'notes.txt');
    expect(notes.diff).toContain('+one');
    expect(notes.diff).toContain('+two');
    expect(run('status', '--porcelain').stdout).toBe(status);
    expect((await s.api(c.at('/turns/..%2f..%2fprojects/changes'))).status).toBe(404);
    // gone with the conversation
    const kept = path.join(s.home.dir, 'turns', pid, c.cid);
    expect(fs.existsSync(kept)).toBe(true);
    await s.api(c.at(), undefined, 'DELETE');
    expect(fs.existsSync(kept)).toBe(false);
  },
  120_000,
);

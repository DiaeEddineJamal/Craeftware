/*
 * What a restart or a crash leaves (DECISIONS.md D138): a platform is run in its own process with the
 * fake CLIs, killed, and another started on the same home folder. Changes waiting for review are still
 * there and can be applied; a run at work comes back stopped with what it did; only copies nothing
 * refers to are cleared, and never another platform's.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { create } from '@craeftware/cli';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeFolder, startPlatform, until } from './crash/start.js';
// @ts-expect-error: a plain .mjs helper, shared with the e2e platform
import { fakeAiEnv } from './fake-cli/bin.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-restart-'));
type Platform = Awaited<ReturnType<typeof startPlatform>>;
const up = new Set<Platform>();
let aiPath: string;
let homes = 0;
const start = async (home: string) => {
  const p = await startPlatform(home, aiPath);
  up.add(p);
  return p;
};
const newHome = () => path.join(dir, `home-${++homes}`);

/** The three kinds of project: a template's, one from scratch in git, one from scratch without git. */
const kinds = {
  template: async () => ({
    body: { path: (await create(path.join(dir, 'client'), { from: 'starter', git: false })).root },
  }),
  git: async () => {
    const folder = path.join(dir, 'git-app');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'README.md'), '# app\n');
    execFileSync('git', ['init', '--quiet'], { cwd: folder });
    execFileSync('git', ['add', '-A'], { cwd: folder });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'start'], { cwd: folder });
    return { scratch: true, body: { name: 'Git app', path: folder } };
  },
  plain: async () => {
    const folder = path.join(dir, 'plain-app');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'README.md'), '# plain\n');
    return { scratch: true, body: { name: 'Plain app', path: folder } };
  },
};
type Kind = keyof typeof kinds;
const made: Partial<Record<Kind, Awaited<ReturnType<(typeof kinds)[Kind]>> & { scratch?: boolean }>> = {};

const add = async (p: Platform, kind: Kind) => {
  const k = made[kind]!;
  const r = await p.api(k.scratch ? '/projects/scratch' : '/projects', k.body);
  expect(r.status).toBe(200);
  return r.body.id as string;
};
const conversation = async (p: Platform, pid: string) => (await p.api(`/projects/${pid}/conversations`, {})).body.id;
const read = async (p: Platform, pid: string, cid: string) =>
  (await p.api(`/projects/${pid}/conversations/${cid}`)).body;
const send = (p: Platform, pid: string, cid: string, prompt: string) =>
  p.api(`/projects/${pid}/conversations/${cid}/turns`, { cli: 'claude', prompt });
const ended = (p: Platform, pid: string, cid: string) =>
  until(
    () => read(p, pid, cid),
    (c) => c.turns.length > 0 && c.turns.every((t: any) => t.outcome !== 'working') && !!c.review,
    'the turn ended with changes',
  );

beforeAll(async () => {
  aiPath = fakeAiEnv().env.PATH;
  for (const k of Object.keys(kinds) as Kind[]) made[k] = await kinds[k]();
}, 120_000);
afterEach(async () => {
  for (const p of up) await p.crash();
  up.clear();
});
afterAll(() => removeFolder(dir));

// each test starts several programs, slow on a busy computer
vi.setConfig({ testTimeout: 120_000 });

describe('changes waiting for review, after the platform died (D138)', () => {
  it.each([
    ['template', 'custom/hooks.ts'],
    ['git', 'core/x.ts'],
    ['plain', 'core/x.ts'],
  ] as [Kind, string][])('are kept and applied: a %s project', async (kind, file) => {
    const home = newHome();
    let p = await start(home);
    const pid = await add(p, kind);
    const cid = await conversation(p, pid);
    await send(p, pid, cid, 'add something');
    const before = await ended(p, pid, cid);
    expect(before.turns[0].outcome).toBe('pending');
    await p.crash();
    up.delete(p);

    p = await start(home);
    const after = await read(p, pid, cid);
    expect(after.turns[0].outcome).toBe('pending');
    expect(after.review.changes).toEqual(before.review.changes);
    const applied = await p.api(`/projects/${pid}/conversations/${cid}/apply`, { files: [file] });
    expect(applied.body.applied).toEqual([file]);
    const target = path.join(made[kind]!.body.path, file);
    expect(fs.existsSync(target)).toBe(true);
    // the copy goes with its record, and Undo still works
    expect(fs.readdirSync(path.join(home, 'worktrees'))).toEqual([]);
    expect(fs.readdirSync(path.join(home, 'runs'))).toEqual([]);
    expect((await p.api(`/projects/${pid}/conversations/${cid}/undo`, {})).body.restored).toEqual([file]);
  });

  it('are never taken for none when git cannot say (D202)', async () => {
    const home = newHome();
    let p = await start(home);
    const pid = await add(p, 'git');
    const cid = await conversation(p, pid);
    await send(p, pid, cid, 'add something');
    const { run } = (await ended(p, pid, cid)).review;
    const { copy } = JSON.parse(fs.readFileSync(path.join(home, 'runs', `${run}.json`), 'utf8'));
    await p.crash();
    up.delete(p);
    const own = execFileSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: copy, encoding: 'utf8' }).trim();
    // a git command the AI ran was killed: its lock stays, and git takes no new file in
    fs.writeFileSync(path.join(own, 'index.lock'), '');
    fs.writeFileSync(path.join(copy, 'late.txt'), 'written last\n');
    p = await start(home);
    const seen = (await read(p, pid, cid)).review.changes;
    expect(seen.map((x: any) => x.path)).toEqual(['core/x.ts', 'late.txt']);
    expect(seen[1]).toMatchObject({ kind: 'added', isNew: true, allowed: true });
    expect(seen[1].diff).toContain('+written last');
    await p.crash();
    up.delete(p);

    // git cannot read the copy at all, and the turn was cut: nothing is thrown away, and the page says so
    const head = fs.readFileSync(path.join(own, 'HEAD'));
    fs.writeFileSync(path.join(own, 'HEAD'), 'broken');
    const file = path.join(home, 'conversations', pid, `${cid}.json`);
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    c.turns[0].outcome = 'working';
    fs.writeFileSync(file, JSON.stringify(c));
    // and the power cut emptied the record of its run
    fs.writeFileSync(path.join(home, 'runs', `${run}.json`), '');
    p = await start(home);
    const cut = await until(
      () => read(p, pid, cid),
      (x) => x.turns[0].outcome !== 'working',
      'settled',
    );
    expect(cut).toMatchObject({ run, unread: true, review: null, turns: [{ outcome: 'stopped', kept: true }] });
    expect(fs.existsSync(path.join(copy, 'late.txt'))).toBe(true);
    fs.writeFileSync(path.join(own, 'HEAD'), head);
    const back = await read(p, pid, cid);
    expect(back.unread).toBeUndefined();
    expect(back.review.changes).toHaveLength(2);
  });

  it('lets a follow-up carry on the same copy', async () => {
    const home = newHome();
    let p = await start(home);
    const pid = await add(p, 'git');
    const cid = await conversation(p, pid);
    await send(p, pid, cid, 'write into first.txt');
    const run = (await ended(p, pid, cid)).review.run;
    await p.crash();
    up.delete(p);
    p = await start(home);
    await read(p, pid, cid);
    await send(p, pid, cid, 'write into second.txt');
    const c = await until(
      () => read(p, pid, cid),
      (x) => x.turns.length === 2 && x.turns[1].outcome === 'pending',
      'the follow-up ended',
    );
    expect(c.review.run).toBe(run);
    expect(c.review.changes.map((x: any) => x.path)).toEqual(['core/x.ts', 'first.txt', 'second.txt']);
  });
});

describe('a run at work when the platform died (D138)', () => {
  const working = async (home: string, kind: Kind, prompt: string, said: string) => {
    const p = await start(home);
    const pid = await add(p, kind);
    const cid = await conversation(p, pid);
    await send(p, pid, cid, prompt);
    const file = path.join(home, 'worktrees');
    await until(
      async () => {
        for (const d of fs.existsSync(file) ? fs.readdirSync(file) : []) {
          const f = path.join(file, d, 'custom', 'hooks.ts');
          if (fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes(said)) return true;
        }
        return !said;
      },
      (x) => x,
      `wrote ${said}`,
    );
    return { p, pid, cid };
  };

  it('comes back stopped, with what it did kept, and its CLI is not left running', async () => {
    const home = newHome();
    const { p: first, pid, cid } = await working(home, 'template', 'edit then wait', 'half-done');
    const record = path.join(home, 'runs', fs.readdirSync(path.join(home, 'runs'))[0]!);
    const saved = JSON.parse(fs.readFileSync(record, 'utf8'));
    expect(saved).toMatchObject({ working: true, pid: first.pid });
    await first.crash();
    up.delete(first);

    const p = await start(home);
    const c = await until(
      () => read(p, pid, cid),
      (x) => x.turns[0].outcome !== 'working',
      'settled',
    );
    expect(c.turns[0]).toMatchObject({ outcome: 'stopped', kept: true });
    expect(c.turns[0].files.map((f: any) => f.path)).toEqual(['custom/hooks.ts']);
    expect(c.review.changes[0].diff).toContain('half-done by the fake Claude Code');
    // the orphan and the configuration it was given (its secrets) are gone
    expect(() => process.kill(saved.child.pid, 0)).toThrow();
    for (const f of saved.temp) expect(fs.existsSync(f)).toBe(false);
    // and the conversation can go on
    expect((await send(p, pid, cid, 'carry on')).status).toBe(200);
    await until(
      () => read(p, pid, cid),
      (x) => x.turns[1]?.outcome === 'pending',
      'the next turn ended',
    );
  });

  it('goes on from where it was cut, when the person says so (D207)', async () => {
    const home = newHome();
    const { p: first, pid, cid } = await working(home, 'template', 'edit then wait', 'half-done');
    await first.crash();
    up.delete(first);
    const p = await start(home);
    const c = await until(
      () => read(p, pid, cid),
      (x) => x.turns[0].outcome !== 'working',
      'settled',
    );
    expect(c.turns[0].why).toEqual({ code: 'ai_cut' });
    expect(c.failed).toEqual({ turn: c.turns[0].id, cli: 'claude' });
    expect(c.asked).toBeUndefined();
    const [row] = (await p.api(`/projects/${pid}/conversations`)).body;
    expect(row.last.how).toBe('cut');
    // nothing started by itself
    expect(c.job).toBeUndefined();
    const { run } = c;
    expect((await p.api(`/projects/${pid}/conversations/${cid}/continue`, {})).status).toBe(200);
    const on = await until(
      () => read(p, pid, cid),
      (x) => x.turns.length === 2 && !!x.job,
      'it went on',
    );
    expect(on.turns[1].prompt).toBe('edit then wait');
    expect(on.run).toBe(run);
    await p.api(`/projects/${pid}/conversations/${cid}/stop`, {});
    const stopped = await until(
      () => read(p, pid, cid),
      (x) => !x.job,
      'stopped',
    );
    // stopped by the person: nothing to go on with
    expect([stopped.turns[1].why, stopped.failed]).toEqual([undefined, undefined]);
  });

  it('leaves nothing to review when it had changed nothing', async () => {
    const home = newHome();
    const { p: first, pid, cid } = await working(home, 'template', 'slow', '');
    // until its CLI has started: its record names it
    const runs = path.join(home, 'runs');
    await until(
      async () => {
        const f = fs.existsSync(runs) && fs.readdirSync(runs).find((n) => n.endsWith('.json'));
        // a request that failed says so here, not after a minute
        expect((await read(first, pid, cid)).turns[0]).toMatchObject({ outcome: 'working' });
        return !!f && !!JSON.parse(fs.readFileSync(path.join(runs, f), 'utf8')).child;
      },
      (x) => x,
      'the CLI started',
    );
    await first.crash();
    up.delete(first);
    const p = await start(home);
    const c = await until(
      () => read(p, pid, cid),
      (x) => x.turns[0].outcome !== 'working',
      'settled',
    );
    expect(c.turns[0]).toMatchObject({ outcome: 'stopped', files: [] });
    expect(c).toMatchObject({ run: null, review: null });
  });
});

describe('what is cleared at start (D138)', () => {
  it('is only what no conversation refers to', async () => {
    const home = newHome();
    let p = await start(home);
    const pid = await add(p, 'git');
    const [kept, gone] = [await conversation(p, pid), await conversation(p, pid)];
    for (const cid of [kept, gone]) {
      await send(p, pid, cid, 'add something');
      await ended(p, pid, cid);
    }
    await p.crash();
    up.delete(p);
    fs.rmSync(path.join(home, 'conversations', pid, `${gone}.json`));
    fs.mkdirSync(path.join(home, 'worktrees', 'leftover'));
    const folder = made.git!.body.path;
    const listed = () => execFileSync('git', ['worktree', 'list'], { cwd: folder, encoding: 'utf8' });

    // a conversation that cannot be read may refer to any of them: nothing is cleared
    const broken = path.join(home, 'conversations', pid, 'aaaaaaaaaaaa.json');
    fs.writeFileSync(broken, '{');
    p = await start(home);
    expect((await read(p, pid, kept)).review.changes).toHaveLength(1);
    expect(fs.readdirSync(path.join(home, 'runs')).filter((n) => n.endsWith('.json'))).toHaveLength(2);
    await p.crash();
    up.delete(p);
    fs.rmSync(broken);

    p = await start(home);
    expect((await read(p, pid, kept)).review.changes).toHaveLength(1);
    await until(
      async () => fs.readdirSync(path.join(home, 'worktrees')).filter((n) => !n.endsWith('.ignore')),
      (names) => names.length === 1 && names[0] === kept,
      'the others cleared',
    );
    expect(listed()).toContain(kept);
    expect(listed()).not.toContain(gone);
    await p.api(`/projects/${pid}/conversations/${kept}/discard`, {});
  });

  it('is never another platform’s: not one with its own home folder, nor one at work on the same', async () => {
    const [a, b] = [newHome(), newHome()];
    const one = await start(a);
    const pid = await add(one, 'plain');
    const done = await conversation(one, pid);
    await send(one, pid, done, 'add something');
    await ended(one, pid, done);
    // another platform on this computer, with the same project and its own home, starts and works
    const two = await start(b);
    const same = await add(two, 'plain');
    const other = await conversation(two, same);
    await send(two, same, other, 'add something');
    await ended(two, same, other);
    expect((await read(one, pid, done)).review.changes).toHaveLength(1);

    // the desktop app beside `npm run platform`: one home folder, and the first is at work in it
    const busy = await conversation(one, pid);
    await send(one, pid, busy, 'take 10 seconds');
    await until(
      () => read(one, pid, busy),
      (c) => !!c.run,
      'at work',
    );
    const third = await start(a);
    const seen = await read(third, pid, busy);
    expect(seen.turns[0].outcome).toBe('working');
    expect((await read(third, pid, done)).review.changes).toHaveLength(1);
    const after = await ended(one, pid, busy);
    expect(after.turns[0].outcome).toBe('pending');
    // once done, the other one can review it too
    expect((await read(third, pid, busy)).review.changes).toHaveLength(1);
  });
});

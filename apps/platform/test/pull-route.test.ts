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
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-pull-route-'));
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
vi.setConfig({ testTimeout: 300_000, hookTimeout: 60_000 });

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

it('names a deletion and leaves the file there, waiting or applied (D206)', async () => {
  const c = await p.conversation(pid);
  await c.ask('delete README.md then write into fresh.txt please');
  const files = ['README.md', 'fresh.txt'];
  const plan = async (body: object) => (await p.api(c.at('/pull/plan'), body)).body;
  const expected = {
    files: [{ path: 'fresh.txt', kind: 'added' }],
    left: [{ path: 'README.md', reason: 'deleted' }],
  };
  expect(await plan({ files })).toMatchObject(expected);
  expect((await plan({ files: ['README.md'] })).error).toBe('pr_nothing');
  expect((await p.api(c.at('/apply'), { files: ['fresh.txt'], deletions: ['README.md'] })).body.deleted).toEqual([
    'README.md',
  ]);
  expect(fs.existsSync(path.join(root, 'README.md'))).toBe(false);
  expect(await plan({})).toMatchObject(expected);
  // written again: one change, from what was there before
  await c.ask('write into README.md');
  expect((await plan({ files: ['README.md'] })).files).toEqual([
    { path: 'README.md', kind: 'changed' },
    { path: 'fresh.txt', kind: 'added' },
  ]);
  await p.api(c.at('/discard'), {});
  expect((await p.api(c.at('/undo'), {})).status).toBe(200);
  // what the conversation before applied, nothing of this one
  expect(git('status', '--porcelain')).toBe('?? notes.txt');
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

describe('following it (D183)', () => {
  const world = (change: object) =>
    fs.writeFileSync(state, JSON.stringify({ ...JSON.parse(fs.readFileSync(state, 'utf8')), ...change }));
  const hubGit = (...args: string[]) => at(hub, ...args);
  /** A conversation with a pull request that changes the shared file, and main changed since in the same place. */
  const clashing = async (names: string[]) => {
    const base = path.join(dir, `other-${names[0]}`);
    at(dir, 'clone', '-q', hub, base);
    const push = (line: string) => {
      for (const n of names) fs.writeFileSync(path.join(base, n), `top\n${line}\nend\n`);
      at(base, 'add', '-A');
      at(base, '-c', 'user.name=O', '-c', 'user.email=o@o.test', 'commit', '-qm', line);
      at(base, 'push', '-q', 'origin', 'HEAD:main');
    };
    push('line');
    git('fetch', '-q', hub, 'main');
    git('reset', '-q', '--hard', 'FETCH_HEAD');
    const c = await p.conversation(pid);
    await c.ask('write slowly'); // a copy to work in
    const copy = path.join(p.home.dir, 'worktrees', c.cid);
    for (const n of names) fs.writeFileSync(path.join(copy, n), 'top\nours\nend\n');
    await c.ask('show copy');
    const plan = (await p.api(c.at('/pull/plan'), { files: names })).body;
    const shown = { base: plan.base, print: plan.print };
    const sent = await p.api(c.at('/pull'), { title: 'T', body: '', files: names, shown });
    await p.app.jobs.wait(sent.body.job);
    push('theirs');
    return { c, pull: (await c.read()).pull, push };
  };

  it('hands the AI a clash, shows what it made of it, and sends that alone; the project stays as it was', async () => {
    const { c, pull } = await clashing(['shared.txt']);
    expect((await p.api(c.at('/pull/follow'))).body).toMatchObject({ merge: 'conflict', pull: { state: 'open' } });
    const before = [git('rev-parse', 'HEAD'), git('status', '--porcelain'), git('for-each-ref', 'refs/heads')];
    const tip = hubGit('rev-parse', pull.branch);
    expect((await p.api(c.at('/pull/merge'))).body.error).toBe('pr_merge_moved');
    await c.ask('solve it', { merge: true });
    const now = await c.read();
    expect(now.pull.solved).toEqual({ done: true, files: ['shared.txt'] });
    // no part of the changes to review
    expect(JSON.stringify(now.review)).not.toContain('.atelier');
    expect(JSON.stringify(now.review)).not.toContain('theirs');
    const plan = (await p.api(c.at('/pull/merge'))).body;
    expect(plan.files[0].diff).toContain('+theirs');
    expect(hubGit('rev-parse', pull.branch)).toBe(tip);
    const job = await p.api(c.at('/pull/merge'), { print: plan.print });
    await p.app.jobs.wait(job.body.job);
    expect(hubGit('show', `${pull.branch}:shared.txt`)).toBe('top\nours\ntheirs\nend');
    expect(hubGit('log', '-1', '--format=%P', pull.branch)).toBe(`${tip} ${hubGit('rev-parse', 'main')}`);
    expect([git('rev-parse', 'HEAD'), git('status', '--porcelain'), git('for-each-ref', 'refs/heads')]).toEqual(before);
    const end = await c.read();
    expect(end.pull.solved).toBeUndefined();
    expect((await p.api(c.at('/pull/follow'))).body.merge).toBe('clean');
    // and the conversation's next change still goes to it
    expect((await p.api(c.at('/pull/plan'), { files: ['shared.txt'] })).body).toMatchObject({
      update: { number: pull.number },
      files: [],
      left: [],
    });
  });

  it('does not send a clash half solved, nor one solved against what changed since', async () => {
    const { c, push } = await clashing(['one.txt', 'two.txt']);
    await c.ask('solve half of it', { merge: true });
    expect((await c.read()).pull.solved).toMatchObject({ done: false });
    expect((await p.api(c.at('/pull/merge'))).body.error).toBe('pr_merge_unsolved');
    await c.ask('solve it', { merge: true });
    const { print } = (await p.api(c.at('/pull/merge'))).body;
    expect(print).toMatch(/^[0-9a-f]{64}$/);
    push('theirs again');
    expect((await p.api(c.at('/pull/merge'))).body.error).toBe('pr_merge_moved');
    const { job } = (await p.api(c.at('/pull/merge'), { print })).body;
    expect(JSON.stringify(await p.app.jobs.wait(job).catch((e) => String(e?.message ?? e)))).toContain(
      'pr_merge_moved',
    );
  });

  it('keeps a clash’s answer through a stop, a limit and a later message, and drops it once settled elsewhere', async () => {
    const { c } = await clashing(['flow.txt']);
    const mine = path.join(p.home.dir, 'worktrees', c.cid, '.atelier', 'merge', 'flow.txt');
    // stopped while GitHub is read: nothing starts, and nothing else can meanwhile
    const turns = (await c.read()).turns.length;
    fs.writeFileSync(`${state}.hold`, '');
    const started = c.start('solve it', { merge: true });
    await vi.waitFor(() => expect(fs.existsSync(`${state}.asked`)).toBe(true), 30_000);
    expect((await c.start('something else')).body.error).toBe('ai_busy');
    await p.api(c.at('/stop'), {});
    fs.rmSync(`${state}.hold`);
    expect((await started).body.error).toBe('ai_stopped');
    expect((await c.read()).turns).toHaveLength(turns);
    // cut short by a limit, then ended by an ordinary message in the same copy
    expect(await c.ask('hit the limit for 1 second', { merge: true })).toMatchObject({ error: 'ai_limit' });
    expect((await c.read()).pull.solved).toEqual({ done: false, files: ['flow.txt'] });
    fs.writeFileSync(mine, 'top\nours and theirs\nend\n');
    await c.ask('go on');
    expect((await c.read()).pull.solved).toEqual({ done: true, files: ['flow.txt'] });
    // the other AI's step stops at its limit after this one solved it: going on does not start it over
    expect(await c.ask('solve it @Codex, codex is at its limit', { merge: true })).toMatchObject({ error: 'ai_limit' });
    const solved = fs.readFileSync(mine, 'utf8');
    expect(solved).toBe('top\nours\ntheirs\nend\n');
    const again = await p.api(c.at('/continue'), { cli: 'claude' });
    await p.app.jobs.wait(again.body.job);
    expect(fs.readFileSync(mine, 'utf8')).toBe(solved);
    expect((await c.read()).pull.solved.done).toBe(true);
    // settled by someone on GitHub
    const { branch } = (await c.read()).pull;
    const other = path.join(dir, 'other-flow.txt');
    at(other, 'fetch', '-q');
    at(other, 'checkout', '-q', branch);
    const who = ['-c', 'user.name=O', '-c', 'user.email=o@o.test'];
    at(other, ...who, 'merge', '-q', '-X', 'ours', 'origin/main');
    at(other, 'push', '-q', 'origin', 'HEAD');
    expect((await p.api(c.at('/pull/merge'))).body.error).toBe('pr_merge_none');
    expect((await c.read()).pull.solved).toBeUndefined();
  });

  it('asks the AI picked alone, whatever a branch or a check is called', async () => {
    const c = await p.conversation(pid);
    await c.ask('look at @codex review', { alone: true });
    expect((await c.read()).turns.map((t: any) => t.cli)).toEqual(['claude']);
  });

  it('hands over the failing checks chosen, with their logs, and the reviews chosen, remembered once given', async () => {
    const c = await p.conversation(pid);
    await c.ask('write into followed.txt please');
    const plan = (await p.api(c.at('/pull/plan'), { files: ['followed.txt'] })).body;
    const sent = await p.api(c.at('/pull'), {
      title: 'T',
      body: '',
      files: ['followed.txt'],
      shown: { base: plan.base, print: plan.print },
    });
    await p.app.jobs.wait(sent.body.job);
    const check = (databaseId: number, conclusion: string) => ({
      ...{ __typename: 'CheckRun', databaseId, name: `check ${databaseId}`, status: 'COMPLETED', conclusion },
      checkSuite: { app: { slug: 'github-actions' } },
    });
    const said = { totalCount: 1, nodes: [{ author: { login: 'ana' }, authorAssociation: 'OWNER', body: 'Shorter' }] };
    world({
      follow: {
        // the last one is on GitHub's second page
        checks: [
          ...[check(1, 'FAILURE'), check(2, 'SUCCESS'), check(3, 'FAILURE')],
          ...[...Array(110).keys()].map((n) => check(100 + n, n === 109 ? 'FAILURE' : 'SUCCESS')),
        ],
        threads: [{ id: 'T', path: 'a', line: 1, comments: said }],
      },
      logs: { 1: '\u001b[31mExpected 3, got 4\u001b[0m\n##[error]Process completed' },
    });
    const now = (await p.api(c.at('/pull/follow'))).body;
    expect(now.checks.filter((x: any) => x.state === 'failed').map((x: any) => x.id)).toEqual(['r1', 'r3', 'r209']);
    expect(now.partial).toBe(false);
    const hand = (await p.api(c.at('/pull/hand'), { what: 'checks', ids: ['r1', 'r2'] })).body;
    expect(hand.files).toHaveLength(1);
    expect(hand.files[0].text).toContain('Expected 3, got 4');
    expect((await p.api(c.at('/pull/hand'), { what: 'checks', ids: ['r2'] })).body.error).toBe('pr_hand_none');
    const ids = [now.remarks[0].key];
    expect((await p.api(c.at('/pull/hand'), { what: 'remarks', ids })).body.files[0].text).toContain('> Shorter');
    await p.api(c.at('/pull/given'), { ids });
    expect((await p.api(c.at('/pull/follow'))).body.remarks[0].given).toBe(true);
    // merged on GitHub: the conversation knows
    const w = JSON.parse(fs.readFileSync(state, 'utf8'));
    world({ pulls: w.pulls.map((x: any) => ({ ...x, state: 'closed', merged_at: 'x' })) });
    await p.api(c.at('/pull/follow'));
    expect((await c.read()).pull.state).toBe('merged');
  });
});

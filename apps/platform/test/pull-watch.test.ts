/*
 * A pull request watched for the person (D191), over the routes with the fake Claude Code and a pretend GitHub: what
 * fails is fixed and sent by itself, and it is merged when ready, only while all is as the person left it.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-watch-'));
const at = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const fake = fileURLToPath(new URL('./fake-cli/gh.mjs', import.meta.url));
vi.setConfig({ testTimeout: 300_000, hookTimeout: 60_000 });
type Served = Awaited<ReturnType<typeof serve>>;
let p: Served;
let [root, hub, other, state, pid, base] = ['', '', '', '', '', ''];
/** The pretend GitHub's side, changed whole: `gh` reads it at any moment. */
const world = (change?: object) => {
  for (let n = 0; ; n++)
    try {
      const now = JSON.parse(fs.readFileSync(state, 'utf8'));
      if (!change) return now;
      fs.writeFileSync(`${state}.test`, JSON.stringify({ ...now, ...change }));
      fs.renameSync(`${state}.test`, state);
      return now;
    } catch (e) {
      if (n > 50) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
};
const watchTimes = { soon: 300, later: 300, settle: 600 };
const start = (home?: string) =>
  serve(
    base,
    {},
    { ...(home ? { home } : {}), watchTimes, gh: { command: [process.execPath, fake, state], address: () => hub } },
  );
beforeEach(async () => {
  base = fs.mkdtempSync(path.join(dir, 'w-'));
  [root, hub, other, state] = ['app', 'hub/Acme/app.git', 'other', 'gh.json'].map((x) => path.join(base, x)) as any;
  fs.mkdirSync(root);
  fs.mkdirSync(hub, { recursive: true });
  at(hub, 'init', '--quiet', '--bare', '-b', 'main');
  fs.writeFileSync(path.join(root, 'notes.txt'), 'one\n');
  at(root, 'init', '--quiet', '-b', 'main');
  for (const [k, v] of Object.entries({ 'user.name': 'T', 'user.email': 't@t.test', 'core.autocrlf': 'false' }))
    at(root, 'config', k, v);
  at(root, 'add', '-A');
  at(root, 'commit', '-qm', 'start');
  at(root, 'remote', 'add', 'origin', 'https://github.com/Acme/app.git');
  at(root, 'push', '-q', hub, 'main');
  at(base, 'clone', '-q', hub, other);
  const accounts = { home: { active: true, sees: true, push: true } };
  fs.writeFileSync(state, JSON.stringify({ hub, repo: 'Acme/app', pulls: [], accounts }));
  p = await start();
  pid = await p.scratch(root);
});
afterEach(() => p.close());
afterAll(() => removeFolder(dir));

const check = (id: number, conclusion: string | null) => ({
  ...{ __typename: 'CheckRun', databaseId: id, name: `t${id}`, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS' },
  ...{ conclusion, checkSuite: { app: { slug: 'github-actions' } } },
});
const said = (id: string, authorAssociation: string) => ({
  ...{ id, author: { login: 'ada' }, authorAssociation, body: 'Say more', url: 'https://github.com/x' },
});
/** A conversation with its pull request open. */
const opened = async () => {
  const c = await p.conversation(pid);
  await c.ask('append two to notes.txt');
  const files = ['notes.txt', 'core/x.ts'];
  const plan = (await p.api(c.at('/pull/plan'), { files })).body;
  const shown = { base: plan.base, print: plan.print };
  const r = await p.api(c.at('/pull'), { title: 'More', body: '', files, shown });
  await p.app.jobs.wait(r.body.job);
  const { branch } = (await c.read()).pull;
  const tip = () => at(hub, 'rev-parse', branch);
  const text = (ref = branch) => at(hub, 'show', `${ref}:notes.txt`);
  const watch = async () => (await c.read()).pull.watch;
  const did = async () => (await watch()).log.map((x: any) => [x.did, x.why].filter(Boolean).join(' '));
  const turn = (body: object) => p.api(c.at('/pull/watch'), body, 'PUT');
  const words = (checks: string, remarks = 'append answer to notes.txt') => ({ fix: { checks, remarks } });
  const landing = async (more: object = {}) => {
    const { sha, base: to, repo, account } = (await p.api(c.at('/pull/land'))).body;
    return turn({ land: { way: 'squash', sha, base: to, repo, account, branch: true, project: true, ...more } });
  };
  return { ...c, branch, tip, text, watch, did, turn, words, landing };
};
// three rounds of the AI, each committed and sent, take about 90 s on a slow computer with nothing else to do
const until = (what: () => Promise<void>) => vi.waitFor(what, { timeout: 240_000, interval: 200 });

it('fixes a failing check, sends it, then merges once all passes, and cleans up', async () => {
  const c = await opened();
  const first = c.tip();
  world({
    follow: { of: { [first]: { checks: [check(1, 'FAILURE')] } }, checks: [check(2, null)] },
    logs: { 1: 'broken' },
  });
  expect((await c.landing()).status).toBe(200);
  expect((await c.turn(c.words('append fixed to notes.txt'))).body.pull.watch).toMatchObject({
    ...{ fix: true, land: { by: 'here', way: 'squash' } },
  });
  await until(async () => expect(await c.did()).toEqual(['checks', 'sent']));
  expect(c.text()).toBe('one\ntwo\nfixed');
  expect(c.tip()).not.toBe(first);
  // what it was told: the log, and that nobody is there
  const asked = JSON.parse(
    fs.readFileSync(path.join(p.bin, 'sessions', fs.readdirSync(path.join(p.bin, 'sessions'))[0]!), 'utf8'),
  ).messages.at(-1);
  expect(asked).toContain('Nobody is watching');
  expect(asked).not.toContain('the person sends');
  // its checks run: not yet
  expect(at(hub, 'log', '--format=%s', 'main')).toBe('start');
  world({ follow: { checks: [check(2, 'SUCCESS')] } });
  await until(async () => expect((await c.read()).pull.state).toBe('merged'));
  await until(async () => expect((await c.did()).at(-1)).toBe('merged'));
  expect(c.text('main')).toBe('one\ntwo\nfixed');
  expect(at(hub, 'branch', '--format=%(refname:short)')).toBe('main');
  await until(async () => expect(at(root, 'rev-parse', 'HEAD')).toBe(at(hub, 'rev-parse', 'main')));
  expect(await c.watch()).toMatchObject({ fix: false, land: null });
});

it('answers people of the repository only, and gives up after three tries', async () => {
  const c = await opened();
  const checks = [check(1, 'FAILURE')];
  world({ follow: { checks, comments: [said('c1', 'OWNER'), said('c2', 'NONE')] } });
  await c.turn(c.words('append again to notes.txt'));
  await until(async () => expect((await c.did()).at(-1)).toBe('off tries'));
  // one for the comment or a check each, never more than three
  expect((await c.did()).filter((x: string) => x === 'sent')).toHaveLength(3);
  expect(JSON.stringify(world().calls)).not.toContain('merge_method');
  const { turns } = await c.read();
  expect(turns).toHaveLength(4);
});

it('fixes on though a file could not go before, as long as the AI leaves that one alone', async () => {
  const c = await opened();
  // main has another later.txt: the conversation's cannot be put over it
  await c.ask('write into later.txt please');
  at(other, 'fetch', '-q');
  at(other, 'checkout', '-qB', c.branch, `origin/${c.branch}`);
  fs.writeFileSync(path.join(other, 'later.txt'), 'theirs\n');
  at(other, 'add', '-A');
  at(other, '-c', 'user.name=O', '-c', 'user.email=o@o.test', 'commit', '-qm', 'theirs');
  at(other, 'push', '-q', 'origin', `HEAD:${c.branch}`);
  const tip = c.tip();
  world({ follow: { of: { [tip]: { checks: [check(1, 'FAILURE')] } }, checks: [check(2, null)] } });
  expect((await c.turn(c.words('append fixed to notes.txt'))).status).toBe(200);
  await until(async () => expect(await c.did()).toEqual(['checks', 'sent']));
  expect(c.text()).toBe('one\ntwo\nfixed');
  expect(at(hub, 'show', `${c.branch}:later.txt`)).toBe('theirs');
});

it('stops when the person writes, when their changes wait, and at a usage limit', async () => {
  const c = await opened();
  world({ follow: { checks: [check(1, null)] } });
  await c.turn(c.words('append fixed to notes.txt'));
  await c.ask('append mine to notes.txt');
  expect(await c.did()).toEqual(['off wrote']);
  // what waits is theirs: it is not sent with a fix
  expect((await c.turn(c.words('append fixed to notes.txt'))).body.error).toBe('watch_waiting');
  expect(c.text()).toBe('one\ntwo');

  const d = await opened();
  world({ follow: { checks: [check(1, 'FAILURE')] } });
  await d.turn(d.words('hit the limit for 60 seconds'));
  await until(async () => expect((await d.did()).at(-1)).toBe('off limit'));
  expect(d.text()).toBe('one\ntwo');
});

it('merges nothing the person did not see', async () => {
  const c = await opened();
  world({ follow: { checks: [check(1, null)] } });
  expect((await c.landing({ sha: 'f'.repeat(40) })).body.error).toBe('land_moved');
  await c.landing();
  at(other, 'fetch', '-q');
  at(other, 'checkout', '-qB', c.branch, `origin/${c.branch}`);
  fs.writeFileSync(path.join(other, 'theirs.txt'), 'x\n');
  at(other, 'add', '-A');
  at(other, '-c', 'user.name=O', '-c', 'user.email=o@o.test', 'commit', '-qm', 'meanwhile');
  at(other, 'push', '-q', 'origin', `HEAD:${c.branch}`);
  world({ follow: { checks: [check(1, 'SUCCESS')] } });
  await until(async () => expect(await c.did()).toEqual(['off moved']));
  expect(at(hub, 'log', '--format=%s', 'main')).toBe('start');
});

it('leaves it to GitHub where it can, and calls it off there too', async () => {
  const c = await opened();
  const auto = () => world().pulls[0].auto_merge;
  world({ settings: { allow_auto_merge: true }, follow: { status: 'BLOCKED', checks: [check(1, null)] } });
  expect((await c.landing()).body.pull.watch.land).toEqual({ by: 'github', way: 'squash' });
  expect(auto()).toEqual({ merge_method: 'SQUASH' });
  await c.turn({ land: false });
  expect(auto()).toBeNull();
  await c.landing();
  expect(auto()).toBeTruthy();
  // the conversation goes: nothing is merged behind the person's back
  await p.api(c.at(), undefined, 'DELETE');
  expect(auto()).toBeNull();
});

it('goes on after a restart, without a page open', async () => {
  const c = await opened();
  world({ follow: { checks: [check(1, null)] } });
  await c.landing();
  const { home } = p;
  await p.close();
  p = await start(home.dir);
  world({ follow: { checks: [check(1, 'SUCCESS')] } });
  await until(async () => expect(at(hub, 'log', '--format=%s', 'main').split('\n')).toHaveLength(2));
});

/*
 * Bringing a base branch into a pull request (DECISIONS.md D183), against a pretend GitHub: what clashes, what is
 * sent, and what the conversation's side is from then on.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGithub } from './github.js';
import { clashesOf, mergePlan, sendMerge, unsolved, type Answer } from './pull-merge.js';
import { pullPlan, pullRequest, type PrRequest, type SavedPull, type Step } from './pull-request.js';

vi.setConfig({ testTimeout: 300_000 });
const FAKE = fileURLToPath(new URL('../test/fake-cli/gh.mjs', import.meta.url));
let dir: string;
let root: string;
let hub: string;
let other: string;
let state: string;
const at = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=T', '-c', 'user.email=t@t.test', ...args], {
    ...{ cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  }).replace(/\n$/, '');
const onHub = (...args: string[]) => at(hub, ...args);
const gh = () => createGithub({ command: [process.execPath, FAKE, state], address: () => hub });
const lines = (over: Record<number, string> = {}, end = '\n') =>
  ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
    .map((l, i) => (over[i + 1] ?? l) + end)
    .join('');
const put = (cwd: string, files: Record<string, string>) => {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true });
    fs.writeFileSync(path.join(cwd, f), text);
  }
};
/** What others push to main. */
const push = (files: Record<string, string>, before = () => {}) => {
  at(other, 'fetch', '-q');
  at(other, 'reset', '-q', '--hard', 'origin/main');
  before();
  put(other, files);
  at(other, 'add', '-A');
  at(other, 'commit', '-qm', 'theirs');
  at(other, 'push', '-q', 'origin', 'HEAD:main');
};
type Change = [path: string, ...steps: [string | null, string][]];
const request = (saved: SavedPull | null, ...files: Change[]): PrRequest => ({
  ...{ cid: 'c00000000001', title: 'Work', saved },
  work: {
    ...{ skipped: [], held: [], commits: [] },
    files: files.map(([p, ...steps]) => ({
      path: p,
      steps: steps.map(([b, a]): Step => ({ before: b === null ? null : Buffer.from(b), after: Buffer.from(a) })),
    })),
  },
});
const send = async (saved: SavedPull | null, ...files: Change[]) => {
  const req = request(saved, ...files);
  const { base, print } = await pullPlan(gh(), root, req);
  return pullRequest(gh(), root, req, { title: 'T', body: '', draft: false, base, print }, () => {});
};
const answers = async (saved: SavedPull, solve: (text: string, path: string) => string): Promise<Answer[]> =>
  (await clashesOf(gh(), root, saved)).map((c) => ({
    ...{ path: c.path, of: c.of },
    text: Buffer.from(solve(c.text.toString(), c.path)),
  }));
const settle = async (saved: SavedPull, list: Answer[]) =>
  sendMerge(gh(), root, saved, list, (await mergePlan(gh(), root, saved, list)).print, () => {});
/** Keeps the pull request's side. */
const ours = (t: string) => t.replace(/^<+ .*\r?\n([\s\S]*?)^=+\r?\n[\s\S]*?^>+ .*\r?\n/gm, '$1');
const both = (t: string) => t.replace(/^(<+ .*|=+|>+ .*)\r?\n/gm, '');
const code = (p: Promise<unknown>) =>
  p.then(
    () => 'done',
    (e) => e.code as string,
  );
const start = (files: Record<string, string>) => {
  put(root, files);
  at(root, 'add', '-A');
  at(root, 'commit', '-qm', 'start');
  at(root, 'push', '-q', hub, 'main');
  at(dir, 'clone', '-q', hub, other);
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-merge-test-'));
  [root, other] = [path.join(dir, 'site'), path.join(dir, 'other')];
  hub = path.join(dir, 'hub', 'Acme', 'site.git');
  state = path.join(dir, 'gh.json');
  fs.mkdirSync(root);
  fs.mkdirSync(hub, { recursive: true });
  onHub('init', '--quiet', '--bare', '-b', 'main');
  at(root, 'init', '--quiet', '-b', 'main');
  for (const [k, v] of [
    ['user.name', 'Test'],
    ['user.email', 'test@example.test'],
    ['core.autocrlf', 'false'],
  ])
    at(root, 'config', k!, v!);
  at(root, 'remote', 'add', 'origin', 'https://github.com/Acme/site.git');
  const accounts = { home: { active: true, sees: true, push: true } };
  fs.writeFileSync(state, JSON.stringify({ hub, repo: 'Acme/site', pulls: [], accounts }));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

describe('after the base was brought in, what the AI takes back', () => {
  const show = (pull: SavedPull, f = 'a.txt') => onHub('show', `${pull.branch}:${f}`) + '\n';

  it('goes back to what the base has now, in the same lines and in a file both added', async () => {
    start({ 'a.txt': lines() });
    const first = await send(null, ['a.txt', [lines(), lines({ 5: 'AI' })]], ['n.txt', [null, 'ai\n']]);
    push({ 'a.txt': lines({ 5: 'BASE', 9: 'BASE' }), 'n.txt': 'theirs\n' });
    const merged = await settle(first, await answers(first, ours));
    expect(show(merged)).toBe(lines({ 5: 'AI', 9: 'BASE' }));
    const after = await send(merged);
    expect(show(after)).toBe(lines({ 5: 'BASE', 9: 'BASE' }));
    expect(show(after, 'n.txt')).toBe('theirs\n');
    // nothing of the conversation is left in it
    expect(onHub('diff', 'main', after.branch)).toBe('');
  });

  it('does so for one of two lines, keeps the other, and takes a later change', async () => {
    start({ 'a.txt': lines() });
    const both5and9 = lines({ 5: 'AI', 9: 'AI' });
    const first = await send(null, ['a.txt', [lines(), both5and9]]);
    push({ 'a.txt': lines({ 5: 'BASE', 9: 'BASE' }) });
    const merged = await settle(first, await answers(first, ours));
    const less = await send(merged, ['a.txt', [lines(), lines({ 9: 'AI' })]]);
    expect(show(less)).toBe(lines({ 5: 'BASE', 9: 'AI' }));
    const more = await send(less, ['a.txt', [lines(), lines({ 2: 'AI', 9: 'AI again' })]]);
    expect(show(more)).toBe(lines({ 2: 'AI', 5: 'BASE', 9: 'AI again' }));
    // and once more, over a second merge
    push({ 'a.txt': lines({ 5: 'BASE', 9: 'BASE 2' }) });
    const twice = await settle(more, await answers(more, ours));
    expect(show(await send(twice))).toBe(lines({ 5: 'BASE', 9: 'BASE 2' }));
  });

  it('whoever brought it in, and leaves out what it cannot tell apart', async () => {
    start({ 'a.txt': lines() });
    const first = await send(null, ['a.txt', [lines(), lines({ 5: 'AI' })]]);
    push({ 'a.txt': lines({ 5: 'BASE' }) });
    // settled by hand on GitHub, keeping both
    at(other, 'fetch', '-q');
    at(other, 'checkout', '-q', first.branch);
    expect(() => at(other, 'merge', 'origin/main')).toThrow();
    put(other, { 'a.txt': lines({ 5: 'AI and BASE' }) });
    at(other, 'commit', '-qam', 'merge');
    at(other, 'push', '-q', 'origin', 'HEAD');
    const undo = await pullPlan(gh(), root, request(first));
    expect([undo.files, undo.left]).toEqual([[], [{ path: 'a.txt', reason: 'mixed' }]]);
    const more = await send(first, ['a.txt', [lines(), lines({ 5: 'AI', 1: 'NEW' })]]);
    expect(show(more)).toBe(lines({ 1: 'NEW', 5: 'AI and BASE' }));
  });
});

describe('over a base that was brought in', () => {
  const merge = async (pull: SavedPull) => settle(pull, []);
  const land = (pull: SavedPull, how: 'squash' | 'merge' | 'rebase') => {
    at(other, 'fetch', '-q');
    at(other, 'checkout', '-qf', '-B', 'main', 'origin/main');
    const branch = `origin/${pull.branch}`;
    if (how === 'rebase') {
      const list = at(other, 'rev-list', '--reverse', '--no-merges', branch, '^main').split('\n');
      at(other, 'cherry-pick', '-Xtheirs', ...list);
    } else at(other, 'merge', '-q', ...(how === 'squash' ? ['--squash'] : ['--no-ff', '-m', 'land']), branch);
    if (how === 'squash') at(other, 'commit', '-qm', 'land');
    at(other, 'push', '-q', 'origin', 'HEAD:main');
    const world = JSON.parse(fs.readFileSync(state, 'utf8'));
    world.pulls.at(-1).merged_at = 'x';
    world.pulls.at(-1).merge_commit_sha = at(other, 'rev-parse', 'HEAD');
    world.pulls.at(-1).state = 'closed';
    fs.writeFileSync(state, JSON.stringify(world));
  };

  it('leaves out a new change on or beside a line others changed there', async () => {
    start({ 'a.txt': lines() });
    const first = await send(null, ['a.txt', [lines(), lines({ 2: 'AI' })]]);
    push({ 'a.txt': lines({ 9: 'X' }) });
    const pull = await merge(first);
    for (const over of [{ 8: 'AI8' }, { 9: 'AI9' }] as Record<number, string>[]) {
      const plan = await pullPlan(gh(), root, request(pull, ['a.txt', [lines(), lines({ 2: 'AI', ...over })]]));
      expect([plan.files, plan.left]).toEqual([[], [{ path: 'a.txt', reason: 'mixed' }]]);
    }
    const more = await send(pull, ['a.txt', [lines(), lines({ 2: 'AI', 5: 'AI5' })]]);
    expect(onHub('show', `${more.branch}:a.txt`) + '\n').toBe(lines({ 2: 'AI', 5: 'AI5', 9: 'X' }));
  });

  it.each(['squash', 'merge', 'rebase'] as const)(
    'goes on after it landed by %s: others’ line comes back, not the old one',
    async (how) => {
      start({ 'a.txt': lines() });
      const first = await send(null, ['z.txt', [null, 'z\n']]);
      // first sent by an update
      const second = await send(first, ['z.txt', [null, 'z\n']], ['a.txt', [lines(), lines({ 5: 'AI' })]]);
      push({ 'a.txt': lines({ 5: 'X' }) });
      const pull = await settle(second, await answers(second, ours));
      land(pull, how);
      // and others go on, on the line they had changed before and on another
      push({ 'a.txt': lines({ 5: 'AI', 8: 'Y' }) });
      push({ 'a.txt': lines({ 5: 'AI', 8: 'Y2' }) });
      const z: Change = ['z.txt', [null, 'z\n']];
      expect((await pullPlan(gh(), root, request(pull, z, ['a.txt', [lines(), lines({ 5: 'AI' })]]))).files).toEqual(
        [],
      );
      const next = await send(pull, z, ['a.txt', [lines(), lines({ 5: 'AI', 1: 'AI1' })]]);
      expect(onHub('show', `${next.branch}:a.txt`) + '\n').toBe(lines({ 1: 'AI1', 5: 'AI', 8: 'Y2' }));
      const undone = await send(next, z, ['a.txt', [lines(), lines({ 1: 'AI1' })]]);
      expect(onHub('show', `${undone.branch}:a.txt`) + '\n').toBe(lines({ 1: 'AI1', 5: 'X', 8: 'Y2' }));
    },
  );

  it('says that a change taken back is still in a file the base renamed', async () => {
    start({ 'a.txt': lines() });
    const first = await send(null, ['a.txt', [lines(), lines({ 5: 'AI' })]]);
    push({}, () => at(other, 'mv', 'a.txt', 'b.txt'));
    const plan = await pullPlan(gh(), root, request(await merge(first)));
    expect(plan.left).toEqual([{ path: 'a.txt', reason: 'missing' }]);
  });
});

describe('what is shown and sent', () => {
  it('shows a file the base renamed, and one whose changes git is told not to show', async () => {
    start({ 'a.txt': lines(), 'lock.json': lines(), '.gitattributes': 'lock.json -diff\n' });
    const pull = await send(
      ...([null, ['a.txt', [lines(), lines({ 5: 'AI' })]], ['lock.json', [lines(), lines({ 5: 'AI' })]]] as const),
    );
    push({ 'b.txt': lines({ 5: 'BASE' }), 'lock.json': lines({ 5: 'BASE' }) }, () => at(other, 'mv', 'a.txt', 'b.txt'));
    const plan = await mergePlan(gh(), root, pull, await answers(pull, both));
    expect(plan.files.map((f) => f.path)).toEqual(['b.txt', 'lock.json']);
    for (const f of plan.files) expect(f.diff).toContain('+BASE');
  });

  it('takes a file with marks of its own, or marks of another length, and no answer that still has some', async () => {
    const guide = `<<<<<<< example\n${lines()}`;
    start({ 'guide.md': guide, 'long.txt': lines(), '.gitattributes': 'long.txt conflict-marker-size=12\n' });
    const ai = guide.replace('five', 'AI');
    const pull = await send(null, ['guide.md', [guide, ai]], ['long.txt', [lines(), lines({ 5: 'AI' })]]);
    push({ 'guide.md': guide.replace('five', 'BASE'), 'long.txt': lines({ 5: 'BASE' }) });
    const clashes = await clashesOf(gh(), root, pull);
    expect(clashes.map((c) => unsolved(c.text, c.marks))).toEqual([true, true]);
    const plan = async (f: (t: string) => string) => mergePlan(gh(), root, pull, await answers(pull, f));
    expect(await code(plan((t) => t))).toBe('pr_merge_unsolved');
    expect(await code(plan((t) => t.replace(/ this pull request| main/g, '')))).toBe('pr_merge_unsolved');
    // the middle one alone is left
    expect(await code(plan((t) => t.replace(/^(<+ this|>+ main).*\n/gm, '')))).toBe('pr_merge_unsolved');
    const done = await settle(pull, await answers(pull, (t, p) => (p === 'guide.md' ? ai : ours(t))));
    expect(onHub('show', `${done.branch}:guide.md`)).toBe(ai.trimEnd());
  });

  it('keeps Windows line endings when the AI wrote others', async () => {
    start({ 'a.txt': lines({}, '\r\n') });
    const pull = await send(null, ['a.txt', [lines({}, '\r\n'), lines({ 5: 'AI' }, '\r\n')]]);
    push({ 'a.txt': lines({ 5: 'BASE' }, '\r\n') });
    const done = await settle(pull, await answers(pull, (t) => ours(t).replace(/\r\n/g, '\n')));
    expect(onHub('diff', '--stat', pull.sha, done.sha)).toBe('');
  });

  it('refuses by name what cannot be settled in files', async () => {
    const many = Object.fromEntries(['1', '2', '3', '4'].map((n) => [`d/f${n}.txt`, `${n}\n${lines()}`]));
    start({ ...many, 'gone.txt': lines() });
    // the pull request moves a folder to two places, others put a file in it
    const first = await send(null, ['z.txt', [null, 'z\n']]);
    at(other, 'fetch', '-q');
    at(other, 'checkout', '-q', first.branch);
    fs.mkdirSync(path.join(other, 'x'));
    fs.mkdirSync(path.join(other, 'y'));
    for (const [a, b] of ['1x', '2x', '3y', '4y']) at(other, 'mv', `d/f${a}.txt`, `${b}/f${a}.txt`);
    at(other, 'commit', '-qam', 'move');
    at(other, 'push', '-q', 'origin', 'HEAD');
    push({ 'd/new.txt': 'new\n' });
    expect(await code(mergePlan(gh(), root, first, []))).toBe('pr_merge_hard');
  });

  it('refuses two files whose names differ by their case alone, which one folder cannot hold', async () => {
    start({ 'a.txt': lines() });
    const add = (into: string, over: Record<number, string>) => {
      put(other, { x: lines(over) });
      const id = at(other, 'hash-object', '-w', 'x');
      for (const n of ['Read.md', 'read.md']) at(other, 'update-index', '--add', '--cacheinfo', `100644,${id},${n}`);
      at(other, 'commit', '-qm', 'two');
      at(other, 'push', '-q', 'origin', `HEAD:${into}`);
    };
    const pull = await send(null, ['z.txt', [null, 'z\n']]);
    at(other, 'fetch', '-q');
    at(other, 'checkout', '-q', pull.branch);
    add(pull.branch, { 5: 'AI' });
    at(other, 'checkout', '-qf', '-B', 'main', 'origin/main');
    add('main', { 5: 'BASE' });
    const said = await clashesOf(gh(), root, pull).catch((e) => e);
    expect([said.code, said.details.files]).toEqual(['pr_merge_hard', ['Read.md', 'read.md']]);
  });

  it('takes more files than one command can name', async () => {
    const all = (word: string) =>
      Object.fromEntries([...Array(450).keys()].map((n) => [`${'long-folder-name/'.repeat(4)}${n}.txt`, `${word}\n`]));
    start(all('one'));
    const files = Object.keys(all('')).map((p): Change => [p, ['one\n', 'AI\n']]);
    const pull = await send(null, ...files);
    push(all('BASE'));
    expect(await clashesOf(gh(), root, pull)).toHaveLength(450);
  });
});

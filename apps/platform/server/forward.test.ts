/* Bringing the person's project up to date (D185): what came back through a pull request is not in the way, the rest is. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { forward } from './project-tools.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-forward-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
vi.setConfig({ testTimeout: 60_000 });
let root: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const put = (f: string, text: string | null) => {
  const at = path.join(root, f);
  if (text === null) return fs.rmSync(at);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, text);
};
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r/g, '');
const status = () => git('status', '--porcelain');
/** main as it is, and `up`: main with these changes, as GitHub has it. */
const world = (files: Record<string, string>, change: Record<string, string | null>) => {
  const commit = (list: Record<string, string | null>, message: string) => {
    for (const [f, text] of Object.entries(list)) put(f, text);
    git('add', '-A');
    git('commit', '-qm', message);
  };
  commit(files, 'first');
  git('checkout', '-qb', 'up');
  commit(change, 'from GitHub');
  git('checkout', '-q', 'main');
};
beforeEach(() => {
  root = fs.mkdtempSync(path.join(dir, 'r-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.test');
  git('config', 'core.autocrlf', 'true');
});
const START = { 'a.txt': 'a\n', 'b.txt': 'b\n', 'é ü.txt': 'e\n', 'keep.txt': 'k\n' };
const CHANGE = { 'a.txt': 'a2\n', 'b.txt': null, 'é ü.txt': 'e2\n', 'dir/new.txt': 'new\n' };

it('moves over what the project already holds, not committed, whatever its line endings, and keeps the rest', async () => {
  world(START, CHANGE);
  // applied from the AI: the same changes, on disk only
  put('a.txt', 'a2\r\n');
  put('b.txt', null);
  put('é ü.txt', 'e2\n');
  put('dir/new.txt', 'new\r\n');
  put('keep.txt', 'mine\n');
  put('other.txt', 'mine too\n');
  expect(await forward(root, 'up', true)).toMatchObject({ state: 'moved', behind: 1 });
  expect(git('log', '-1', '--format=%s')).toBe('first');
  expect(await forward(root, 'up')).toMatchObject({ state: 'moved' });
  expect(git('log', '-1', '--format=%s')).toBe('from GitHub');
  expect(status()).toBe('M keep.txt\n?? other.txt');
  expect(read('keep.txt')).toBe('mine\n');
  expect(await forward(root, 'up')).toMatchObject({ state: 'current' });
});

it('lets go of commits that say nothing GitHub does not have, and of no other', async () => {
  world(START, { ...CHANGE, 'keep.txt': 'k\n' });
  for (const [f, text] of Object.entries(CHANGE)) put(f, text);
  git('add', '-A');
  git('commit', '-qm', 'the same, committed here');
  put('keep.txt', 'mine\n');
  expect(await forward(root, 'up')).toMatchObject({ state: 'moved', ahead: 1 });
  expect(git('rev-parse', 'HEAD')).toBe(git('rev-parse', 'up'));
  expect(read('keep.txt')).toBe('mine\n');
  // one more line of their own
  git('checkout', '-qf', '-B', 'main', 'up~1');
  put('a.txt', 'a3\n');
  git('commit', '-qam', 'mine');
  const head = git('rev-parse', 'HEAD');
  expect(await forward(root, 'up')).toMatchObject({ state: 'apart', files: ['a.txt'] });
  expect(git('rev-parse', 'HEAD')).toBe(head);
});

it('touches nothing when a change of theirs is in the way: edited, staged, new, ignored, deleted', async () => {
  const cases: [string, () => void][] = [
    ['a.txt', () => put('a.txt', 'mine\n')],
    ['a.txt', () => (put('a.txt', 'mine\n'), git('add', 'a.txt'), put('a.txt', 'a2\n'))],
    ['dir/new.txt', () => put('dir/new.txt', 'mine\n')],
    ['dir/new.txt', () => (put('dir/new.txt', 'mine\n'), put('.git/info/exclude', 'dir/\n'))],
    ['a.txt', () => put('a.txt', null)],
  ];
  world(START, CHANGE);
  for (const [f, change] of cases) {
    change();
    const before = [status(), git('ls-files', '-s'), git('rev-parse', 'HEAD')];
    expect(await forward(root, 'up')).toMatchObject({ state: 'changed', files: [f] });
    expect([status(), git('ls-files', '-s'), git('rev-parse', 'HEAD')]).toEqual(before);
    git('reset', '-q', '--hard');
    fs.rmSync(path.join(root, 'dir'), { recursive: true, force: true });
    fs.rmSync(path.join(root, '.git/info/exclude'), { force: true });
  }
  fs.writeFileSync(path.join(root, '.git', 'MERGE_HEAD'), git('rev-parse', 'up'));
  expect(await forward(root, 'up')).toMatchObject({ state: 'busy' });
});

it('keeps work that is only in their commits: other histories, and what they took back for later', async () => {
  world(START, CHANGE);
  put('feature.js', 'x\n');
  git('add', '-A');
  git('commit', '-qm', 'my feature');
  git('revert', '--no-edit', 'HEAD');
  expect(await forward(root, 'up')).toMatchObject({ state: 'apart', files: ['feature.js'] });
  git('checkout', '-q', '--orphan', 'alone');
  git('commit', '-qm', 'another start');
  git('checkout', '-q', 'main');
  const head = git('rev-parse', 'HEAD');
  expect(await forward(root, 'alone')).toMatchObject({ state: 'apart' });
  expect(git('rev-parse', 'HEAD')).toBe(head);
  expect(read('a.txt')).toBe('a\n');
});

it('keeps what is staged, and never writes over an ignored file', async () => {
  world({ ...START, 'gone.txt': 'g\n', '.gitignore': 'data\n' }, CHANGE);
  for (const [f, text] of Object.entries(CHANGE)) put(f, text);
  git('add', '-A');
  git('commit', '-qm', 'the same');
  put('keep.txt', 'staged\n');
  git('add', 'keep.txt');
  put('keep.txt', 'on disk\n');
  git('rm', '-q', '--cached', 'gone.txt');
  const before = status();
  expect(await forward(root, 'up')).toMatchObject({ state: 'moved', ahead: 1 });
  expect(status()).toBe(before);
  expect(git('show', ':keep.txt')).toBe('staged');
  // a folder of theirs, ignored, where a file comes
  git('checkout', '-qf', 'up');
  put('data', 'from GitHub\n');
  git('add', '-f', 'data');
  git('commit', '-qm', 'data');
  git('checkout', '-qf', 'main');
  put('data/notes.txt', 'never in git\n');
  expect((await forward(root, 'up')).state).not.toBe('moved');
  expect(read('data/notes.txt')).toBe('never in git\n');
});

it('takes no file for changed that git does not: Windows line endings in the repository, files left out', async () => {
  git('config', 'core.autocrlf', 'false');
  world(
    { 'crlf.txt': 'a\r\nb\r\n', 'out/b.txt': 'b\n', 'in/a.txt': 'a\n' },
    { 'crlf.txt': 'a\r\nc\r\n', 'out/b.txt': 'b2\n' },
  );
  git('config', 'core.autocrlf', 'true');
  git('sparse-checkout', 'set', 'in');
  expect(status()).toBe('');
  expect(await forward(root, 'up')).toMatchObject({ state: 'moved' });
  expect(status()).toBe('');
});

it.runIf(process.platform === 'win32')(
  'keeps a file of theirs that differs from a new one by its capitals',
  async () => {
    world(START, { 'Notes.txt': 'from GitHub\n' });
    put('notes.txt', 'mine\n');
    git('add', 'notes.txt');
    expect(await forward(root, 'up')).toMatchObject({ state: 'changed' });
    expect(read('notes.txt')).toBe('mine\n');
  },
);

it('follows a file whose name only changed its capitals', async () => {
  world({ 'Readme.md': 'hello\n' }, { 'x.txt': 'x\n' });
  git('checkout', '-q', 'up');
  git('mv', 'Readme.md', 'README.md');
  git('commit', '-qm', 'renamed');
  git('checkout', '-q', 'main');
  expect(await forward(root, 'up')).toMatchObject({ state: 'moved' });
  expect(read('README.md')).toBe('hello\n');
  expect(status()).toBe('');
});

/*
 * The Commit button after Apply (DECISIONS.md D148), with real git repositories in a temporary folder: only
 * what the Apply wrote is committed, and what the person changed or staged stays exactly as it was.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AppliedFile, commitApplied, commitMessage, commitPlan } from './commit.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-commit-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

let root = '';
let n = 0;
// each test starts dozens of git processes, slow to start on a busy Windows computer
vi.setConfig({ testTimeout: 120_000 });

const git = (...args: string[]) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const LINES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const text = (change: Record<number, string> = {}) => LINES.map((l, i) => change[i] ?? l).join('\n') + '\n';
/** What an Apply does: the file as it was, then written. */
const applied = (file: string, after: string): AppliedFile => {
  const full = path.join(root, file);
  const before = fs.existsSync(full) ? fs.readFileSync(full) : null;
  write(file, after);
  return { path: file, before, after: Buffer.from(after) };
};
/** What an Apply does with a file the AI deleted (D206). */
const removed = (file: string): AppliedFile => {
  const before = fs.readFileSync(path.join(root, file));
  fs.rmSync(path.join(root, file));
  return { path: file, before, after: null, removed: true };
};
const inHead = (file: string) => git('show', `HEAD:${file}`);
const committed = () => git('show', '--name-status', '--format=', 'HEAD').trim().split(/\r?\n/).sort();

beforeEach(() => {
  root = path.join(dir, `repo-${++n}`);
  fs.mkdirSync(root);
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.test');
  git('config', 'core.autocrlf', 'false');
  write('a.txt', text());
  write('b.txt', text());
  git('add', '-A');
  git('commit', '-qm', 'start');
});

describe('what a commit after Apply holds', () => {
  it('is the applied files only: changed and new, never the person’s other work', async () => {
    write('b.txt', 'mine, not staged\n');
    write('mine.txt', 'untracked\n');
    const files = [applied('a.txt', text({ 1: 'TWO' })), applied('src/new file é.txt', 'new\n')];
    const plan = await commitPlan(root, files);
    expect(plan).toMatchObject({ problem: null, branch: 'main', left: [] });
    expect(plan.files).toEqual([
      { path: 'a.txt', kind: 'changed', edited: false },
      { path: 'src/new file é.txt', kind: 'added', edited: false },
    ]);
    const r = await commitApplied(root, files, 'Change two\n\n# not a comment');
    expect(git('rev-parse', 'HEAD').trim()).toBe(r.hash);
    expect(git('log', '-1', '--format=%B').trim()).toBe('Change two\n\n# not a comment');
    expect(git('-c', 'core.quotePath=false', 'show', '--name-only', '--format=', 'HEAD').trim().split('\n')).toEqual([
      'a.txt',
      'src/new file é.txt',
    ]);
    expect(git('status', '--porcelain').trim().split('\n')).toEqual(['M b.txt', '?? mine.txt']);
  });

  it('leaves what the person staged staged, in another file and in the same one', async () => {
    write('b.txt', text({ 0: 'staged' }));
    write('a.txt', text({ 7: 'EIGHT, mine' }));
    git('add', 'a.txt', 'b.txt');
    write('staged-new.txt', 'x\n');
    git('add', 'staged-new.txt');
    const files = [applied('a.txt', text({ 0: 'ONE', 7: 'EIGHT, mine' }))];
    await commitApplied(root, files, 'One');
    expect(committed()).toEqual(['M\ta.txt']);
    // the commit holds the AI's line and not the person's
    expect(inHead('a.txt')).toBe(text({ 0: 'ONE' }));
    // theirs is still staged, and only theirs
    expect(git('diff', '--cached', '--name-only').trim().split('\n')).toEqual(['a.txt', 'b.txt', 'staged-new.txt']);
    const staged = git('diff', '--cached', '--', 'a.txt');
    expect(staged).toContain('+EIGHT, mine');
    expect(staged).not.toContain('ONE');
    expect(git('diff', '--name-only').trim()).toBe('');
  });

  it('takes a deletion and a rename, not one that holds other work (D206)', async () => {
    write('c.txt', 'c\n');
    write('d.txt', 'd\n');
    git('add', '-A');
    git('commit', '-qm', 'more');
    write('b.txt', text({ 0: 'mine' }));
    write('d.txt', 'staged\n');
    git('add', 'd.txt');
    write('d.txt', 'd\n');
    write('loose.txt', 'never committed\n');
    const files = [
      removed('a.txt'),
      applied('new.txt', text()),
      ...['b.txt', 'c.txt', 'd.txt', 'loose.txt'].map(removed),
    ];
    write('c.txt', 'there again\n');
    const plan = await commitPlan(root, files);
    expect(plan.files.map((f) => [f.path, f.kind])).toEqual([
      ['a.txt', 'deleted'],
      ['new.txt', 'added'],
    ]);
    expect(plan.left).toEqual([
      { path: 'b.txt', reason: 'mixed' },
      { path: 'c.txt', reason: 'changed' },
      { path: 'd.txt', reason: 'mixed' },
    ]);
    await commitApplied(root, files, 'Rename');
    expect(git('show', '--no-renames', '--name-status', '--format=', 'HEAD').trim().split(/\r?\n/)).toEqual([
      'D\ta.txt',
      'A\tnew.txt',
    ]);
    // what was staged still is, and the deleted file is out of the index
    expect(git('diff', '--cached', '--name-only').trim()).toBe('d.txt');
    expect(git('ls-files', 'a.txt')).toBe('');
  });

  it('keeps the server free while git works, however many files', async () => {
    const files = Array.from({ length: 20 }, (_, i) => applied(`many/${i}.txt`, `${i}\n`));
    let beats = 0;
    const heart = setInterval(() => beats++, 5);
    const plan = await commitPlan(root, files);
    clearInterval(heart);
    expect(plan.files.map((f) => f.path)).toEqual(files.map((f) => f.path));
    expect(beats).toBeGreaterThan(3);
    const r = await commitApplied(root, files, 'Many');
    expect(r.files).toHaveLength(20);
    expect(git('status', '--porcelain').trim()).toBe('');
  });

  it('separates the person’s changes made before the Apply and since', async () => {
    write('a.txt', text({ 7: 'before, mine' }));
    const files = [applied('a.txt', text({ 0: 'ONE', 7: 'before, mine' }))];
    write('a.txt', text({ 0: 'ONE', 3: 'since, mine', 7: 'before, mine' }));
    expect((await commitPlan(root, files)).files).toEqual([{ path: 'a.txt', kind: 'changed', edited: true }]);
    await commitApplied(root, files, 'One');
    expect(inHead('a.txt')).toBe(text({ 0: 'ONE' }));
    expect(read('a.txt')).toBe(text({ 0: 'ONE', 3: 'since, mine', 7: 'before, mine' }));
  });

  it('leaves out, by name, what cannot be separated, was deleted since, or is ignored', async () => {
    write('a.txt', text({ 0: 'mine' }));
    write('loose.txt', 'never committed\n');
    write('.gitignore', 'secret/\n');
    const files = [
      applied('a.txt', text({ 0: 'mine and the AI’s' })),
      applied('loose.txt', 'never committed\nthe AI’s\n'),
      applied('b.txt', text({ 1: 'TWO' })),
      applied('gone.txt', 'x\n'),
      applied('secret/x.txt', 'x\n'),
    ];
    fs.rmSync(path.join(root, 'gone.txt'));
    const plan = await commitPlan(root, files);
    expect(plan.files.map((f) => f.path)).toEqual(['b.txt']);
    expect(plan.left).toEqual([
      { path: 'a.txt', reason: 'mixed' },
      { path: 'loose.txt', reason: 'mixed' },
      { path: 'gone.txt', reason: 'gone' },
      { path: 'secret/x.txt', reason: 'ignored' },
    ]);
    await commitApplied(root, files, 'Two');
    expect(committed()).toEqual(['M\tb.txt']);
  });

  it('refuses when the files are no longer those shown', async () => {
    const files = [applied('a.txt', text({ 1: 'TWO' })), applied('b.txt', text({ 1: 'TWO' }))];
    await expect(commitApplied(root, files, 'x', ['a.txt'])).rejects.toMatchObject({ code: 'commit_changed' });
    expect(git('rev-list', '--count', 'HEAD').trim()).toBe('1');
  });

  it('works with Windows line endings, and from a folder inside the repository', async () => {
    git('config', 'core.autocrlf', 'true');
    root = path.join(root, 'app');
    fs.mkdirSync(root);
    write('c.txt', text().replaceAll('\n', '\r\n'));
    git('add', 'c.txt');
    git('commit', '-qm', 'c');
    const files = [applied('c.txt', text({ 2: 'THREE' }).replaceAll('\n', '\r\n'))];
    await commitApplied(root, files, 'Three');
    expect(git('show', 'HEAD:app/c.txt')).toBe(text({ 2: 'THREE' }));
    expect(git('status', '--porcelain').trim()).toBe('');
  });

  it('is the first commit of a repository that has none', async () => {
    root = path.join(dir, `repo-${++n}`);
    fs.mkdirSync(root);
    git('init', '--quiet', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.test');
    write('mine.txt', 'mine\n');
    git('add', 'mine.txt');
    await commitApplied(root, [applied('a.txt', 'a\n')], 'First');
    expect(git('ls-tree', '--name-only', 'HEAD').trim()).toBe('a.txt');
    expect(git('status', '--porcelain').trim()).toBe('A  mine.txt');
  });
});

describe('when it cannot commit', () => {
  const problem = async () => (await commitPlan(root, [applied('a.txt', text({ 1: 'TWO' }))])).problem;

  it('says so without a repository, on no branch, or in the middle of a merge', async () => {
    git('checkout', '-q', '--detach');
    expect(await problem()).toBe('commit_detached');
    git('checkout', '-q', 'main');
    git('checkout', '--', 'a.txt');
    fs.writeFileSync(path.join(root, '.git', 'MERGE_HEAD'), git('rev-parse', 'HEAD'));
    expect(await problem()).toBe('commit_merging');
    root = path.join(dir, `plain-${++n}`);
    fs.mkdirSync(root);
    expect(await problem()).toBe('commit_no_git');
    await expect(commitApplied(root, [applied('a.txt', 'x')], 'x')).rejects.toMatchObject({ code: 'commit_no_git' });
  });

  it('says so without a name and e-mail for git', async () => {
    git('config', '--unset', 'user.name');
    git('config', '--unset', 'user.email');
    git('config', 'user.useConfigOnly', 'true');
    const keep = { ...process.env };
    Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(dir, 'none'), GIT_CONFIG_NOSYSTEM: '1' });
    try {
      expect(await problem()).toBe('commit_no_identity');
    } finally {
      for (const k of ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'])
        if (keep[k] === undefined) delete process.env[k];
        else process.env[k] = keep[k];
    }
  });

  it('says there is nothing once the person committed it, and refuses an empty message', async () => {
    const files = [applied('a.txt', text({ 1: 'TWO' }))];
    await expect(commitApplied(root, files, '  \n')).rejects.toMatchObject({ code: 'commit_message' });
    git('commit', '-qam', 'by hand');
    expect(await commitPlan(root, files)).toMatchObject({ problem: 'commit_nothing', files: [] });
  });

  it('shows what a refusing hook said, and changes nothing', async () => {
    write('.git/hooks/pre-commit', '#!/bin/sh\necho "lint: a.txt is wrong" >&2\nexit 1\n');
    fs.chmodSync(path.join(root, '.git/hooks/pre-commit'), 0o755);
    write('b.txt', 'staged\n');
    git('add', 'b.txt');
    const files = [applied('a.txt', text({ 1: 'TWO' }))];
    const before = git('status', '--porcelain');
    await expect(commitApplied(root, files, 'x')).rejects.toMatchObject({
      code: 'commit_failed',
      details: { output: expect.stringContaining('lint: a.txt is wrong') },
    });
    expect(git('rev-list', '--count', 'HEAD').trim()).toBe('1');
    expect(git('status', '--porcelain')).toBe(before);
  });

  it('keeps what a hook rewrote, and the hook sees the applied files only', async () => {
    write(
      '.git/hooks/pre-commit',
      '#!/bin/sh\ngit diff --cached --name-only > seen.log\necho formatted >> a.txt\ngit add a.txt\n',
    );
    fs.chmodSync(path.join(root, '.git/hooks/pre-commit'), 0o755);
    write('b.txt', 'staged\n');
    git('add', 'b.txt');
    await commitApplied(root, [applied('a.txt', text({ 1: 'TWO' }))], 'x');
    expect(read('seen.log').trim()).toBe('a.txt');
    expect(inHead('a.txt')).toBe(`${text({ 1: 'TWO' })}formatted\n`);
    expect(git('status', '--porcelain').trim().split('\n').sort()).toEqual(['?? seen.log', 'M  b.txt']);
  });
});

describe('the suggested message', () => {
  const turn = (prompt: string) => ({ prompt });
  it('comes from the request, without its mentions', () => {
    expect(commitMessage('A title', [turn('@Claude ajoute un bouton rouge\net autre chose')])).toBe(
      'Ajoute un bouton rouge',
    );
  });
  it('names each request when there were several', () => {
    expect(commitMessage('Red button', [turn('add a red button'), turn('make it larger')])).toBe(
      'Red button\n\n- Add a red button\n- Make it larger',
    );
  });
  it('leaves out the line that only opens a list of notes', () => {
    const notes = turn('My notes on your changes:\n\nnotes.txt:2\nsay it in French');
    expect(commitMessage('Red button', [turn('add a red button'), notes])).toBe('Add a red button');
    // alone, it says what the notes ask
    expect(commitMessage('', [notes])).toBe('Say it in French');
    const found = turn('Fix this problem found in the review:\n\nbasket.js:3\nThe total goes up instead of down.');
    expect(commitMessage('(2) Basket', [found])).toBe('The total goes up instead of down.');
    expect(commitMessage('(2) Basket', [turn('Look at this:')])).toBe('Look at this:');
  });
  it('is not numbered like a conversation started again', () => {
    expect(commitMessage('(2) Red button', [turn('add it'), turn('larger')])).toBe('Red button\n\n- Add it\n- Larger');
  });
  it('is cut at a word, to what git shows on one line', () => {
    const m = commitMessage('', [turn('word '.repeat(40))]);
    expect(m.length).toBeLessThanOrEqual(72);
    expect(m.endsWith('word…')).toBe(true);
  });
});

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createGitInfo, readGit, type GitInfo } from './git-info.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-git-info-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const repo = (name: string) => {
  const root = path.join(dir, name);
  fs.mkdirSync(root);
  const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.test');
  return { root, git };
};
const info = (subject: string): GitInfo => ({ branch: 'main', changes: 0, lastCommit: { date: 'd', subject } });

describe('what git says of a project', () => {
  it('names the branch, counts the files changed and shows the last commit', async () => {
    const { root, git } = repo('one');
    fs.writeFileSync(path.join(root, 'a.txt'), 'a\n');
    expect(await readGit(root)).toEqual({ branch: null, changes: 1, lastCommit: null });
    git('add', '-A');
    git('commit', '-qm', 'First\tline');
    fs.writeFileSync(path.join(root, 'a.txt'), 'b\n');
    fs.writeFileSync(path.join(root, 'b.txt'), 'b\n');
    const g = await readGit(root);
    expect(g).toMatchObject({ branch: 'main', changes: 2, lastCommit: { subject: 'First\tline' } });
    expect(Date.parse(g!.lastCommit!.date)).toBeGreaterThan(0);
    git('checkout', '-q', '--detach');
    expect((await readGit(root))!.branch).toBe('HEAD');
  }, 60_000);

  it('says nothing for a folder without git, or one that is gone', async () => {
    // the ceiling keeps git from finding a repository above the test's folder
    const plain = path.join(dir, 'plain');
    fs.mkdirSync(plain);
    process.env.GIT_CEILING_DIRECTORIES = dir;
    expect(await readGit(plain)).toBeNull();
    expect(await readGit(path.join(dir, 'gone'))).toBeNull();
  }, 60_000);
});

describe('git for a whole list', () => {
  it('reads four projects at a time at most', async () => {
    let now = 0;
    let most = 0;
    const look = createGitInfo(async (root) => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 10));
      now--;
      return info(root);
    });
    const all = await Promise.all(Array.from({ length: 20 }, (_, n) => look(`p${n}`, 5000)));
    expect(all.map((x) => x.git!.lastCommit!.subject)).toEqual(Array.from({ length: 20 }, (_, n) => `p${n}`));
    expect(most).toBe(4);
  });

  it('does not wait for a slow project: says so, then has its answer', async () => {
    let answer!: (g: GitInfo) => void;
    let reads = 0;
    const look = createGitInfo((root) => {
      if (root !== 'slow') return Promise.resolve(info(root));
      reads++;
      return new Promise((r) => (answer = r));
    });
    const [slow, quick] = await Promise.all([look('slow', 30), look('quick', 5000)]);
    expect(slow).toEqual({ git: null, slow: true });
    expect(quick).toEqual({ git: info('quick'), slow: false });
    // asked again meanwhile: the same reading, not a second git
    const again = look('slow', 5000);
    answer(info('at last'));
    expect(await again).toEqual({ git: info('at last'), slow: false });
    expect(reads).toBe(1);
    // slow once more: what was last known
    expect(await look('slow', 30)).toEqual({ git: info('at last'), slow: true });
  });

  it('does not call a reading that breaks “no git”, and goes on', async () => {
    const look = createGitInfo((root) =>
      root === 'bad' ? Promise.reject(new Error('no')) : Promise.resolve(info(root)),
    );
    expect(await look('bad', 5000)).toEqual({ git: null, slow: true });
    expect((await look('good', 5000)).git).toEqual(info('good'));
  });
});

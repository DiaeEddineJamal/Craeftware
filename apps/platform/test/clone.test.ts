/*
 * Importing a project from its GitHub link (DECISIONS.md D182), against a pretend GitHub: a bare repository on
 * this computer, and fake-cli/gh.mjs for which account sees it.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { repoOf } from '../server/clone.js';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-clone-'));
const projects = path.join(dir, 'projects');
const hub = path.join(dir, 'hub', 'site.git');
const state = path.join(dir, 'gh.json');
let p: Awaited<ReturnType<typeof serve>>;

beforeAll(async () => {
  const work = path.join(dir, 'work');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: work, stdio: 'ignore' });
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, 'index.html'), '<h1>Hi</h1>\n');
  git('init', '--quiet', '-b', 'main');
  git('add', '-A');
  git('-c', 'user.name=T', '-c', 'user.email=t@t.test', 'commit', '-qm', 'start');
  // the template's fingerprint, in another repository
  git('clone', '-q', '--bare', work, hub);
  fs.mkdirSync(path.join(work, 'core'));
  fs.writeFileSync(path.join(work, 'core', 'manifest.json'), '{}');
  git('add', '-A');
  git('-c', 'user.name=T', '-c', 'user.email=t@t.test', 'commit', '-qm', 'core');
  for (const name of ['client', 'later']) git('clone', '-q', '--bare', work, path.join(dir, 'hub', `${name}.git`));
  const accounts = { work: { active: true }, home: { sees: true } };
  fs.writeFileSync(state, JSON.stringify({ hub, repo: 'Acme/site', accounts }));
  const fake = fileURLToPath(new URL('./fake-cli/gh.mjs', import.meta.url));
  const address = (r: { name: string }) => path.join(dir, 'hub', `${r.name}.git`);
  p = await serve(dir, {}, { gh: { command: [process.execPath, fake, state], address } });
  p.home.update((d) => void (d.projectsDir = projects));
});
afterAll(async () => {
  await p.close();
  await removeFolder(dir);
});
const clone = async (url: string) => {
  const r = await p.api('/projects/clone', { url, install: false });
  return r.status === 200 ? p.app.jobs.wait(r.body.job) : r.body.error;
};

it('clones it into the projects folder and lists it, for Sinopis or as a template project', async () => {
  await clone('https://github.com/Acme/site/tree/main');
  expect(fs.readdirSync(path.join(projects, 'site')).sort()).toEqual(['.git', 'index.html']);
  await clone('Acme/client');
  const list = (await p.api('/projects')).body as { name: string; kind: string }[];
  expect(list.map((x) => [path.basename(x.name), x.kind])).toEqual([
    ['site', 'scratch'],
    ['client', 'template'],
  ]);
  // the token of the account that sees it is nowhere in what was cloned
  expect(fs.readFileSync(path.join(projects, 'site', '.git', 'config'), 'utf8')).not.toContain('token-of');
  expect(await clone('https://github.com/Acme/site')).toBe('folder_exists');
});

it('leaves nothing behind when it cannot, and refuses what is no link', async () => {
  const end = await clone('https://github.com/Acme/missing').catch((e) => String(e?.message ?? e));
  expect(JSON.stringify(end)).toMatch(/clone_/);
  expect(fs.existsSync(path.join(projects, 'missing'))).toBe(false);
  for (const url of ['', 'nothing', 'C:/work/site', '--upload-pack=x', 'file:///etc/passwd', 'ext::sh -c id'])
    expect(await clone(url)).toBe('clone_link');
});

it('never touches what was put at its place meanwhile, and leaves only that', async () => {
  const job = (await p.api('/projects/clone', { url: 'Acme/later', install: false })).body.job;
  const mine = path.join(projects, 'later');
  fs.mkdirSync(mine, { recursive: true });
  fs.writeFileSync(path.join(mine, 'my-work.txt'), 'x');
  expect(JSON.stringify(await p.app.jobs.wait(job).catch((e) => String(e?.message ?? e)))).toContain('folder_exists');
  expect(fs.readdirSync(mine)).toEqual(['my-work.txt']);
  expect(fs.readdirSync(projects).filter((f) => f.startsWith('.import'))).toEqual([]);
});

it('takes the place of a listed project of the other kind whose folder had gone', async () => {
  fs.rmSync(path.join(projects, 'client'), { recursive: true, force: true });
  fs.rmSync(path.join(dir, 'hub', 'client.git'), { recursive: true, force: true });
  fs.cpSync(hub, path.join(dir, 'hub', 'client.git'), { recursive: true });
  await clone('Acme/client');
  const list = (await p.api('/projects')).body as { path: string; kind: string; found: boolean }[];
  expect(list.filter((x) => path.basename(x.path) === 'client')).toMatchObject([{ kind: 'scratch', found: true }]);
});

it('says a repository’s files cannot be written, whatever git’s counters show', async () => {
  // a name Windows keeps for itself, put in a commit without a file
  const git = (args: string[], input?: string) =>
    execFileSync('git', args, { cwd: path.join(dir, 'hub', 'odd.git'), encoding: 'utf8', input }).trim();
  fs.cpSync(hub, path.join(dir, 'hub', 'odd.git'), { recursive: true });
  const blob = git(['hash-object', '-w', '--stdin'], 'x\n');
  const index = {
    cwd: path.join(dir, 'hub', 'odd.git'),
    env: { ...process.env, GIT_INDEX_FILE: path.join(dir, 'odd.index') },
  };
  execFileSync(
    'git',
    ['-c', 'core.protectNTFS=false', 'update-index', '--add', '--cacheinfo', `100644,${blob},aux.txt`],
    index,
  );
  const tree = execFileSync('git', ['write-tree'], { ...index, encoding: 'utf8' }).trim();
  const made = git(['-c', 'user.name=T', '-c', 'user.email=t@t.test', 'commit-tree', tree, '-m', 'odd']);
  git(['update-ref', 'refs/heads/main', made]);
  const end = JSON.stringify(await clone('Acme/odd').catch((e) => String(e?.message ?? e)));
  if (process.platform === 'win32') expect(end).toContain('clone_files');
  else expect(fs.existsSync(path.join(projects, 'odd', 'aux.txt'))).toBe(true);
});

it('reads the repository out of whatever is pasted, without a password left in it', () => {
  const site = { host: 'github.com', owner: 'Acme', name: 'my.site' };
  for (const url of [
    'https://github.com/Acme/my.site',
    ' https://www.github.com/Acme/my.site.git ',
    'github.com/Acme/my.site/issues/12?x=1#y',
    'https://github.com/Acme/my.site?tab=readme-ov-file',
    'https://someone:secret@github.com/Acme/my.site.git',
    'git@github.com:Acme/my.site.git',
    'git clone https://github.com/Acme/my.site.git',
    'Acme/my.site',
  ])
    expect(repoOf(url)).toEqual(url.startsWith('git@') ? { ...site, ssh: true } : site);
  // another host: its pages, but not a group in a group taken for a repository
  expect(repoOf('https://gitlab.com/acme/site/-/tree/main')).toEqual({
    ...site,
    host: 'gitlab.com',
    owner: 'acme',
    name: 'site',
  });
  expect(repoOf('https://gitlab.com/group/sub/project.git')).toBeNull();
  expect(repoOf('git@github-work:Acme/my.site.git')).toEqual({ ...site, host: 'github-work', ssh: true });
  expect(repoOf('https://github.com/Acme')).toBeNull();
});

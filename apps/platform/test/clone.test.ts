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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-clone-'));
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
  git('clone', '-q', '--bare', work, path.join(dir, 'hub', 'client.git'));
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
    expect(repoOf(url)).toEqual(site);
  expect(repoOf('https://github.com/Acme')).toBeNull();
});

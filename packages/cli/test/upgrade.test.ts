/*
 * `frescokit upgrade`: shows what moving a project's core to this FrescoKit changes (files, diff,
 * the packages' upgrade notes), applies it only when asked, never touches custom/, and refuses
 * while the project's core has local changes.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkModule, readManifest } from '../src/core.js';
import { create } from '../src/create.js';
import { applyUpgrade, compareVersions, notesBetween, planUpgrade } from '../src/upgrade.js';
import { REPO } from '../src/core.js';

/** This FrescoKit's API version: what an upgrade brings. */
const API = JSON.parse(fs.readFileSync(path.join(REPO, 'packages/api/package.json'), 'utf8')).version as string;

let dir: string;
let root: string;
const file = (f: string) => path.join(root, f);

/** Make the project look like one made by an older FrescoKit, with a valid manifest. */
async function makeOld() {
  const { fingerprint } = await checkModule();
  const m = readManifest(root);
  fs.appendFileSync(file('core/server.ts'), '\n// the older core\n');
  m.files['core/server.ts'] = fingerprint(file('core/server.ts'));
  fs.rmSync(file('core/HOOKS.md'));
  delete m.files['core/HOOKS.md'];
  const api = m.packages['@frescokit/api']!;
  fs.renameSync(file(`core/vendor/${api.file}`), file('core/vendor/frescokit-api-0.1.0.tgz'));
  m.files['core/vendor/frescokit-api-0.1.0.tgz'] = m.files[`core/vendor/${api.file}`]!;
  delete m.files[`core/vendor/${api.file}`];
  m.packages['@frescokit/api'] = { version: '0.1.0', file: 'frescokit-api-0.1.0.tgz' };
  m.frescokit = '0.0.9';
  fs.writeFileSync(file('core/manifest.json'), JSON.stringify(m, null, 2));
  const pkg = JSON.parse(fs.readFileSync(file('package.json'), 'utf8'));
  pkg.dependencies['@frescokit/api'] = 'file:core/vendor/frescokit-api-0.1.0.tgz';
  pkg.scripts.lint = 'echo the client’s own script';
  fs.writeFileSync(file('package.json'), JSON.stringify(pkg, null, 2));
  fs.appendFileSync(file('custom/hooks.ts'), '\n// the client’s own hook\n');
  // a project made before modules existed has no custom/modules
  fs.rmSync(file('custom/modules'), { recursive: true, force: true });
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-upgrade-test-'));
  root = (await create(path.join(dir, 'client'), { from: 'starter', git: false })).root;
  await makeOld();
}, 120_000);
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('upgrade notes', () => {
  const md = '# Upgrading\n\n## 0.3.0\n\nThree.\n\n## 0.2.0\n\nTwo.\n\n## 0.1.0\n\nOne.\n';
  it('keeps the versions after the old one, up to the new one', () => {
    expect(notesBetween(md, '0.1.0', '0.2.0')).toBe('## 0.2.0\n\nTwo.');
    expect(notesBetween(md, null, '0.1.0')).toBe('## 0.1.0\n\nOne.');
    expect(notesBetween(md, '0.3.0', '0.3.0')).toBe('');
  });
  it('compares versions number by number', () => {
    expect(compareVersions('0.10.0', '0.9.1')).toBe(1);
    expect(compareVersions('1.0.0', '1.0')).toBe(0);
    expect(compareVersions('0.2.0', '0.2.1')).toBe(-1);
  });
});

describe('frescokit upgrade', () => {
  it('shows the changed core files, a diff and the notes, without changing anything', async () => {
    const before = fs.readFileSync(file('core/server.ts'), 'utf8');
    const p = await planUpgrade(root);
    expect(p.from).toBe('0.0.9');
    expect(p.changes).toEqual(
      expect.arrayContaining([
        { file: 'core/server.ts', kind: 'changed' },
        { file: 'core/HOOKS.md', kind: 'added' },
        { file: `core/vendor/frescokit-api-${API}.tgz`, kind: 'added' },
        { file: 'core/vendor/frescokit-api-0.1.0.tgz', kind: 'removed' },
      ]),
    );
    expect(p.changes.some((c) => c.file.startsWith('custom/'))).toBe(false);
    expect(p.diff).toContain('--- a/core/server.ts');
    expect(p.diff).toContain('-// the older core');
    const api = p.notes.find((n) => n.package === '@frescokit/api')!;
    expect(api).toMatchObject({ from: '0.1.0', to: API });
    expect(api.text.startsWith(`## ${API}`)).toBe(true);
    expect(api.text).not.toContain('## 0.1.0');
    expect(p.scaffold).toEqual(['custom/modules/index.ts']);
    expect(fs.existsSync(file('custom/modules/index.ts'))).toBe(false);
    expect(fs.readFileSync(file('core/server.ts'), 'utf8')).toBe(before);
  }, 120_000);

  it('refuses while a core file has local changes', async () => {
    const keep = fs.readFileSync(file('core/Dockerfile'), 'utf8');
    fs.appendFileSync(file('core/Dockerfile'), '\nRUN echo patched\n');
    await expect(planUpgrade(root)).rejects.toThrow(/core\/Dockerfile: changed/);
    fs.writeFileSync(file('core/Dockerfile'), keep);
  });

  it('never overwrites the client’s identity (custom/brand.json and its files)', async () => {
    const mine = '{ "name": "Mine",   "radius": 3 }';
    fs.writeFileSync(file('custom/brand.json'), mine);
    fs.writeFileSync(file('custom/assets/logo.svg'), '<svg/>');
    const p = await planUpgrade(root);
    expect([...p.changes.map((c) => c.file), ...p.scaffold].filter((f) => /brand|assets/.test(f))).toEqual([]);
    await applyUpgrade(root);
    expect(fs.readFileSync(file('custom/brand.json'), 'utf8')).toBe(mine);
    expect(fs.readFileSync(file('custom/assets/logo.svg'), 'utf8')).toBe('<svg/>');
    expect(fs.readFileSync(file('core/server.ts'), 'utf8')).toContain('custom/brand.json');
    // its running image has the identity and the files too
    expect(fs.readFileSync(file('core/Dockerfile'), 'utf8')).toContain('/app/custom custom');
    await makeOld();
  }, 180_000);

  it('applies: a new core, the package pointed at it, custom/ and the client’s scripts kept', async () => {
    await applyUpgrade(root);
    expect((await checkModule()).checkCore(root)).toEqual([]);
    expect(fs.readFileSync(file('core/server.ts'), 'utf8')).not.toContain('the older core');
    expect(fs.existsSync(file('core/vendor/frescokit-api-0.1.0.tgz'))).toBe(false);
    const pkg = JSON.parse(fs.readFileSync(file('package.json'), 'utf8'));
    expect(pkg.dependencies['@frescokit/api']).toBe(`file:core/vendor/frescokit-api-${API}.tgz`);
    expect(pkg.scripts.lint).toBe('echo the client’s own script');
    expect(fs.readFileSync(file('custom/hooks.ts'), 'utf8')).toContain('the client’s own hook');
    expect(fs.readFileSync(file('custom/modules/index.ts'), 'utf8')).toContain('export const modules');
    // a client file that exists is never overwritten
    fs.writeFileSync(
      file('custom/modules/index.ts'),
      '// the client’s own list\nexport const modules = [];\nexport const slots = [];\n',
    );
    expect((await planUpgrade(root)).scaffold).toEqual([]);
    expect(readManifest(root).packages['@frescokit/api']!.version).toBe(API);
    expect((await planUpgrade(root)).changes).toEqual([]);
  }, 120_000);
});

it('sends Claude Code to the team’s AGENTS.md from 0.8.0 on, and leaves that file to the client (D197)', async () => {
  const old = (await create(path.join(dir, 'from-0.8.0'), { from: 'starter', git: false })).root;
  const at = (f: string) => path.join(old, f);
  const text = (f: string) => fs.readFileSync(at(f), 'utf8');
  // CLAUDE.md as 0.8.0 wrote it
  fs.writeFileSync(
    at('CLAUDE.md'),
    text('CLAUDE.md').replace(/The team's own instructions[\s\S]*?@AGENTS\.md\n\n/, ''),
  );
  expect(text('CLAUDE.md')).not.toContain('AGENTS.md');
  const { fingerprint, checkCore } = await checkModule();
  const m = readManifest(old);
  m.files['CLAUDE.md'] = fingerprint(at('CLAUDE.md'));
  m.frescokit = '0.8.0';
  fs.writeFileSync(at('core/manifest.json'), JSON.stringify(m, null, 2));
  fs.writeFileSync(at('AGENTS.md'), 'Ours.\n');
  expect(checkCore(old)).toEqual([]);

  const p = await planUpgrade(old);
  expect(compareVersions(p.to, '0.8.0')).toBe(1);
  expect(p.changes).toEqual([{ file: 'CLAUDE.md', kind: 'changed' }]);
  expect(p.diff).toContain('+@AGENTS.md');
  // its own note, of the versions since alone
  expect(p.notes).toMatchObject([{ package: '@frescokit/cli', from: '0.8.0', to: p.to }]);
  expect(p.notes[0]!.text).toContain('AGENTS.md');
  expect(p.notes[0]!.text).not.toContain('## 0.8.0');
  await applyUpgrade(old);
  expect(text('CLAUDE.md')).toMatch(/^@AGENTS\.md$/m);
  expect(text('AGENTS.md')).toBe('Ours.\n');
  expect(checkCore(old)).toEqual([]);
}, 120_000);

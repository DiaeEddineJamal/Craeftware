/*
 * `craeftware upgrade`: shows what moving a project's core to this Craeftware changes (files, diff,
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

/** This Craeftware's API version: what an upgrade brings. */
const API = JSON.parse(fs.readFileSync(path.join(REPO, 'packages/api/package.json'), 'utf8')).version as string;

let dir: string;
let root: string;
const file = (f: string) => path.join(root, f);

/** Make the project look like one made by an older Craeftware, with a valid manifest. */
async function makeOld() {
  const { fingerprint } = await checkModule();
  const m = readManifest(root);
  fs.appendFileSync(file('core/server.ts'), '\n// the older core\n');
  m.files['core/server.ts'] = fingerprint(file('core/server.ts'));
  fs.rmSync(file('core/HOOKS.md'));
  delete m.files['core/HOOKS.md'];
  const api = m.packages['@craeftware/api']!;
  fs.renameSync(file(`core/vendor/${api.file}`), file('core/vendor/craeftware-api-0.1.0.tgz'));
  m.files['core/vendor/craeftware-api-0.1.0.tgz'] = m.files[`core/vendor/${api.file}`]!;
  delete m.files[`core/vendor/${api.file}`];
  m.packages['@craeftware/api'] = { version: '0.1.0', file: 'craeftware-api-0.1.0.tgz' };
  m.craeftware = '0.0.9';
  fs.writeFileSync(file('core/manifest.json'), JSON.stringify(m, null, 2));
  const pkg = JSON.parse(fs.readFileSync(file('package.json'), 'utf8'));
  pkg.dependencies['@craeftware/api'] = 'file:core/vendor/craeftware-api-0.1.0.tgz';
  pkg.scripts.lint = 'echo the client’s own script';
  fs.writeFileSync(file('package.json'), JSON.stringify(pkg, null, 2));
  fs.appendFileSync(file('custom/hooks.ts'), '\n// the client’s own hook\n');
  // a project made before modules existed has no custom/modules
  fs.rmSync(file('custom/modules'), { recursive: true, force: true });
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-upgrade-test-'));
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

describe('craeftware upgrade', () => {
  it('shows the changed core files, a diff and the notes, without changing anything', async () => {
    const before = fs.readFileSync(file('core/server.ts'), 'utf8');
    const p = await planUpgrade(root);
    expect(p.from).toBe('0.0.9');
    expect(p.changes).toEqual(
      expect.arrayContaining([
        { file: 'core/server.ts', kind: 'changed' },
        { file: 'core/HOOKS.md', kind: 'added' },
        { file: `core/vendor/craeftware-api-${API}.tgz`, kind: 'added' },
        { file: 'core/vendor/craeftware-api-0.1.0.tgz', kind: 'removed' },
      ]),
    );
    expect(p.changes.some((c) => c.file.startsWith('custom/'))).toBe(false);
    expect(p.diff).toContain('--- a/core/server.ts');
    expect(p.diff).toContain('-// the older core');
    const api = p.notes.find((n) => n.package === '@craeftware/api')!;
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
    expect(fs.existsSync(file('core/vendor/craeftware-api-0.1.0.tgz'))).toBe(false);
    const pkg = JSON.parse(fs.readFileSync(file('package.json'), 'utf8'));
    expect(pkg.dependencies['@craeftware/api']).toBe(`file:core/vendor/craeftware-api-${API}.tgz`);
    expect(pkg.scripts.lint).toBe('echo the client’s own script');
    expect(fs.readFileSync(file('custom/hooks.ts'), 'utf8')).toContain('the client’s own hook');
    expect(fs.readFileSync(file('custom/modules/index.ts'), 'utf8')).toContain('export const modules');
    // a client file that exists is never overwritten
    fs.writeFileSync(
      file('custom/modules/index.ts'),
      '// the client’s own list\nexport const modules = [];\nexport const slots = [];\n',
    );
    expect((await planUpgrade(root)).scaffold).toEqual([]);
    expect(readManifest(root).packages['@craeftware/api']!.version).toBe(API);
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
  m.craeftware = '0.8.0';
  fs.writeFileSync(at('core/manifest.json'), JSON.stringify(m, null, 2));
  fs.writeFileSync(at('AGENTS.md'), 'Ours.\n');
  expect(checkCore(old)).toEqual([]);

  const p = await planUpgrade(old);
  expect(compareVersions(p.to, '0.8.0')).toBe(1);
  expect(p.changes).toEqual([{ file: 'CLAUDE.md', kind: 'changed' }]);
  expect(p.diff).toContain('+@AGENTS.md');
  // its own note, of the versions since alone
  expect(p.notes).toMatchObject([{ package: '@craeftware/cli', from: '0.8.0', to: p.to }]);
  expect(p.notes[0]!.text).toContain('AGENTS.md');
  expect(p.notes[0]!.text).not.toContain('## 0.8.0');
  await applyUpgrade(old);
  expect(text('CLAUDE.md')).toMatch(/^@AGENTS\.md$/m);
  expect(text('AGENTS.md')).toBe('Ours.\n');
  expect(checkCore(old)).toEqual([]);
}, 120_000);

describe('a project from before the name Craeftware (D218)', () => {
  it('takes the new names, in the client’s imports too, and nothing else of the client’s changes', async () => {
    const at = (f: string) => path.join(dir, 'before', f);
    const { root } = await create(path.join(dir, 'before'), { from: 'starter', git: false });
    const old = (t: string) => t.replaceAll('@craeftware/', '@frescokit/').replaceAll('craeftware', 'frescokit');
    fs.writeFileSync(at('custom/hooks.ts'), "import '@frescokit/api';\n// frescokit is a word here\n");
    fs.writeFileSync(at('custom/X.java'), 'package frescokit.custom.x;\nimport frescokit.core.ModuleKit;\n');
    fs.writeFileSync(at('package.json'), old(fs.readFileSync(at('package.json'), 'utf8')));
    fs.renameSync(at('.github/workflows/craeftware.yml'), at('.github/workflows/frescokit.yml'));
    const m = JSON.parse(fs.readFileSync(at('core/manifest.json'), 'utf8'));
    for (const p of Object.values<{ version: string; file: string }>(m.packages)) {
      const file = old(p.file);
      fs.renameSync(at(`core/vendor/${p.file}`), at(`core/vendor/${file}`));
      p.file = file;
    }
    m.craeftware = '0.9.0';
    fs.writeFileSync(at('core/manifest.json'), old(JSON.stringify(m)));

    const p = await planUpgrade(root);
    expect(p.from).toBe('0.9.0');
    expect(p.notes[0]!.text).toContain('`custom/hooks.ts`');
    expect(fs.readFileSync(at('custom/hooks.ts'), 'utf8')).toContain('@frescokit/api');
    await applyUpgrade(root);
    expect((await checkModule()).checkCore(root)).toEqual([]);
    expect(fs.readFileSync(at('custom/hooks.ts'), 'utf8')).toBe(
      "import '@craeftware/api';\n// frescokit is a word here\n",
    );
    expect(fs.readFileSync(at('custom/X.java'), 'utf8')).toBe(
      'package craeftware.custom.x;\nimport craeftware.core.ModuleKit;\n',
    );
    expect(fs.readFileSync(at('package.json'), 'utf8')).not.toContain('frescokit');
    expect(fs.readdirSync(at('.github/workflows'))).toEqual(['craeftware.yml']);
    expect((await planUpgrade(root)).changes).toEqual([]);
  }, 180_000);
});

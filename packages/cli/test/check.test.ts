/*
 * The core check (templates/core/check.mjs, the same code a project runs): it passes on a fresh
 * project and fails when a core file is changed, missing or added; line-ending conversions pass.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { create } from '../src/create.js';
import { checkModule, readManifest } from '../src/core.js';

let dir: string;
let root: string;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-cli-'));
  root = (await create(path.join(dir, 'Acmé Motors'), { from: 'starter', git: false })).root;
}, 120_000);
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const problems = async () => (await checkModule()).checkCore(root);

describe('a created project', () => {
  it('has the engine vendored, the client’s files in custom/ and a clean name', () => {
    const m = readManifest(root);
    expect(Object.keys(m.packages)).toEqual(['@craeftware/schema', '@craeftware/api', '@craeftware/admin']);
    for (const p of Object.values(m.packages)) expect(fs.existsSync(path.join(root, 'core/vendor', p.file))).toBe(true);
    expect(Object.keys(m.files)).toEqual(
      expect.arrayContaining([
        'core/server.ts',
        'core/check.mjs',
        'CLAUDE.md',
        '.githooks/pre-commit',
        '.github/workflows/craeftware.yml',
      ]),
    );
    expect(Object.keys(m.files).some((f) => f.startsWith('custom/'))).toBe(false);
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('acme-motors');
    expect(pkg.dependencies['@craeftware/api']).toMatch(/^file:core\/vendor\/craeftware-api-.*\.tgz$/);
    expect(fs.readFileSync(path.join(root, '.env.example'), 'utf8')).toContain('/acme_motors');
    expect(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8')).toContain('# acme-motors:');
    expect(fs.readFileSync(path.join(root, 'custom/site/index.ts'), 'utf8')).toContain('export const site');
    expect(fs.readFileSync(path.join(root, 'custom/modules/index.ts'), 'utf8')).toContain('export const slots');
  });

  it('passes the check, also after a checkout that turns line endings into CRLF', async () => {
    expect(await problems()).toEqual([]);
    const f = path.join(root, 'core', 'server.ts');
    const lf = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, lf.replace(/\n/g, '\r\n'));
    expect(await problems()).toEqual([]);
    fs.writeFileSync(f, lf);
  });

  it('fails when a core file is changed, missing or added, never for custom/', async () => {
    const server = path.join(root, 'core', 'server.ts');
    const workflow = path.join(root, '.github', 'workflows', 'craeftware.yml');
    const keep = fs.readFileSync(server, 'utf8');
    const keepWorkflow = fs.readFileSync(workflow, 'utf8');
    fs.appendFileSync(server, '\n// quick fix\n');
    fs.rmSync(workflow);
    fs.writeFileSync(path.join(root, 'core', 'patch.ts'), '');
    fs.appendFileSync(path.join(root, 'custom', 'hooks.ts'), '\n// the client’s own\n');
    expect(await problems()).toEqual(
      expect.arrayContaining([
        { file: 'core/server.ts', problem: 'changed' },
        { file: '.github/workflows/craeftware.yml', problem: 'missing' },
        { file: 'core/patch.ts', problem: 'added' },
      ]),
    );
    expect(await problems()).toHaveLength(3);
    fs.writeFileSync(server, keep);
    fs.mkdirSync(path.dirname(workflow), { recursive: true });
    fs.writeFileSync(workflow, keepWorkflow);
    fs.rmSync(path.join(root, 'core', 'patch.ts'));
    expect(await problems()).toEqual([]);
  });

  it('refuses a folder that is not empty, and a site without an exported site', async () => {
    await expect(create(root, { from: 'starter', git: false })).rejects.toThrow(/not empty/);
    const bad = path.join(dir, 'bad-site');
    fs.mkdirSync(bad);
    fs.writeFileSync(path.join(bad, 'index.ts'), 'export const other = 1;\n');
    await expect(create(path.join(dir, 'bad'), { from: bad, git: false })).rejects.toThrow(/exports `site`/);
    expect(fs.existsSync(path.join(dir, 'bad'))).toBe(false);
  });
});

/*
 * The Nest generator (DECISIONS.md D59, D60) without installing: a Nest project is created, a
 * module spec added, `generate` writes the module into core/modules and fingerprints it, the
 * client's service is written once and kept, a changed core is refused, and an upgrade generates
 * the same files. The generated project is built and run in projects.test.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { everyField } from '@frescokit/spec-tests';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkModule, readManifest } from '../src/core.js';
import { create } from '../src/create.js';
import { generate, pascal } from '../src/generate.js';
import { planUpgrade } from '../src/upgrade.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-generate-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const spec = everyField('news');
let root: string;
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');

beforeAll(async () => {
  root = (
    await create(path.join(dir, 'nest-client'), {
      from: 'starter',
      stacks: { backend: 'nest', frontend: 'by-hand' },
      git: false,
    })
  ).root;
}, 120_000);

describe('a Nest project', () => {
  it('starts with the Nest core, no module, and Nest in its dependencies', async () => {
    expect(readManifest(root).stacks).toEqual({ backend: 'nest', frontend: 'by-hand' });
    expect(read('core/server.ts')).toContain('NestFactory.create');
    expect(read('core/modules/index.ts')).toContain('export const MODULES = [];');
    const pkg = JSON.parse(read('package.json'));
    expect(Object.keys(pkg.dependencies)).toEqual(
      expect.arrayContaining([
        '@nestjs/common',
        '@nestjs/core',
        '@nestjs/platform-express',
        'reflect-metadata',
        'rxjs',
        'express',
      ]),
    );
    expect((await checkModule()).checkCore(root)).toEqual([]);
  });

  it('gets a module generated from its spec, fingerprinted, with the client’s service written once', async () => {
    fs.writeFileSync(path.join(root, 'custom/modules/test-drives.module.json'), JSON.stringify(spec, null, 2));
    const r = await generate(root);
    expect(r.created).toEqual(['custom/modules/test-drives/test-drives.service.ts']);
    expect(r.files.sort()).toEqual([
      'core/modules/index.ts',
      'core/modules/test-drives/test-drives.base.ts',
      'core/modules/test-drives/test-drives.controller.ts',
      'core/modules/test-drives/test-drives.module.ts',
    ]);
    expect(read('core/modules/index.ts')).toContain('export const MODULES = [TestDrivesModule];');
    const base = read('core/modules/test-drives/test-drives.base.ts');
    expect(base).toContain('export class TestDrivesServiceBase');
    expect(base).toContain("status?: 'asked' | 'done';");
    expect(base).toContain('others?: number[];');
    expect(base).toContain('stops?: {');
    const controller = read('core/modules/test-drives/test-drives.controller.ts');
    expect(controller).toContain("@Controller('api/admin/collections/test-drives')");
    expect(controller).toContain("@Permission('collection:test-drives')");
    expect(read('custom/modules/test-drives/test-drives.service.ts')).toContain(
      'export class TestDrivesService extends TestDrivesServiceBase {}',
    );
    expect((await checkModule()).checkCore(root)).toEqual([]);
    // generating keeps the project's FrescoKit: only an upgrade moves it
    const manifestFile = path.join(root, 'core/manifest.json');
    const real = readManifest(root).frescokit;
    fs.writeFileSync(manifestFile, JSON.stringify({ ...readManifest(root), frescokit: '0.1.9' }));
    await generate(root);
    expect(readManifest(root).frescokit).toBe('0.1.9');
    fs.writeFileSync(manifestFile, JSON.stringify({ ...readManifest(root), frescokit: real }));

    // the client's service is kept; the generated files follow the spec
    fs.writeFileSync(path.join(root, 'custom/modules/test-drives/test-drives.service.ts'), '// mine\n');
    fs.writeFileSync(
      path.join(root, 'custom/modules/test-drives.module.json'),
      JSON.stringify({
        ...spec,
        version: '1.1.0',
        fields: [...spec.fields, { type: 'text', name: 'plate', label: 'Plaque' }],
      }),
    );
    expect((await generate(root)).created).toEqual([]);
    expect(read('custom/modules/test-drives/test-drives.service.ts')).toBe('// mine\n');
    expect(read('core/modules/test-drives/test-drives.base.ts')).toContain('plate?: Localized<string>;');
    expect(read('core/modules/test-drives/test-drives.base.ts')).toContain('(v1.1.0)');
  });

  it('refuses to generate over a changed core', async () => {
    fs.appendFileSync(path.join(root, 'core/server.ts'), '\n// a quick fix\n');
    await expect(generate(root)).rejects.toThrow(/core\/server\.ts: changed/);
    fs.writeFileSync(path.join(root, 'core/server.ts'), read('core/server.ts').replace('\n// a quick fix\n', ''));
  });

  it('is up to date for an upgrade to the same FrescoKit, modules included', async () => {
    fs.writeFileSync(path.join(root, 'custom/modules/test-drives.module.json'), JSON.stringify(spec, null, 2));
    await generate(root);
    const plan = await planUpgrade(root);
    expect(plan.changes).toEqual([]);
    expect(plan.scaffold).toEqual([]);
  });

  it('names modules for TypeScript', () => {
    expect(pascal('test-drives')).toBe('TestDrives');
    expect(pascal('a2-b')).toBe('A2B');
  });
});

describe('an Express project', () => {
  it('has nothing to generate', async () => {
    const express = (await create(path.join(dir, 'express-client'), { from: 'starter', git: false })).root;
    expect(await generate(express)).toEqual({ backend: 'express', files: [], created: [] });
  });
});

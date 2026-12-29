/*
 * The Nest generator (DECISIONS.md D59, D60) without installing: a Nest project is created, a
 * module spec added, `generate` writes the module into core/modules and fingerprints it, the
 * client's service is written once and kept, a changed core is refused, and an upgrade generates
 * the same files. The generated project is built and run in projects.test.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { everyField } from '@craeftware/spec-tests';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkModule, readManifest } from '../src/core.js';
import { create } from '../src/create.js';
import { generate, javaPackage, pascal } from '../src/generate.js';
import { planUpgrade } from '../src/upgrade.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-generate-'));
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
    // generating keeps the project's Craeftware: only an upgrade moves it
    const manifestFile = path.join(root, 'core/manifest.json');
    const real = readManifest(root).craeftware;
    fs.writeFileSync(manifestFile, JSON.stringify({ ...readManifest(root), craeftware: '0.1.9' }));
    await generate(root);
    expect(readManifest(root).craeftware).toBe('0.1.9');
    fs.writeFileSync(manifestFile, JSON.stringify({ ...readManifest(root), craeftware: real }));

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

  it('is up to date for an upgrade to the same Craeftware, modules included', async () => {
    fs.writeFileSync(path.join(root, 'custom/modules/test-drives.module.json'), JSON.stringify(spec, null, 2));
    await generate(root);
    const plan = await planUpgrade(root);
    expect(plan.changes).toEqual([]);
    expect(plan.scaffold).toEqual([]);
  });

  it('deletes an untouched service when its module is removed (D80)', async () => {
    fs.writeFileSync(path.join(root, 'custom/modules/gone.module.json'), JSON.stringify({ ...spec, name: 'gone' }));
    await generate(root);
    expect(fs.existsSync(path.join(root, 'custom/modules/gone/gone.service.ts'))).toBe(true);
    fs.rmSync(path.join(root, 'custom/modules/gone.module.json'));
    expect((await generate(root)).retired).toEqual([{ file: 'custom/modules/gone/gone.service.ts', to: null }]);
    expect(fs.existsSync(path.join(root, 'custom/modules/gone'))).toBe(false);
  });

  it('names modules for TypeScript', () => {
    expect(pascal('test-drives')).toBe('TestDrives');
    expect(pascal('a2-b')).toBe('A2B');
  });
});

describe('an Express project', () => {
  it('has nothing to generate', async () => {
    const express = (await create(path.join(dir, 'express-client'), { from: 'starter', git: false })).root;
    expect(await generate(express)).toEqual({ backend: 'express', files: [], created: [], retired: [] });
  });
});

describe('a Spring Boot project', () => {
  let spring: string;
  const readS = (f: string) => fs.readFileSync(path.join(spring, f), 'utf8');

  beforeAll(async () => {
    spring = (
      await create(path.join(dir, 'spring-client'), {
        from: 'starter',
        stacks: { backend: 'spring', frontend: 'by-hand' },
        git: false,
      })
    ).root;
  }, 120_000);

  it('starts with the Spring core, its Maven wrapper, and a build that makes the jar', async () => {
    expect(readManifest(spring).stacks).toEqual({ backend: 'spring', frontend: 'by-hand' });
    expect(readS('core/server.ts')).toContain('prepareSpring');
    expect(readS('core/spring/pom.xml')).toContain('<artifactId>spring-client</artifactId>');
    expect(readS('core/spring/.mvn/wrapper/maven-wrapper.properties')).toContain('apache-maven-3.9');
    if (process.platform !== 'win32')
      expect(fs.statSync(path.join(spring, 'core/spring/mvnw')).mode & 0o111).toBeTruthy();
    expect(readS('.gitattributes')).toContain('core/spring/mvnw text eol=lf');
    expect(JSON.parse(readS('package.json')).scripts.build).toContain('core/build-spring.mjs');
    expect(readS('.github/workflows/craeftware.yml')).toContain('actions/setup-java');
    // the hand-off (D83), fingerprinted with the rest of the core
    expect(JSON.parse(readS('core/deploy.json'))).toMatchObject({
      name: 'spring-client',
      stack: { backend: 'spring' },
    });
    expect(readS('core/DEPLOY.md')).toContain('# Deploying spring-client');
    expect(readManifest(spring).files).toHaveProperty(['core/deploy.json']);
    expect((await checkModule()).checkCore(spring)).toEqual([]);
  });

  it('gets a module generated as Java, with the client’s service written once', async () => {
    const tricky = {
      ...spec,
      label: { fr: 'Essais "routiers" \\ C:\\temp', en: 'Test drives """', ar: 'تجارب القيادة' },
    };
    fs.writeFileSync(path.join(spring, 'custom/modules/test-drives.module.json'), JSON.stringify(tricky, null, 2));
    const r = await generate(spring);
    expect(r.created).toEqual(['custom/modules/test-drives/TestDrivesService.java']);
    expect(r.files.sort()).toEqual([
      'core/modules/test-drives/TestDrivesBase.java',
      'core/modules/test-drives/TestDrivesController.java',
    ]);
    const base = readS('core/modules/test-drives/TestDrivesBase.java');
    expect(base).toContain('package craeftware.modules.testdrives;');
    expect(base).toContain('public static final String CUSTOMER = "customer";');
    // the spec reads back as written: Java turns each \\ of the text block into one \
    const block = base.slice(base.indexOf('"""') + 3, base.lastIndexOf('"""'));
    expect(JSON.parse(block.replace(/\\\\/g, '\\'))).toEqual(tricky);
    const controller = readS('core/modules/test-drives/TestDrivesController.java');
    expect(controller).toContain('@RequestMapping("/api/admin/collections/test-drives")');
    expect(controller).toContain('import craeftware.custom.testdrives.TestDrivesService;');
    expect(readS('custom/modules/test-drives/TestDrivesService.java')).toContain(
      'public class TestDrivesService extends TestDrivesBase',
    );
    expect((await checkModule()).checkCore(spring)).toEqual([]);
    fs.writeFileSync(path.join(spring, 'custom/modules/test-drives/TestDrivesService.java'), '// mine\n');
    expect((await generate(spring)).created).toEqual([]);
    expect(readS('custom/modules/test-drives/TestDrivesService.java')).toBe('// mine\n');
    const plan = await planUpgrade(spring);
    expect(plan.changes).toEqual([]);
    expect(plan.scaffold).toEqual([]);
  });

  it('retires the service of a removed module: deleted when untouched, set aside when changed (D80)', async () => {
    const dealers = (name: string) => ({ ...spec, name, screen: { titleField: 'customer' } });
    fs.writeFileSync(path.join(spring, 'custom/modules/a.module.json'), JSON.stringify(dealers('a')));
    fs.writeFileSync(path.join(spring, 'custom/modules/b.module.json'), JSON.stringify(dealers('b')));
    await generate(spring);
    fs.appendFileSync(path.join(spring, 'custom/modules/b/BService.java'), '// my rule\n');
    fs.rmSync(path.join(spring, 'custom/modules/a.module.json'));
    fs.rmSync(path.join(spring, 'custom/modules/b.module.json'));
    const r = await generate(spring);
    expect(r.retired).toEqual([
      { file: 'custom/modules/a/AService.java', to: null },
      { file: 'custom/modules/b/BService.java', to: 'custom/modules/b/BService.java.removed' },
    ]);
    expect(fs.existsSync(path.join(spring, 'custom/modules/a'))).toBe(false);
    expect(readS('custom/modules/b/BService.java.removed')).toContain('// my rule');
    expect(fs.existsSync(path.join(spring, 'core/modules/b'))).toBe(false);
    // the modules that are still there keep their services
    expect(fs.existsSync(path.join(spring, 'custom/modules/test-drives/TestDrivesService.java'))).toBe(true);
    expect((await generate(spring)).retired).toEqual([]);
    expect((await checkModule()).checkCore(spring)).toEqual([]);
  });

  it('names Java packages that compile', () => {
    expect(javaPackage('test-drives')).toBe('testdrives');
    expect(javaPackage('new')).toBe('m_new');
  });
});

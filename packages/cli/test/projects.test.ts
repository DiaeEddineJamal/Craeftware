/*
 * Core / custom proven on two generated clients (DECISIONS.md D41): the starter and a site made
 * from the wizard's choices are generated into temporary folders outside this repository, installed from their
 * vendored engine packages, built, and started on a database. Each proves:
 * - it runs without Craeftware's monorepo (nothing resolves outside the project);
 * - the client's code in custom/ runs (a route of its own, a hook);
 * - a change to a core file fails the check and the pre-commit hook.
 *
 * Runs in the `api` vitest project, for its Postgres server. Needs network or npm's cache for the
 * engine's own dependencies (express, pg…). The Spring Boot project needs a JDK (JAVA_HOME or java
 * on the PATH) and Maven Central or Maven's cache; without a JDK it is skipped.
 */
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { builderSuite, everyField, forEditors, specSuite, type SpecTarget } from '@craeftware/spec-tests';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../api/test/helpers.js';
import { craeftwareVersion, REPO } from '../src/core.js';
import { readBrand, saveBrandAsset, writeBrand } from '../src/brand.js';
import { create } from '../src/create.js';
import type { SiteOptions } from '../src/site-template.js';
import { generate } from '../src/generate.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-projects-'));
const cleanup: (() => unknown)[] = [];
afterAll(async () => {
  for (const f of cleanup.reverse()) await f();
  fs.rmSync(dir, { recursive: true, force: true });
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });

/** Run a command in a project; a failure carries its output, to see why. */
const sh = (cmd: string, cwd: string) => {
  try {
    return execSync(cmd, { cwd, encoding: 'utf8', stdio: 'pipe', timeout: 300_000 });
  } catch (e: any) {
    e.message += `\n${String(e.stdout ?? '').slice(-3000)}\n${String(e.stderr ?? '').slice(-3000)}`;
    throw e;
  }
};

/** A JDK to build and run a Spring Boot project (D77). */
const JAVA = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
const hasJava = (() => {
  try {
    execSync(`"${JAVA}" -version`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const LOGO = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>';
const CUSTOM_ROUTES = `import { defineRoutes } from '@craeftware/api';

export default defineRoutes((r, { site }) => {
  r.get('/hello', (_req, res) => void res.json({ hello: site.name }));
});
`;
const CUSTOM_HOOKS = `import { defineHooks, HookError } from '@craeftware/api';

export default defineHooks({
  'submission.beforeSave': ({ data }) => {
    if (String(Object.values(data).join(' ')).includes('refuse-me')) throw new HookError({ fr: 'Refusé par le client.', en: 'Refused by the client.' });
  },
});
`;

// modules made for the starter (D51–D54, D61): every field type, referring to the starter's news,
// with a slot; and one editors see
const TEST_DRIVES = everyField('news');
const SLOT = `import { defineSlot } from '@craeftware/api';

export default defineSlot({
  routes: (r) => r.get('/ping', (_req, res) => void res.json({ pong: 'test-drives' })),
});
`;
const MODULES_INDEX = `import type { ModuleSlot } from '@craeftware/api';
import type { ModuleSpec } from '@craeftware/schema';
import testDrives from './test-drives.module.json' with { type: 'json' };
import dealers from './dealers.module.json' with { type: 'json' };
import testDrivesSlot from './test-drives/slot.js';

export const modules: ModuleSpec[] = [testDrives as ModuleSpec, dealers as ModuleSpec];
export const slots: { name: string; slot: ModuleSlot }[] = [{ name: 'test-drives', slot: testDrivesSlot }];
`;

async function startServer(root: string) {
  const db = await createTestDatabase();
  cleanup.push(db.drop);
  const port = await freePort();
  const admin = { email: 'owner@example.test', password: crypto.randomBytes(12).toString('base64url') };
  const child: ChildProcess = spawn(process.execPath, ['dist/core/server.js'], {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      SYSTEMROOT: process.env.SYSTEMROOT,
      ...(process.env.JAVA_HOME ? { JAVA_HOME: process.env.JAVA_HOME } : {}),
      PORT: String(port),
      DATABASE_URL: db.url,
      JWT_SECRET: crypto.randomBytes(48).toString('base64url'),
      OTP_ENABLED: 'false',
      ADMIN_EMAIL: admin.email,
      ADMIN_PASSWORD: admin.password,
      UPLOAD_DIR: path.join(root, 'uploads'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout!.on('data', (d) => (output += d));
  child.stderr!.on('data', (d) => (output += d));
  const stopped = new Promise((r) => child.once('exit', r));
  cleanup.push(async () => {
    child.kill();
    await stopped;
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`the server stopped:\n${output}`);
    try {
      if ((await fetch(`${base}/api/health`)).ok)
        return {
          base,
          admin,
          output: () => output,
          stop: async () => {
            child.kill();
            await stopped;
          },
        };
    } catch {
      /* not listening yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`the server did not start:\n${output}`);
}

const CLIENTS = [
  {
    label: 'the starter',
    from: 'starter',
    site: undefined,
    name: 'Starter',
    form: 'contact',
    backend: 'express' as const,
  },
  // a second, different client: a site made from the wizard's choices (other languages, other modules)
  {
    label: 'a site from the wizard',
    from: undefined,
    site: {
      name: 'Atlas Motors',
      locales: ['fr', 'ar'],
      defaultLocale: 'fr',
      modules: ['news', 'newsletter'],
      brand: { primary: '#1f6feb' },
      privacy: { address: '12 rue Atlas, Casablanca', email: 'privacy@atlas-motors.test' },
    } satisfies SiteOptions,
    name: 'Atlas Motors',
    form: null,
    backend: 'express' as const,
  },
  // the same modules generated as Nest code (D59, D60): the spec suite must pass the same way
  {
    label: 'the starter on Nest',
    from: 'starter',
    site: undefined,
    name: 'Starter',
    form: 'contact',
    backend: 'nest' as const,
  },
  // and as Java on Spring Boot (D72, D75), when a JDK is here
  ...(hasJava
    ? [
        {
          label: 'the starter on Spring Boot',
          from: 'starter',
          site: undefined,
          name: 'Starter',
          form: 'contact',
          backend: 'spring' as const,
        },
      ]
    : []),
];
if (!hasJava) console.warn('No JDK (JAVA_HOME or java on the PATH): the Spring Boot project is skipped.');

// the dealers module's service on Nest, overridden in custom/: the code slot works
const NEST_SERVICE = `import { BadRequestException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DealersServiceBase } from '../../../core/modules/dealers/dealers.base.js';

@Injectable()
export class DealersService extends DealersServiceBase {
  override async create(req: Request) {
    if (req.body?.name === 'refuse-me') throw new BadRequestException('refused by the client');
    return super.create(req);
  }
}
`;

// the dealers module's service on Spring Boot, overridden in custom/: the code slot works
const SPRING_SERVICE = `package craeftware.custom.dealers;

import craeftware.core.ModuleKit;
import craeftware.core.Refusal;
import craeftware.modules.dealers.DealersBase;
import java.util.Map;
import org.springframework.stereotype.Service;

@Service
public class DealersService extends DealersBase {
  public DealersService(ModuleKit kit) {
    super(kit);
  }

  @Override
  protected Map<String, Object> beforeSave(EntryEvent e) {
    if ("refuse-me".equals(text(e.data().get(Fields.NAME))))
      throw new Refusal(Map.of("fr", "Refusé par le client.", "en", "Refused by the client."), Fields.NAME);
    return e.data();
  }
}
`;

describe.each(CLIENTS)('$label, generated as a client project', ({ from, site, name, form, backend }) => {
  let root: string;
  let target: SpecTarget | undefined;
  let stopServer = async () => {};

  it('is generated outside Craeftware, installs from its vendored engine and builds', async () => {
    root = (
      await create(path.join(dir, crypto.randomBytes(4).toString('hex')), {
        from,
        site,
        stacks: { backend, frontend: 'by-hand' },
      })
    ).root;
    expect(path.relative(REPO, root).startsWith('..')).toBe(true);
    fs.writeFileSync(path.join(root, 'custom', 'routes.ts'), CUSTOM_ROUTES);
    fs.writeFileSync(path.join(root, 'custom', 'hooks.ts'), CUSTOM_HOOKS);
    // the client's identity, as the platform's Brand screen writes it: the same on every stack
    const { address } = saveBrandAsset(root, 'logo', { name: 'logo.svg', bytes: Buffer.from(LOGO) });
    writeBrand(root, { ...readBrand(root, { name }).file, logo: address, radius: 3, font: 'cairo' }, { name });
    if (from === 'starter') {
      fs.writeFileSync(path.join(root, 'custom/modules/test-drives.module.json'), JSON.stringify(TEST_DRIVES, null, 2));
      fs.writeFileSync(path.join(root, 'custom/modules/dealers.module.json'), JSON.stringify(forEditors, null, 2));
      fs.mkdirSync(path.join(root, 'custom/modules/test-drives'));
      fs.writeFileSync(path.join(root, 'custom/modules/test-drives/slot.ts'), SLOT);
      fs.writeFileSync(path.join(root, 'custom/modules/index.ts'), MODULES_INDEX);
    }
    if (backend === 'nest') {
      expect((await generate(root)).created.sort()).toEqual([
        'custom/modules/dealers/dealers.service.ts',
        'custom/modules/test-drives/test-drives.service.ts',
      ]);
      fs.writeFileSync(path.join(root, 'custom/modules/dealers/dealers.service.ts'), NEST_SERVICE);
    }
    if (backend === 'spring') {
      expect((await generate(root)).created.sort()).toEqual([
        'custom/modules/dealers/DealersService.java',
        'custom/modules/test-drives/TestDrivesService.java',
      ]);
      fs.writeFileSync(path.join(root, 'custom/modules/dealers/DealersService.java'), SPRING_SERVICE);
    }
    // two test files may install at once: npm's shared cache can make one fail, so try twice
    try {
      sh('npm install --prefer-offline --no-audit --no-fund', root);
    } catch {
      sh('npm install --prefer-offline --no-audit --no-fund', root);
    }
    // the engine comes from core/vendor, and only once
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
    const engine = Object.entries<any>(lock.packages).filter(([k]) => k.includes('node_modules/@craeftware/'));
    expect(engine.map(([k]) => k).sort()).toEqual([
      'node_modules/@craeftware/admin',
      'node_modules/@craeftware/api',
      'node_modules/@craeftware/schema',
    ]);
    for (const [, p] of engine) expect(p.resolved).toMatch(/^file:core\/vendor\/craeftware-.*\.tgz$/);
    sh('npm run build', root);
    expect(fs.existsSync(path.join(root, 'dist', 'core', 'server.js'))).toBe(true);
    if (backend === 'spring') expect(fs.existsSync(path.join(root, 'dist', 'spring', 'app.jar'))).toBe(true);
  }, 600_000);

  it('runs on a database, with the client’s own route and hook', async () => {
    const { base, admin, stop } = await startServer(root);
    stopServer = stop;
    expect(await (await fetch(`${base}/api/custom/hello`)).json()).toEqual({ hello: name });
    // the health check says what is deployed (D84), and on Spring Boot that the Java side answers
    expect(await (await fetch(`${base}/api/health`)).json()).toEqual({
      ok: true,
      db: true,
      ...(backend === 'spring' ? { modules: true } : {}),
      version: { app: '0.1.0', craeftware: craeftwareVersion() },
    });
    const login = await (
      await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(admin),
      })
    ).json();
    const schema = await (
      await fetch(`${base}/api/admin/schema`, { headers: { authorization: `Bearer ${login.token}` } })
    ).json();
    expect(schema.name).toBe(name);
    if (from === 'starter') {
      // the module's collection and its slot's route
      expect(schema.collections.map((c: any) => c.name)).toContain('test-drives');
      expect(await (await fetch(`${base}/api/custom/test-drives/ping`)).json()).toEqual({ pong: 'test-drives' });
      const editor = await fetch(`${base}/api/admin/users`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${login.token}` },
        body: JSON.stringify({ email: 'editor@example.test', password: admin.password, role: 'editor' }),
      });
      expect(editor.status).toBe(200);
      const editorLogin = await (
        await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'editor@example.test', password: admin.password }),
        })
      ).json();
      target = { base, adminToken: login.token, editorToken: editorLogin.token };
      if (backend === 'nest') {
        // the client's Nest service runs before the engine's action
        const refused = await fetch(`${base}/api/admin/collections/dealers`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${login.token}` },
          body: JSON.stringify({ name: 'refuse-me' }),
        });
        expect(refused.status).toBe(400);
        expect((await refused.json()).message).toBe('refused by the client');
      }
      if (backend === 'spring') {
        // the client's Java service refuses, in the user's language, and points at the field
        const refused = await fetch(`${base}/api/admin/collections/dealers`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'accept-language': 'fr',
            authorization: `Bearer ${login.token}`,
          },
          body: JSON.stringify({ name: 'refuse-me' }),
        });
        expect(refused.status).toBe(400);
        expect(await refused.json()).toEqual({ error: 'Refusé par le client.', field: 'name' });
      }
    }
    if (form) {
      const refused = await fetch(`${base}/api/public/submissions/${form}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'accept-language': 'en' },
        body: JSON.stringify({ email: 'a@example.test', message: 'refuse-me', consent: true }),
      });
      expect(refused.status).toBe(400);
      expect((await refused.json()).error).toBe('Refused by the client.');
    }
    // the back office is there when Craeftware's was built before generating
    if (fs.existsSync(path.join(REPO, 'packages', 'admin', 'dist', 'index.html'))) {
      const page = await fetch(`${base}/admin/`);
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain('--radius:0.1875rem');
      expect(html).toContain("--font-brand:'Cairo Variable'");
    }
    const look = await (await fetch(`${base}/api/auth/brand`)).json();
    expect(look).toMatchObject({ name, radius: 3 });
    expect(await (await fetch(base + look.logo)).text()).toBe(LOGO);
  }, 120_000);

  // the spec suite (D61), on the project as it runs: the reference for the other stacks
  if (from === 'starter')
    describe.each([TEST_DRIVES, forEditors])('the spec suite: $name', (spec) => specSuite(spec, () => target!));
  // its pages and media answer the same on every stack
  if (from === 'starter') describe('the page builder', () => builderSuite(() => target!));

  // a removed module's changed service is set aside, so the project still builds (D80)
  if (from === 'starter' && backend !== 'express')
    it('still builds after a module with a changed service is removed', async () => {
      fs.rmSync(path.join(root, 'custom/modules/dealers.module.json'));
      fs.writeFileSync(
        path.join(root, 'custom/modules/index.ts'),
        MODULES_INDEX.replace("import dealers from './dealers.module.json' with { type: 'json' };\n", '').replace(
          ', dealers as ModuleSpec',
          '',
        ),
      );
      const service =
        backend === 'nest' ? 'custom/modules/dealers/dealers.service.ts' : 'custom/modules/dealers/DealersService.java';
      expect((await generate(root)).retired).toEqual([{ file: service, to: `${service}.removed` }]);
      // the server is stopped first: Windows keeps a running app's jar locked
      await stopServer();
      sh('npm run build', root);
    }, 300_000);

  it('fails its check, and refuses a commit, when a core file is changed', () => {
    expect(sh('node core/check.mjs', root)).toContain('intact');
    fs.appendFileSync(path.join(root, 'core', 'server.ts'), '\n// a quick fix in core\n');
    let failure = '';
    try {
      sh('node core/check.mjs', root);
    } catch (e: any) {
      failure = String(e.stderr);
    }
    expect(failure).toContain('core/server.ts: changed');
    expect(failure).toContain('This file belongs to Craeftware core.');
    sh('git add -A', root);
    expect(() => sh('git -c user.email=t@example.test -c user.name=Test commit -qm "patch core"', root)).toThrow();
    expect(sh('git rev-list --all --count', root).trim()).toBe('0');
  }, 60_000);
});

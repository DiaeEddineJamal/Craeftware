/*
 * The platform's local server (DECISIONS.md D44, D45, D47): who may reach it, the project list,
 * and what it reads from a generated project (versions, git, core check, the site definition).
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkModule, create } from '@craeftware/cli';
import { createPlatform } from '../server/app.js';
import { isReadOnly } from '../server/files.js';
import { createHome } from '../server/home.js';
import { createUploads } from '../server/memory.js';
import { projectId } from '../server/projects.js';

const TOKEN = 'test-token-0123456789';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-platform-'));
let base: string;
let platform: ReturnType<typeof createPlatform>;
let server: ReturnType<ReturnType<typeof createPlatform>['listen']>;
let acme: string;

const api = (p: string, init: RequestInit & { token?: string | null } = {}) => {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (init.token !== null) headers.authorization = `Bearer ${init.token ?? TOKEN}`;
  if (init.body) headers['content-type'] = 'application/json';
  // a read may meet a kept-alive socket the server is closing (a reset, on a busy machine): once more
  const go = () => fetch(base + p, { ...init, headers });
  return (init.method ?? 'GET') === 'GET' ? go().catch(go) : go();
};
const json = async (r: Response) => ({ status: r.status, body: await r.json() });

beforeAll(async () => {
  acme = (await create(path.join(dir, 'clients', 'acme'), { from: 'starter' })).root;
  const home = createHome(path.join(dir, 'home'));
  home.update((d) => void (d.projectsDir = path.join(dir, 'new-clients')));
  platform = createPlatform({ home, token: TOKEN, libraryDir: path.join(dir, 'library') });
  server = platform.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
}, 120_000);
afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('who may reach it', () => {
  it('needs this launch’s token, given once in the address and then kept in a cookie', async () => {
    expect((await api('/api/projects', { token: null })).status).toBe(401);
    expect((await api('/api/projects', { token: 'wrong' })).status).toBe(401);
    const r = await fetch(`${base}/?token=${TOKEN}`, { redirect: 'manual' });
    expect(r.status).toBe(302);
    const cookie = r.headers.get('set-cookie')!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    const withCookie = await fetch(`${base}/api/session`, { headers: { cookie: cookie.split(';')[0]! } });
    expect(withCookie.status).toBe(200);
  });

  it('refuses other sites and other host names (DNS rebinding), even with the token', async () => {
    expect((await api('/api/session', { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    const port = new URL(base).port;
    // fetch can't set Host; node:http can, as a rebinding page's request would arrive
    const rebound = await new Promise<number>((resolve, reject) =>
      http
        .get(
          {
            host: '127.0.0.1',
            port,
            path: '/api/session',
            headers: { host: 'evil.example', authorization: `Bearer ${TOKEN}` },
          },
          (r) => {
            r.resume();
            resolve(r.statusCode!);
          },
        )
        .on('error', reject),
    );
    expect(rebound).toBe(403);
    expect((await api('/api/session', { headers: { origin: base } })).status).toBe(200);
  });

  it('refuses the pages of other servers of this computer: a browser sends them the session too (D171)', async () => {
    const cookie = `fk_platform=${TOKEN}`;
    const other = { origin: 'http://localhost:3000', cookie };
    expect((await fetch(`${base}/api/projects/upload`, { method: 'POST', headers: other })).status).toBe(403);
    const image = { 'sec-fetch-site': 'same-site', cookie };
    expect((await fetch(`${base}/api/session`, { headers: image })).status).toBe(403);
    expect((await fetch(`${base}/api/session`, { headers: { cookie } })).status).toBe(200);
  });
});

describe('the project list', () => {
  it('adds a project by its folder, and refuses one that is missing or holds the platform', async () => {
    const refused = async (path: string) =>
      (await json(await api('/api/projects', { method: 'POST', body: JSON.stringify({ path }) }))).body.error;
    expect(await refused(dir)).toBe('scratch_folder_unsafe');
    expect(await refused('')).toBe('folder_absolute');
    // a mistyped folder is not made
    expect(await refused(path.join(dir, 'no-such-folder'))).toBe('folder_missing');
    expect(fs.existsSync(path.join(dir, 'no-such-folder'))).toBe(false);
    const added = await json(await api('/api/projects', { method: 'POST', body: JSON.stringify({ path: acme }) }));
    expect(added.status).toBe(200);
    expect(added.body).toMatchObject({ id: projectId(acme), name: 'acme', found: true });
    // adding it twice keeps one
    await api('/api/projects', { method: 'POST', body: JSON.stringify({ path: acme }) });
    expect((await json(await api('/api/projects'))).body).toHaveLength(1);
  });

  it('shows versions, stacks, git state, an intact core, no upgrade, no health without an address', async () => {
    const [p] = (await json(await api('/api/projects'))).body;
    expect(p.packages['@craeftware/api']).toMatch(/^\d+\.\d+\.\d+$/);
    expect(p.stacks).toEqual({ backend: 'express', frontend: 'by-hand' });
    expect(p.git).toMatchObject({ lastCommit: null });
    expect(p.git.changes).toBeGreaterThan(0);
    expect(p.core).toEqual({ intact: true, problems: [] });
    expect(p.upgrade.available).toBe(false);
    expect(p.health).toBeNull();
    expect(p.installed).toBe(false);
  });

  it('notices a changed core, and an unreachable production address', async () => {
    const server = path.join(acme, 'core', 'server.ts');
    const keep = fs.readFileSync(server, 'utf8');
    fs.appendFileSync(server, '\n// patched\n');
    expect(
      (
        await json(
          await api(`/api/projects/${projectId(acme)}`, { method: 'PATCH', body: JSON.stringify({ url: 'nope' }) }),
        )
      ).body,
    ).toEqual({ error: 'url_invalid' });
    await api(`/api/projects/${projectId(acme)}`, {
      method: 'PATCH',
      body: JSON.stringify({ url: 'http://127.0.0.1:9' }),
    });
    const [p] = (await json(await api('/api/projects'))).body;
    expect(p.core.problems).toEqual([{ file: 'core/server.ts', problem: 'changed' }]);
    expect(p.health).toMatchObject({ url: 'http://127.0.0.1:9', ok: false });
    fs.writeFileSync(server, keep);
  });

  it('reads what is deployed from the project’s health check (D84)', async () => {
    const prod = http.createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, db: true, version: { app: '1.4.0', craeftware: '0.4.0', extra: 'x' } }));
    });
    await new Promise<void>((r) => prod.listen(0, '127.0.0.1', r));
    try {
      const url = `http://127.0.0.1:${(prod.address() as AddressInfo).port}`;
      await api(`/api/projects/${projectId(acme)}`, { method: 'PATCH', body: JSON.stringify({ url }) });
      const [p] = (await json(await api('/api/projects'))).body;
      expect(p.health).toEqual({ url, ok: true, status: 200, version: { app: '1.4.0', craeftware: '0.4.0' } });
    } finally {
      await new Promise((r) => prod.close(r));
    }
  });
});

describe('reading a project’s site definition', () => {
  it('says when the project is not installed yet', async () => {
    const p = (await json(await api(`/api/projects/${projectId(acme)}`))).body;
    expect(p.site).toMatchObject({ ok: false, reason: 'not-installed' });
    expect(p.hooks).toEqual([]);
  });

  it('reads it through the project’s own build: pages, collections, forms, languages, hooks', async () => {
    // two test files may install at once: npm's shared cache can make one fail, so try twice
    const install = () =>
      execSync('npm install --prefer-offline --no-audit --no-fund', { cwd: acme, stdio: 'ignore', timeout: 300_000 });
    try {
      install();
    } catch {
      install();
    }
    fs.writeFileSync(
      path.join(acme, 'custom', 'hooks.ts'),
      `import { defineHooks } from '@craeftware/api';\nexport default defineHooks({\n  // 'entry.afterDelete': () => {},\n  'submission.afterSave': () => {},\n});\n`,
    );
    const p = (await json(await api(`/api/projects/${projectId(acme)}`))).body;
    expect(p.site.ok).toBe(true);
    const site = p.site.site;
    expect(site.name).toBe('Starter');
    expect(site.locales.map((l: any) => l.code)).toEqual(['fr', 'en', 'ar']);
    expect(site.pages.map((x: any) => x.slug)).toContain('home');
    expect(site.collections.map((x: any) => x.name)).toContain('news');
    expect(site.forms.map((x: any) => x.type)).toContain('contact');
    expect(site.builder.blocks).toBeGreaterThan(0);
    expect(p.hooks).toEqual(['submission.afterSave']);
    // the project's own colour, for the back office credentials card (D125), from the same reading
    expect((await json(await api(`/api/projects/${projectId(acme)}/brand`))).body).toEqual({ primary: '#2563eb' });
  }, 400_000);

  it('reads its identity and menu, and saving it builds nothing (D167)', async () => {
    const read = async () => json(await api(`/api/projects/${projectId(acme)}/identity`));
    const before = (await read()).body;
    expect(before).toMatchObject({ known: true, reading: 'ok', applies: true, site: { defaultLocale: 'fr' } });
    expect(before.menu.map((m: any) => m.key)).toContain('collection:news');
    expect(before.site.pages.map((p: any) => p.slug)).toContain('home');
    const built = path.join(acme, 'dist', 'custom', 'site', 'index.js');
    const stamp = fs.statSync(built).mtimeMs;
    const save = (file: unknown, version: string) =>
      api(`/api/projects/${projectId(acme)}/identity`, { method: 'PUT', body: JSON.stringify({ file, version }) });
    // an entry the menu doesn't have is refused: now it is known
    expect((await json(await save({ menu: [{ key: 'nope' }] }, before.version))).body.problems[0].code).toBe(
      'menu_key',
    );
    const saved = await json(await save({ colors: { primary: '#0f766e' } }, before.version));
    expect(saved.status).toBe(200);
    // older than custom/brand.json now, and still not built again
    const started = Date.now();
    expect((await json(await api(`/api/projects/${projectId(acme)}`))).body.site.ok).toBe(true);
    expect((await read()).body.file).toEqual({ colors: { primary: '#0f766e' } });
    expect(fs.statSync(built).mtimeMs).toBe(stamp);
    expect(Date.now() - started).toBeLessThan(20_000);
    expect((await json(await api(`/api/projects/${projectId(acme)}/brand`))).body).toEqual({ primary: '#0f766e' });
  }, 60_000);

  it('rebuilds after a change without holding up the other requests (D129)', async () => {
    // a change in custom/ (an Apply, say) makes the next reading build the project again
    fs.appendFileSync(path.join(acme, 'custom', 'hooks.ts'), '\n// changed\n');
    const order: string[] = [];
    const project = api(`/api/projects/${projectId(acme)}`).then(async (r) => {
      order.push('project');
      return json(r);
    });
    // asked while the build runs: answered before it ends, not after
    await new Promise((r) => setTimeout(r, 300));
    const session = await api('/api/session');
    order.push('session');
    expect(session.status).toBe(200);
    // a second reading while the first builds shares it
    const again = await json(await api(`/api/projects/${projectId(acme)}`));
    expect((await project).body.site.ok).toBe(true);
    expect(again.body.site.ok).toBe(true);
    expect(order[0]).toBe('session');
  }, 400_000);

  it('takes a project off the list without touching its folder', async () => {
    expect((await api(`/api/projects/${projectId(acme)}`, { method: 'DELETE' })).status).toBe(200);
    expect((await json(await api('/api/projects'))).body).toEqual([]);
    expect(fs.existsSync(path.join(acme, 'core', 'manifest.json'))).toBe(true);
    expect((await api(`/api/projects/${projectId(acme)}`)).status).toBe(404);
  });
});

describe('a new client from the wizard', () => {
  const site = {
    name: 'Atlas Café',
    locales: ['fr', 'ar'],
    defaultLocale: 'fr',
    modules: ['contact'],
    brand: { primary: '#0f766e' },
    privacy: { address: 'Rabat', email: 'privacy@atlas.ma' },
  };

  it('generates it in the projects folder as a job, and lists it', async () => {
    const r = await json(
      await api('/api/projects/new', {
        method: 'POST',
        body: JSON.stringify({ site, frontend: 'nextjs', install: false }),
      }),
    );
    expect(r.status).toBe(200);
    expect(r.body.folder).toBe(path.join(dir, 'new-clients', 'atlas-cafe'));
    const end = await platform.jobs.wait(r.body.job);
    expect(end).toMatchObject({ type: 'done', result: { id: projectId(r.body.folder) } });
    // the job's output, as the UI follows it
    const events = await (await api(`/api/jobs/${r.body.job}/events`)).text();
    expect(events).toContain('Project created');
    expect(events).toContain('"type":"done"');
    const [p] = (await json(await api('/api/projects'))).body.filter((x: any) => x.name === 'atlas-cafe');
    expect(p.stacks).toEqual({ backend: 'express', frontend: 'nextjs' });
    expect(p.core.intact).toBe(true);
    // its colour from the wizard, read from custom/site before it is installed (D125)
    expect((await json(await api(`/api/projects/${p.id}/brand`))).body).toEqual({ primary: '#0f766e' });
  }, 120_000);

  it('refuses a folder that exists, and choices that are wrong', async () => {
    expect(
      (await json(await api('/api/projects/new', { method: 'POST', body: JSON.stringify({ site, install: false }) })))
        .body,
    ).toMatchObject({ error: 'project_same_name' });
    const bad = await json(
      await api('/api/projects/new', {
        method: 'POST',
        body: JSON.stringify({ site: { ...site, name: 'Other', privacy: { address: '', email: 'x' } } }),
      }),
    );
    expect(bad).toMatchObject({ status: 400, body: { error: 'site_invalid' } });
    expect(bad.body.problems).toContain('privacy.email: an e-mail address');
    // the identity's own problems, for each to show at its field (D167)
    const name = await json(
      await api('/api/projects/new', {
        method: 'POST',
        body: JSON.stringify({ site: { ...site, name: 'x'.repeat(81) } }),
      }),
    );
    expect(name).toMatchObject({ status: 400, body: { fields: [{ path: 'name', code: 'text' }] } });
  });
});

describe('the code tab’s files', () => {
  let id: string;
  let root: string;
  beforeAll(() => {
    root = path.join(dir, 'new-clients', 'atlas-cafe');
    id = projectId(root);
    fs.writeFileSync(path.join(root, '.env'), 'JWT_SECRET=never-shown\n');
  });
  const put = (p: string, content: string) =>
    api(`/api/projects/${id}/file`, { method: 'PUT', body: JSON.stringify({ path: p, content }) });

  it('has no read-only files in a folder without Craeftware’s manifest (D126), and keeps core read-only in a template', () => {
    const plain = fs.mkdtempSync(path.join(dir, 'plain-'));
    fs.mkdirSync(path.join(plain, 'core'));
    fs.writeFileSync(path.join(plain, 'core', 'x.ts'), '');
    expect(isReadOnly(plain, 'core/x.ts')).toBe(false);
    expect(isReadOnly(plain, 'core')).toBe(false);
    expect(isReadOnly(root, 'core/x.ts')).toBe(true);
  });

  it('lists the project’s files, core and fingerprinted ones marked read-only, never .env or node_modules', async () => {
    const files = (await json(await api(`/api/projects/${id}/files`))).body as { path: string; readOnly: boolean }[];
    const get = (p: string) => files.find((f) => f.path === p);
    expect(get('core/server.ts')?.readOnly).toBe(true);
    expect(get('CLAUDE.md')?.readOnly).toBe(true);
    expect(get('.githooks/pre-commit')?.readOnly).toBe(true);
    expect(get('custom/hooks.ts')?.readOnly).toBe(false);
    expect(get('package.json')?.readOnly).toBe(false);
    expect(files.some((f) => f.path === '.env' || f.path.startsWith('.git/') || f.path.includes('node_modules'))).toBe(
      false,
    );
  });

  it('reads a file, and refuses .env and paths that leave the project', async () => {
    const r = (await json(await api(`/api/projects/${id}/file?path=custom/hooks.ts`))).body;
    expect(r).toMatchObject({ path: 'custom/hooks.ts', readOnly: false, binary: false });
    expect(r.content).toContain('defineHooks');
    expect((await api(`/api/projects/${id}/file?path=.env`)).status).toBe(404);
    expect((await json(await api(`/api/projects/${id}/file?path=../../home/platform.json`))).body).toEqual({
      error: 'path_outside',
    });
  });

  it('saves the client’s files, never core or the fingerprinted ones', async () => {
    expect((await put('custom/hooks.ts', '// the client’s own\n')).status).toBe(200);
    expect(fs.readFileSync(path.join(root, 'custom/hooks.ts'), 'utf8')).toBe('// the client’s own\n');
    expect((await put('custom/lib/crm.ts', 'export {};\n')).status).toBe(200);
    expect((await json(await put('core/server.ts', '// patched'))).body).toEqual({ error: 'file_core' });
    expect((await json(await put('CLAUDE.md', 'no rules'))).body).toEqual({ error: 'file_core' });
    expect((await json(await put('core/extra.ts', ''))).body).toEqual({ error: 'file_core' });
    expect((await json(await put('scripts/new.sh', ''))).body).toEqual({ error: 'file_new_outside_custom' });
    expect((await json(await put('../escape.txt', 'x'))).body).toEqual({ error: 'path_outside' });
    expect((await json(await put('.env', 'x'))).body).toEqual({ error: 'file_forbidden' });
    expect(fs.existsSync(path.join(dir, 'new-clients', 'escape.txt'))).toBe(false);
    const p = (await json(await api('/api/projects'))).body.find((x: any) => x.id === id);
    expect(p.core.intact).toBe(true);
  });
});

describe('the upgrades view', () => {
  let id: string;
  let root: string;
  beforeAll(() => {
    root = path.join(dir, 'new-clients', 'atlas-cafe');
    id = projectId(root);
  });
  const manifestFile = () => path.join(root, 'core', 'manifest.json');

  it('has nothing to do on a project made by this Craeftware', async () => {
    const plan = (await json(await api(`/api/projects/${id}/upgrade`))).body;
    expect(plan.changes).toEqual([]);
    expect(plan.notes).toEqual([]);
  }, 120_000);

  it('shows what an older core would get: the files, the diff', async () => {
    const { fingerprint } = await import('@craeftware/cli').then((m) => m.checkModule());
    fs.appendFileSync(path.join(root, 'core', 'server.ts'), '\n// an older core\n');
    const m = JSON.parse(fs.readFileSync(manifestFile(), 'utf8'));
    m.files['core/server.ts'] = fingerprint(path.join(root, 'core', 'server.ts'));
    fs.writeFileSync(manifestFile(), JSON.stringify(m, null, 2));
    const plan = (await json(await api(`/api/projects/${id}/upgrade`))).body;
    expect(plan.changes).toEqual([{ file: 'core/server.ts', kind: 'changed' }]);
    expect(plan.diff).toContain('-// an older core');
  }, 120_000);

  it('refuses while the core has local changes', async () => {
    fs.appendFileSync(path.join(root, 'core', 'Dockerfile'), '\n# patched here\n');
    const r = await json(await api(`/api/projects/${id}/upgrade`));
    expect(r).toMatchObject({ status: 409, body: { error: 'core_changed' } });
    expect(r.body.detail).toContain('core/Dockerfile: changed');
    fs.writeFileSync(
      path.join(root, 'core', 'Dockerfile'),
      fs.readFileSync(path.join(root, 'core', 'Dockerfile'), 'utf8').replace('\n# patched here\n', ''),
    );
  }, 120_000);

  it('applies it as a job, and lists the project’s upgrades from git', async () => {
    const git = (cmd: string) =>
      execSync(`git -c user.email=t@example.test -c user.name=Test ${cmd}`, { cwd: root, stdio: 'ignore' });
    git('add -A');
    git('commit -qm "first version" --no-verify');
    const r = (
      await json(await api(`/api/projects/${id}/upgrade`, { method: 'POST', body: JSON.stringify({ install: false }) }))
    ).body;
    const end = await platform.jobs.wait(r.job);
    expect(end).toMatchObject({ type: 'done', result: { changes: 1 } });
    expect(fs.readFileSync(path.join(root, 'core', 'server.ts'), 'utf8')).not.toContain('an older core');
    git('add -A');
    git('commit -qm "Craeftware upgrade" --no-verify');
    const history = (await json(await api(`/api/projects/${id}/history`))).body;
    expect(history.map((h: any) => h.subject)).toEqual(['Craeftware upgrade', 'first version']);
    expect(history[0].craeftware).toMatch(/^\d+\.\d+\.\d+$/);
    expect(history[0].packages['@craeftware/api']).toMatch(/^\d+\.\d+\.\d+$/);
  }, 120_000);
});

describe('the module builder', () => {
  let id: string;
  let root: string;
  beforeAll(() => {
    root = path.join(dir, 'new-clients', 'atlas-cafe');
    id = projectId(root);
  });
  const spec = (fields: any[]) => ({
    label: { fr: 'Essais' },
    singular: { fr: 'Essai' },
    fields,
    screen: { titleField: 'customer' },
    access: { editors: false },
  });
  const save = (name: string, body: unknown) =>
    api(`/api/projects/${id}/modules/${name}`, { method: 'PUT', body: JSON.stringify(body) });
  const customer = { type: 'text', name: 'customer', label: 'Client' };
  const day = { type: 'date', name: 'day', label: 'Date' };

  it('saves a module with its code slot, and lists both for the core server', async () => {
    const r = await json(await save('test-drives', { spec: spec([customer]), slot: true }));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ spec: { name: 'test-drives', version: '1.0.0', spec: 1 }, slot: true });
    expect(fs.existsSync(path.join(root, 'custom/modules/test-drives.module.json'))).toBe(true);
    expect(fs.readFileSync(path.join(root, 'custom/modules/test-drives/slot.ts'), 'utf8')).toContain('defineSlot');
    const index = fs.readFileSync(path.join(root, 'custom/modules/index.ts'), 'utf8');
    expect(index).toContain("import testDrivesSpec from './test-drives.module.json' with { type: 'json' };");
    expect(index).toContain("{ name: 'test-drives', slot: testDrivesSlot }");
    expect((await json(await api(`/api/projects/${id}/modules`))).body).toHaveLength(1);
  });

  it('versions a module by what changed', async () => {
    expect((await json(await save('test-drives', { spec: spec([customer]) }))).body.spec.version).toBe('1.0.0');
    expect(
      (await json(await save('test-drives', { spec: { ...spec([customer]), label: { fr: 'Essais auto' } } }))).body.spec
        .version,
    ).toBe('1.0.1');
    expect((await json(await save('test-drives', { spec: spec([customer, day]) }))).body.spec.version).toBe('1.1.0');
    expect((await json(await save('test-drives', { spec: spec([customer]) }))).body.spec.version).toBe('2.0.0');
  });

  it('refuses a module that is wrong, saying why', async () => {
    const r = await json(await save('bad', { spec: { ...spec([customer]), screen: { titleField: 'nope' } } }));
    expect(r).toMatchObject({ status: 400, body: { error: 'module_invalid' } });
    expect(r.body.problems).toContain('module "bad": the title is one of its text fields');
    expect((await json(await save('Bad Name', { spec: spec([customer]) }))).body.error).toBe('module_invalid');
  });

  it('promotes a module to Craeftware, and adds a shared one to a project', async () => {
    const p = await json(await api(`/api/projects/${id}/modules/test-drives/promote`, { method: 'POST' }));
    expect(p.status).toBe(200);
    expect(fs.existsSync(path.join(dir, 'library/test-drives/module.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'library/test-drives/slot.ts'))).toBe(true);
    expect(
      (await json(await api(`/api/projects/${id}/modules/test-drives/promote`, { method: 'POST' }))).body.error,
    ).toBe('module_shared_exists');
    expect((await json(await api('/api/library'))).body.map((m: any) => m.spec.name)).toEqual(['test-drives']);
    // the project already has it; another copy is refused
    expect(
      (
        await json(
          await api(`/api/projects/${id}/modules/from-library`, {
            method: 'POST',
            body: JSON.stringify({ name: 'test-drives' }),
          }),
        )
      ).body.error,
    ).toBe('module_exists');
  });

  it('takes a module out, keeping its slot’s code', async () => {
    const r = await json(await api(`/api/projects/${id}/modules/test-drives`, { method: 'DELETE' }));
    expect(r.body).toEqual({ slotKept: true, retired: [] });
    expect(fs.existsSync(path.join(root, 'custom/modules/test-drives.module.json'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'custom/modules/test-drives/slot.ts'))).toBe(true);
    expect(fs.readFileSync(path.join(root, 'custom/modules/index.ts'), 'utf8')).toContain(
      'export const modules: ModuleSpec[] = [];',
    );
    // now it can come back from Craeftware, marked as shared
    const added = await json(
      await api(`/api/projects/${id}/modules/from-library`, {
        method: 'POST',
        body: JSON.stringify({ name: 'test-drives' }),
      }),
    );
    expect(added.body.spec.shared).toEqual({ name: 'test-drives', version: '2.0.0' });
  });
});

describe('the module builder on a Nest project', () => {
  it('generates the module’s Nest code after each change, and keeps the core intact', async () => {
    const nest = (
      await create(path.join(dir, 'clients', 'nest-client'), {
        from: 'starter',
        stacks: { backend: 'nest', frontend: 'by-hand' },
        git: false,
      })
    ).root;
    const id = (await json(await api('/api/projects', { method: 'POST', body: JSON.stringify({ path: nest }) }))).body
      .id;
    const spec = {
      label: { fr: 'Concessionnaires' },
      singular: { fr: 'Concessionnaire' },
      fields: [{ type: 'text', name: 'name', label: 'Nom' }],
      screen: { titleField: 'name' },
      access: { editors: true },
    };
    const saved = await api(`/api/projects/${id}/modules/dealers`, { method: 'PUT', body: JSON.stringify({ spec }) });
    expect(saved.status).toBe(200);
    const index = fs.readFileSync(path.join(nest, 'core/modules/index.ts'), 'utf8');
    expect(index).toContain('export const MODULES = [DealersModule];');
    expect(fs.existsSync(path.join(nest, 'custom/modules/dealers/dealers.service.ts'))).toBe(true);
    const { checkCore } = await checkModule();
    expect(checkCore(nest)).toEqual([]);
    await api(`/api/projects/${id}/modules/dealers`, { method: 'DELETE' });
    expect(fs.readFileSync(path.join(nest, 'core/modules/index.ts'), 'utf8')).toContain('export const MODULES = [];');
    expect(checkCore(nest)).toEqual([]);
  });
});

describe('the module builder on a Spring Boot project', () => {
  it('generates the module’s Java code after each change, and keeps the core intact', async () => {
    const spring = (
      await create(path.join(dir, 'clients', 'spring-client'), {
        from: 'starter',
        stacks: { backend: 'spring', frontend: 'by-hand' },
        git: false,
      })
    ).root;
    const id = (await json(await api('/api/projects', { method: 'POST', body: JSON.stringify({ path: spring }) }))).body
      .id;
    const spec = {
      label: { fr: 'Concessionnaires' },
      singular: { fr: 'Concessionnaire' },
      fields: [{ type: 'text', name: 'name', label: 'Nom' }],
      screen: { titleField: 'name' },
      access: { editors: true },
    };
    const saved = await api(`/api/projects/${id}/modules/dealers`, { method: 'PUT', body: JSON.stringify({ spec }) });
    expect(saved.status).toBe(200);
    expect(fs.existsSync(path.join(spring, 'core/modules/dealers/DealersController.java'))).toBe(true);
    expect(fs.existsSync(path.join(spring, 'custom/modules/dealers/DealersService.java'))).toBe(true);
    const { checkCore } = await checkModule();
    expect(checkCore(spring)).toEqual([]);
    const removed = await json(await api(`/api/projects/${id}/modules/dealers`, { method: 'DELETE' }));
    expect(fs.existsSync(path.join(spring, 'core/modules/dealers'))).toBe(false);
    // the service was never changed: it goes with the module, so the project still builds (D80)
    expect(removed.body.retired).toEqual([{ file: 'custom/modules/dealers/DealersService.java', to: null }]);
    expect(fs.existsSync(path.join(spring, 'custom/modules/dealers/DealersService.java'))).toBe(false);
    expect(checkCore(spring)).toEqual([]);
  });
});

describe('projects from scratch (D126)', () => {
  const scratchApi = (body: object) => api('/api/projects/scratch', { method: 'POST', body: JSON.stringify(body) });
  const home = () => createHome(path.join(dir, 'home'));
  let id: string;
  let folder: string;

  it('makes a new folder in the projects folder, a git repository, and refuses the same name twice', async () => {
    const r = await json(await scratchApi({ name: 'Side Project' }));
    expect(r.status).toBe(200);
    folder = fs.realpathSync.native(path.join(dir, 'new-clients', 'side-project'));
    expect(r.body).toMatchObject({ kind: 'scratch', found: true, name: 'Side Project', path: folder });
    expect(fs.existsSync(path.join(folder, '.git'))).toBe(true);
    id = r.body.id;
    expect(id).toBe(projectId(folder));
    fs.writeFileSync(path.join(folder, 'README.md'), '# side\n');
    expect((await json(await scratchApi({ name: 'Side Project' }))).body).toMatchObject({ error: 'folder_exists' });
  });

  it('keeps an Arabic name’s own letters for its folder, so two Arabic names are two folders', async () => {
    const a = await json(await scratchApi({ name: 'مقهى الأطلس' }));
    expect(a.status).toBe(200);
    expect(a.body.path).toBe(fs.realpathSync.native(path.join(dir, 'new-clients', 'مقهى-الأطلس')));
    const b = await json(await scratchApi({ name: 'مطبخ' }));
    expect(b.status).toBe(200);
    expect(b.body.path).toBe(fs.realpathSync.native(path.join(dir, 'new-clients', 'مطبخ')));
  });

  it('names the new folder as the form’s hint does, even with a slash or dots in the name', async () => {
    const r = await json(await scratchApi({ name: 'Q3 / Q4 report' }));
    expect(r.status).toBe(200);
    expect(r.body.path).toBe(fs.realpathSync.native(path.join(dir, 'new-clients', 'q3-q4-report')));
    const dots = await json(await scratchApi({ name: '..' }));
    expect(dots.body.path).toBe(fs.realpathSync.native(path.join(dir, 'new-clients', 'project')));
  });

  it('uses an existing folder as it is, without making it a git repository', async () => {
    const existing = path.join(dir, 'existing-repo');
    fs.mkdirSync(existing);
    fs.writeFileSync(path.join(existing, 'main.py'), 'print(1)\n');
    const r = await json(await scratchApi({ name: 'Existing', path: existing }));
    expect(r.status).toBe(200);
    expect(fs.readdirSync(existing)).toEqual(['main.py']);
    expect(fs.readFileSync(path.join(existing, 'main.py'), 'utf8')).toBe('print(1)\n');
    // a missing folder given by its path is made, without git
    const missing = path.join(dir, 'made', 'here');
    expect((await scratchApi({ name: 'Made', path: missing })).status).toBe(200);
    expect(fs.readdirSync(missing)).toEqual([]);
  });

  it('imports a project without the template’s fingerprint for Sinopis, its files untouched (D178)', async () => {
    const mine = path.join(dir, 'My App');
    fs.mkdirSync(path.join(mine, 'core'), { recursive: true });
    fs.writeFileSync(path.join(mine, 'core', 'index.js'), 'run()\n');
    const add = () => api('/api/projects', { method: 'POST', body: JSON.stringify({ path: mine }) });
    const r = await json(await add());
    expect(r.body).toMatchObject({ kind: 'scratch', name: 'My App', found: true });
    expect(fs.readdirSync(mine)).toEqual(['core']);
    expect(fs.readdirSync(path.join(mine, 'core'))).toEqual(['index.js']);
    expect((await json(await add())).body.error).toBe('project_exists');
    await api(`/api/projects/${r.body.id}`, { method: 'DELETE' });
  });

  it('refuses wrong names and folders', async () => {
    const error = async (body: object) => (await json(await scratchApi(body))).body.error;
    expect(await error({ name: '' })).toBe('scratch_name');
    expect(await error({ name: '   ' })).toBe('scratch_name');
    expect(await error({ name: 'x'.repeat(81) })).toBe('scratch_name');
    expect(await error({ name: 'a\u0007b' })).toBe('scratch_name');
    expect(await error({ name: 'Rel', path: 'relative/folder' })).toBe('folder_absolute');
    const file = path.join(dir, 'a-file.txt');
    fs.writeFileSync(file, 'x');
    expect(await error({ name: 'File', path: file })).toBe('scratch_not_folder');
    expect(await error({ name: 'Projects', path: path.join(dir, 'new-clients') })).toBe('scratch_folder_unsafe');
    expect(await error({ name: 'Home', path: os.homedir() })).toBe('scratch_folder_unsafe');
    expect(await error({ name: 'Root', path: path.parse(dir).root })).toBe('scratch_folder_unsafe');
    expect(await error({ name: 'Platform', path: path.join(dir, 'home') })).toBe('scratch_folder_unsafe');
    expect(await error({ name: 'Inside', path: path.join(dir, 'home', 'conversations') })).toBe(
      'scratch_folder_unsafe',
    );
    expect(await error({ name: 'Template', path: path.join(dir, 'new-clients', 'atlas-cafe') })).toBe(
      'scratch_is_template',
    );
    // a folder holding the projects folder, or inside a template project, is refused too
    expect(await error({ name: 'Parent', path: path.dirname(path.join(dir, 'new-clients')) })).toBe(
      'scratch_folder_unsafe',
    );
    const template = path.join(dir, 'new-clients', 'atlas-cafe');
    expect(await error({ name: 'Core', path: path.join(template, 'core') })).toBe('scratch_folder_unsafe');
    expect(await error({ name: 'Deep', path: path.join(template, 'custom', 'not-yet') })).toBe('scratch_folder_unsafe');
    expect(fs.existsSync(path.join(template, 'custom', 'not-yet'))).toBe(false);
    expect(await error({ name: 'Again', path: folder })).toBe('project_exists');
    // the same folder spelt in another letter case is the same folder on Windows
    if (process.platform === 'win32')
      expect(await error({ name: 'Again', path: folder.toUpperCase() })).toBe('project_exists');
  });

  it('lists it as a project from scratch, and an older entry without a kind as a template', async () => {
    const list = (await json(await api('/api/projects'))).body as any[];
    expect(list.find((p) => p.id === id)).toMatchObject({
      kind: 'scratch',
      found: true,
      craeftware: null,
      upgrade: { available: false },
      core: { intact: true },
      health: null,
    });
    expect(list.find((p) => p.name === 'atlas-cafe')).toMatchObject({ kind: 'template' });
    const one = (await json(await api(`/api/projects/${id}`))).body;
    expect(one).toMatchObject({ kind: 'scratch', site: null, hooks: [] });
    expect(one.git).not.toBeNull();
  });

  it('refuses every template-only route with template_only', async () => {
    const routes: [string, string][] = [
      ['GET', 'run'],
      ['POST', 'run'],
      ['POST', 'run/stop'],
      ['GET', 'brand'],
      ['GET', 'export'],
      ['GET', 'upgrade'],
      ['POST', 'upgrade'],
      ['GET', 'history'],
      ['GET', 'modules'],
      ['GET', 'modules/included'],
      ['PUT', 'modules/news'],
      ['DELETE', 'modules/news'],
      ['POST', 'modules/news/promote'],
      ['POST', 'modules/from-library'],
      ['GET', 'database'],
      ['PUT', 'database'],
      ['GET', 'identity'],
      ['PUT', 'identity'],
      ['POST', 'identity/assets/logo'],
      ['GET', 'identity/assets/logo.png'],
      ['POST', 'install'],
    ];
    for (const [method, route] of routes) {
      const r = await json(
        await api(`/api/projects/${id}/${route}`, { method, ...(method === 'GET' ? {} : { body: '{}' }) }),
      );
      expect([method, route, r.status, r.body.error]).toEqual([method, route, 409, 'template_only']);
    }
  });

  it('opens Forge’s routes to it', async () => {
    for (const route of ['atelier/context', 'conversations', 'ai/skills'])
      expect([route, (await api(`/api/projects/${id}/${route}`)).status]).toEqual([route, 200]);
    const term = await json(await api(`/api/projects/${id}/terminals`, { method: 'POST', body: '{}' }));
    expect(term.status).toBe(200);
    platform.terminals.closeAll();
  });

  it('saves an AI image into assets/ at its root', async () => {
    const png = path.join(dir, 'made.png');
    fs.writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const img = createUploads(path.join(dir, 'home')).keep(id, png);
    const r = await json(await api(`/api/projects/${id}/atelier/images/${img}/save`, { method: 'POST' }));
    expect(r).toMatchObject({ status: 200, body: { path: 'assets/made.png' } });
    expect(fs.existsSync(path.join(folder, 'assets', 'made.png'))).toBe(true);
  });

  it('shows a folder that went as missing, without failing', async () => {
    const gone = fs.realpathSync.native(path.join(dir, 'made', 'here'));
    fs.rmSync(gone, { recursive: true });
    const list = (await json(await api('/api/projects'))).body as any[];
    expect(list.find((p) => p.path === gone)).toMatchObject({ kind: 'scratch', found: false });
    expect((await json(await api(`/api/projects/${projectId(gone)}/conversations`))).body).toEqual({
      error: 'project_missing',
    });
  });

  it('still reads a template project’s database when its folder went', async () => {
    const away = path.join(dir, 'gone-template');
    home().update((d) => void d.projects.push({ path: away, database: { kind: 'local' } }));
    const r = await json(await api(`/api/projects/${projectId(away)}/database`));
    expect(r).toMatchObject({ status: 200, body: { kind: 'local' } });
  });
});

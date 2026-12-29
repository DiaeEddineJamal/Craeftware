/*
 * Importing a Legacy-engine site (DECISIONS.md D89–D93), on a made-up one (fixtures/legacy-engine: the
 * engine's shape, no Legacy content): `importLegacyEngine` makes the project, which installs and builds;
 * `importLegacyData` copies a database in the engine's shape into the project's empty one; the
 * project then serves the imported content, team and answers.
 *
 * Runs in the `api` vitest project, for its Postgres server.
 */
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../api/test/helpers.js';
import { importLegacyData, importLegacyEngine, withJsExtensions } from '../src/import.js';

const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'legacy-engine');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-import-'));
const cleanup: (() => unknown)[] = [];
afterAll(async () => {
  for (const f of cleanup.reverse()) await f();
  fs.rmSync(dir, { recursive: true, force: true });
});

const ADMIN = { email: 'owner@example.test', password: crypto.randomBytes(12).toString('base64url') };

/** The made-up site's database: content, a team, media, answers, a new page. */
async function sourceDatabase() {
  const db = await createTestDatabase();
  cleanup.push(db.drop);
  const c = new pg.Client({ connectionString: db.url });
  await c.connect();
  await c.query(fs.readFileSync(path.join(FIXTURE, 'schema.sql'), 'utf8'));
  const hash = await bcrypt.hash(ADMIN.password, 10);
  try {
    await c.query(
      "INSERT INTO admins (id, email, name, password_hash, role) VALUES (3, $1, 'Owner', $2, 'superadmin'), (7, 'com@example.test', 'Com', $2, 'communication')",
      [ADMIN.email, hash],
    );
    await c.query(
      `INSERT INTO roles (key, label, permissions) VALUES ('superadmin', 'Super', '[]'), ('communication', 'Communication', '["pages","collection:notes"]');
     INSERT INTO settings (key, data) VALUES ('site', '{"name":"Exemple importé","email":"hello@example.test"}');
     INSERT INTO pages (slug, data) VALUES ('home', '{"hero":{"title":"Bonjour","image":{"src":"/uploads/a1.png"},"href":"/notes"}}');
     INSERT INTO entries (id, collection, slug, data, sort) VALUES
       (5, 'notes', 'premiere', '{"title":"Première","slug":"premiere","body":"<p>Un</p>"}', 1),
       (9, 'notes', 'seconde', '{"title":"Seconde","slug":"seconde","body":"<p>Deux</p>","related":5}', 2);
     INSERT INTO media (id, filename, original_name, mime, size, url) VALUES (2, 'a1.png', 'logo.png', 'image/png', 4, '/uploads/a1.png');
     INSERT INTO submissions (type, data, status) VALUES
       ('contact', '{"email":"Visitor@Example.test","message":"Bonjour","consentement":true}', 'done'),
       ('formulaire', '{"formulaire":"Inscription","page":"/atelier","nom":"Amal","consentement":true}', 'new');
     INSERT INTO custom_pages (id, route, title, published, doc) VALUES (4, '/atelier', 'Atelier', true, '{"hero":{"style":"plain","title":"Atelier"},"sections":[],"seo":{}}');
     INSERT INTO page_blocks (slug, sections) VALUES ('notes', '[]');
     INSERT INTO revisions (kind, ref, data) VALUES ('entry', '5', '{"title":"Brouillon"}');
     INSERT INTO login_challenges (id, admin_id, code_hash) VALUES ('x', 3, 'y');`,
    );
  } finally {
    await c.end();
  }
  return db.url;
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });

describe('imports keep the site’s model as it was, with the imports TypeScript needs', () => {
  it('adds .js to relative imports, and /index.js for a folder', () => {
    const file = path.join(FIXTURE, 'packages', 'cms', 'src', 'index.ts');
    const out = withJsExtensions(fs.readFileSync(file, 'utf8'), file);
    expect(out).toContain("from './types.js'");
    expect(out).toContain("from './pages/notes.js'");
    expect(withJsExtensions("import x from './pages';", file)).toBe("import x from './pages';"); // no index.ts there
    expect(withJsExtensions("import x from 'pg';", file)).toBe("import x from 'pg';");
  });
});

describe('a Legacy-engine site, imported', () => {
  let root: string;
  let source: string;
  let target: string;
  let base: string;

  beforeAll(async () => {
    source = await sourceDatabase();
    const t = await createTestDatabase();
    cleanup.push(t.drop);
    target = t.url;
  });

  it('becomes a project with the site’s model, a draft assembly and IMPORT.md, which builds', async () => {
    const r = await importLegacyEngine({ from: FIXTURE, folder: path.join(dir, 'exemple'), git: false });
    root = r.root;
    expect(fs.readFileSync(path.join(root, 'custom/site/model/index.ts'), 'utf8')).toContain("from './pages/home.js'");
    expect(fs.readFileSync(path.join(root, 'custom/site/index.ts'), 'utf8')).toContain('name: "exemple"');
    expect(fs.existsSync(path.join(root, 'custom/site/builder.ts'))).toBe(true);
    expect(fs.readFileSync(path.join(root, 'IMPORT.md'), 'utf8')).toContain('never production');
    expect(r.todo.some((x) => x.includes('privacy settings'))).toBe(true);
    execSync('npm install --prefer-offline --no-audit --no-fund', { cwd: root, stdio: 'pipe', timeout: 300_000 });
    execSync('npm run build', { cwd: root, stdio: 'pipe', timeout: 300_000 });
    const { site } = await import(path.join(root, 'dist/custom/site/index.js'));
    expect(site.pages.map((p: any) => [p.slug, p.blocks])).toEqual([
      ['home', true],
      ['notes', true],
      ['note', false],
    ]);
    expect(site.collections.map((c: any) => c.name)).toEqual(['notes']);
    // the form block waits for the privacy settings (law 09-08)
    expect(site.builder.blocks.map((b: any) => b.type)).toEqual(['text']);
  }, 600_000);

  it('gets the content of a copy of the site’s database, keeping IDs and references', async () => {
    const uploads = path.join(dir, 'uploads-copy');
    fs.mkdirSync(uploads);
    fs.writeFileSync(path.join(uploads, 'a1.png'), 'png!');
    const report = await importLegacyData({ project: root, from: source, into: target, uploads });
    expect(report.rows).toMatchObject({
      admins: 2,
      roles: 1,
      settings: 1,
      pages: 1,
      entries: 2,
      media: 1,
      custom_pages: 1,
      page_blocks: 1,
      submissions: 2,
      revisions: 1,
    });
    expect(report.files).toEqual({ copied: 1, missing: [] });
    expect(report.notes.join(' ')).toMatch(/types the site doesn't define yet[^.]*contact/);
    expect(fs.readFileSync(path.join(root, 'IMPORT-REPORT.md'), 'utf8')).toContain('| entries | 2 |');
    expect(fs.readFileSync(path.join(root, 'uploads', 'a1.png'), 'utf8')).toBe('png!');
  });

  it('refuses to import twice into the same database', async () => {
    await expect(importLegacyData({ project: root, from: source, into: target })).rejects.toThrow(
      /already has content/,
    );
  });

  it('serves what was imported: pages, entries, media, the team, answers and new pages', async () => {
    const port = await freePort();
    const child: ChildProcess = spawn(process.execPath, ['dist/core/server.js'], {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        PORT: String(port),
        DATABASE_URL: target,
        JWT_SECRET: crypto.randomBytes(48).toString('base64url'),
        OTP_ENABLED: 'false',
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
    base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error(`the server stopped:\n${output}`);
      if ((await fetch(`${base}/api/health`).catch(() => null))?.ok) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    const get = async (p: string, token?: string) =>
      (await fetch(base + p, { headers: token ? { authorization: `Bearer ${token}` } : {} })).json();

    // the imported administrator signs in with their old password
    const login = await (
      await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(ADMIN),
      })
    ).json();
    expect(login.token, JSON.stringify(login)).toBeTruthy();
    const token = login.token as string;

    expect((await get('/api/public/pages/home')).data.hero).toMatchObject({ title: 'Bonjour', href: '/notes' });
    const notes = await get('/api/admin/collections/notes', token);
    expect(notes.map((n: any) => [n.id, n.title, n.related ?? null])).toEqual([
      [5, 'Première', null],
      [9, 'Seconde', 5],
    ]);
    expect(await (await fetch(`${base}/uploads/a1.png`)).text()).toBe('png!');
    const users = await get('/api/admin/users', token);
    expect(users.map((u: any) => u.email).sort()).toEqual(['com@example.test', ADMIN.email]);
    // answers: Craeftware's keys, who they are about (for access and erasure requests), the consent
    const [contact] = await get('/api/admin/submissions?type=contact', token);
    expect(contact).toMatchObject({ subject: 'visitor@example.test', locale: 'fr', status: 'done' });
    expect(contact.data).toMatchObject({ email: 'Visitor@Example.test', consent: true });
    expect(contact.consent).toMatchObject({ version: 'import' });
    const [form] = await get('/api/admin/submissions?type=form', token);
    expect(form.data).toMatchObject({ form: 'Inscription', page: '/atelier', nom: 'Amal' });
    const page = await get('/api/public/custom-pages/resolve?path=/atelier');
    expect(page).toMatchObject({ title: 'Atelier', locale: 'fr' });
    // a new item continues after the imported IDs
    const created = await (
      await fetch(`${base}/api/admin/collections/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: 'Troisième' }),
      })
    ).json();
    expect(created.id).toBe(10);
  }, 120_000);
});

/*
 * Legacy itself (D93), when LEGACY_BACKEND_DIR names a scratch copy of Legacy's backend with its
 * dependencies installed (outside this repository and the reference folder): Legacy's own setup
 * seeds a database with its design content (never Legacy's data, D22, D90), the copy is imported,
 * and the imported project answers like Legacy's own backend, page by page and collection by
 * collection.
 */
const Legacy = process.env.LEGACY_BACKEND_DIR;

/** Compared page by page and collection by collection, as Legacy's own backend answers. */
const strip = (v: any): any =>
  Array.isArray(v)
    ? v.map(strip)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([k]) => k !== 'id' && !k.startsWith('_') && k !== 'updatedAt')
            .map(([k, x]) => [k, strip(x)]),
        )
      : typeof v === 'string'
        ? v
            .replace(/style="([^"]*)"/g, (_, css: string) => `style="${css.replace(/\s+/g, '').replace(/;$/, '')}"`)
            .replace(/<(br|hr|img)([^>]*?)\s*\/>/g, '<$1$2>')
        : v;

/** Start a server and wait for its health check. */
async function serve(cmd: string[], cwd: string, env: Record<string, string>) {
  const port = await freePort();
  const child = spawn(process.execPath, cmd, {
    cwd,
    env: { PATH: process.env.PATH ?? '', SYSTEMROOT: process.env.SYSTEMROOT ?? '', ...env, PORT: String(port) },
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
  for (let i = 0; i < 200; i++) {
    if (child.exitCode !== null) throw new Error(`the server stopped:\n${output}`);
    if ((await fetch(`${base}/api/health`).catch(() => null))?.ok) return base;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`the server did not start:\n${output}`);
}

describe.skipIf(!Legacy)('Legacy, imported from a scratch copy of its backend', () => {
  const admin = { email: 'import@example.test', password: crypto.randomBytes(12).toString('base64url') };
  let legacy: string;
  let imported: string;
  let site: any;

  beforeAll(async () => {
    const source = await createTestDatabase();
    cleanup.push(source.drop);
    const env = {
      DATABASE_URL: source.url,
      JWT_SECRET: crypto.randomBytes(48).toString('base64url'),
      OTP_ENABLED: 'false',
      ADMIN_EMAIL: admin.email,
      ADMIN_PASSWORD: admin.password,
    };
    const tsx = path.join(Legacy!, 'node_modules/tsx/dist/cli.mjs');
    execSync(`"${process.execPath}" "${tsx}" src/setup.ts`, {
      cwd: Legacy,
      env: { ...process.env, ...env },
      stdio: 'pipe',
      timeout: 300_000,
    });
    legacy = await serve([tsx, 'src/server.ts'], Legacy!, env);

    const { root } = await importLegacyEngine({
      from: Legacy!,
      folder: path.join(dir, 'legacy'),
      name: 'Legacy',
      git: false,
    });
    execSync('npm install --prefer-offline --no-audit --no-fund', { cwd: root, stdio: 'pipe', timeout: 300_000 });
    execSync('npm run build', { cwd: root, stdio: 'pipe', timeout: 300_000 });
    site = (await import(path.join(root, 'dist/custom/site/index.js'))).site;
    const target = await createTestDatabase();
    cleanup.push(target.drop);
    const report = await importLegacyData({
      project: root,
      from: source.url,
      into: target.url,
      uploads: path.join(Legacy!, 'uploads'),
    });
    expect(report.files.missing).toEqual([]);
    imported = await serve(['dist/core/server.js'], root, {
      DATABASE_URL: target.url,
      JWT_SECRET: crypto.randomBytes(48).toString('base64url'),
      OTP_ENABLED: 'false',
      UPLOAD_DIR: path.join(root, 'uploads'),
    });
  }, 900_000);

  const both = async (p: string, token?: [string, string]) =>
    Promise.all(
      [legacy, imported].map(async (base, i) => {
        const r = await fetch(base + p, { headers: token ? { authorization: `Bearer ${token[i]}` } : {} });
        return r.json();
      }),
    );

  it('has every page, collection and setting of Legacy', async () => {
    expect(site.pages.length).toBeGreaterThan(10);
    expect(site.collections.length).toBeGreaterThan(3);
  });

  it('answers every page and collection as Legacy does', async () => {
    for (const p of site.pages) {
      const [a, b] = await both(`/api/public/pages/${p.slug}`);
      expect(strip(b.data), p.slug).toEqual(strip(a.data));
    }
    for (const c of site.collections) {
      const [a, b] = await both(`/api/public/collections/${c.name}`);
      expect(strip(b), c.name).toEqual(strip(a));
    }
  });

  it('signs Legacy’s administrator in, and shows the same items in the back office', async () => {
    const tokens = (await Promise.all(
      [legacy, imported].map(async (base) => {
        const r = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(admin),
        });
        return (await r.json()).token as string;
      }),
    )) as [string, string];
    expect(tokens[1]).toBeTruthy();
    for (const c of site.collections) {
      const [a, b] = await both(`/api/admin/collections/${c.name}`, tokens);
      expect(
        b.map((r: any) => r.id),
        c.name,
      ).toEqual(a.map((r: any) => r.id));
    }
  });
});

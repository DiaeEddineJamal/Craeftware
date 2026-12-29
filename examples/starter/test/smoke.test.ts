/*
 * End-to-end smoke test of the starter: the compiled server (dist/server.js, built by `tsc -b`,
 * which `npm run check` and CI run before the tests) starts as its own process with options from
 * the environment, migrates a fresh database, creates the first administrator and serves the site.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, requester } from '../../../packages/api/test/helpers.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(dir, '../dist/server.js');
const built = fs.existsSync(server);

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

describe.skipIf(!built)('starter server', () => {
  let child: ChildProcess;
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let req: ReturnType<typeof requester>;
  let uploads: string;
  let output = '';

  beforeAll(async () => {
    db = await createTestDatabase();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-starter-'));
    const port = await freePort();
    child = spawn(process.execPath, [server], {
      cwd: path.resolve(dir, '..'),
      env: {
        PATH: process.env.PATH,
        PORT: String(port),
        DATABASE_URL: db.url,
        JWT_SECRET: crypto.randomBytes(48).toString('base64url'),
        UPLOAD_DIR: uploads,
        OTP_ENABLED: 'false',
        ADMIN_EMAIL: 'admin@example.test',
        ADMIN_PASSWORD: 'starter-password-1',
      },
    });
    await new Promise<void>((resolve, reject) => {
      const onData = (d: Buffer) => {
        output += d.toString();
        if (output.includes('API ready')) resolve();
      };
      child.stdout!.on('data', onData);
      child.stderr!.on('data', onData);
      child.once('exit', (code) => reject(new Error(`server exited (${code}):\n${output}`)));
    });
    req = requester(`http://127.0.0.1:${port}`);
  });

  afterAll(async () => {
    if (child && child.exitCode === null) {
      const exited = new Promise((r) => child.once('exit', r));
      child.kill('SIGTERM');
      await exited;
    }
    await db?.drop();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  it('migrates, seeds and reports healthy', async () => {
    expect(output).toContain('First administrator created: admin@example.test');
    expect((await req('GET', '/api/health')).body).toEqual({ ok: true, db: true });
  });

  it('serves the site in Arabic, right to left', async () => {
    const boot = await req('GET', '/api/public/bootstrap', { headers: { 'accept-language': 'ar' } });
    expect(boot.body).toMatchObject({
      locale: 'ar',
      dir: 'rtl',
      settings: { header: { nav: [{ label: 'الأخبار' }, { label: 'اتصل بنا' }] } },
    });
    const home = await req('GET', '/api/public/pages/home?locale=ar');
    expect(home.body.data.hero).toMatchObject({ title: 'أهلا وسهلا', cta: { label: 'راسلونا', href: '/contact' } });
    const news = await req('GET', '/api/public/collections/news?locale=en');
    expect(news.body[0]).toMatchObject({ title: 'The site is live', slug: 'le-site-est-en-ligne' });
  });

  it('signs the administrator in and receives a contact form', async () => {
    const login = await req('POST', '/api/auth/login', {
      body: { email: 'admin@example.test', password: 'starter-password-1' },
    });
    expect(login.status).toBe(200);
    const sent = await req('POST', '/api/public/submissions/contact', {
      body: { email: 'visitor@example.test', message: 'مرحبا', consent: true },
    });
    expect(sent.body.ok).toBe(true);
    const subs = await req('GET', '/api/admin/submissions?type=contact', { token: login.body.token });
    expect(subs.body[0].data).toMatchObject({ email: 'visitor@example.test', message: 'مرحبا' });
  });
});

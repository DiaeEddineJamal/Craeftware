/*
 * Test helpers: each test file gets its own database on the Postgres server started by
 * global-setup.ts, an engine on a random port, and a small fetch wrapper.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { inject } from 'vitest';
import type { Site } from '@craeftware/schema';
import { createApi, localDiskStorage, type ApiOptions, type MailMessage } from '../src/index.js';
import { site as testSite } from './site.js';

export const OWNER = { email: 'owner@example.test', password: 'correct-horse-battery', name: 'Owner' };

/** A password the rule accepts, for the users tests create. */
export const PASSWORD = 'Correct-horse-9';

export type Res = { status: number; body: any; headers: Headers };
export type ReqOptions = { token?: string; body?: unknown; headers?: Record<string, string>; form?: FormData };

/** A new, empty UTF8 database on the test server. */
export async function createTestDatabase() {
  const adminUrl = inject('pgAdminUrl');
  const dbName = `fk_${crypto.randomBytes(6).toString('hex')}`;
  const run = async (sql: string) => {
    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    try {
      await c.query(sql);
    } finally {
      await c.end();
    }
  };
  await run(`CREATE DATABASE ${dbName} ENCODING 'UTF8' TEMPLATE template0`);
  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;
  return { url: url.toString(), drop: () => run(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`) };
}

/** fetch against a running API; the body is parsed as JSON when it is JSON. */
export const requester =
  (base: string) =>
  async (method: string, p: string, opts: ReqOptions = {}): Promise<Res> => {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    let payload: BodyInit | undefined;
    if (opts.form) payload = opts.form;
    else if (opts.body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }
    const res = await fetch(base + p, { method, headers, body: payload });
    const text = await res.text();
    let body: any = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON (CSV, files) */
    }
    return { status: res.status, body, headers: res.headers };
  };

export async function startApi(o: { site?: Site; options?: Partial<ApiOptions> } = {}) {
  const db = await createTestDatabase();
  const mails: MailMessage[] = [];
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-media-'));
  const logs: unknown[][] = [];
  const jwtSecret = crypto.randomBytes(48).toString('base64url');
  const api = createApi(o.site ?? testSite, {
    databaseUrl: db.url,
    jwtSecret,
    mailer: { send: async (m) => void mails.push(m) },
    storage: localDiskStorage({ dir: uploads }),
    otp: { enabled: false },
    logger: { log: () => {}, warn: (...a) => logs.push(a), error: (...a) => logs.push(a) },
    ...o.options,
  });
  await api.migrate();
  await api.seed({ admin: OWNER });
  const server = api.app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const req = requester(base);

  /** Sign in (sign-in codes off) and return the session token. */
  async function login(email = OWNER.email, password = OWNER.password) {
    const r = await req('POST', '/api/auth/login', { body: { email, password } });
    if (r.status !== 200 || !r.body.token) throw new Error(`login failed: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.token as string;
  }

  /** Create a user with a role (as the owner) and return their session token. */
  async function userWithRole(role: string, ownerToken: string) {
    const email = `${role}-${crypto.randomBytes(3).toString('hex')}@example.test`;
    const r = await req('POST', '/api/admin/users', {
      token: ownerToken,
      body: { email, password: PASSWORD, role },
    });
    if (r.status !== 200) throw new Error(`user creation failed: ${JSON.stringify(r.body)}`);
    return { id: r.body.id as number, email, token: await login(email, PASSWORD) };
  }

  async function close() {
    await new Promise((r) => server.close(r));
    await api.close();
    await db.drop();
    fs.rmSync(uploads, { recursive: true, force: true });
  }

  return { api, base, req, login, userWithRole, mails, logs, uploads, close, databaseUrl: db.url, jwtSecret };
}

/*
 * The engine as a library for another Node stack (DECISIONS.md D59): a host app mounts the engine,
 * which passes the admin routes of its external collections on, and serves them itself with
 * `engine` (the session and permission checks, the collection actions, the error answers). The
 * spec suite proves the host behaves like the engine's own routes.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { everyField, forEditors, specSuite, type SpecTarget } from '@craeftware/spec-tests';
import { withModules } from '@craeftware/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi, localDiskStorage, type Api } from '../src/index.js';
import { PASSWORD, createTestDatabase, OWNER, requester } from './helpers.js';
import { site } from './site.js';

const specs = [everyField('news'), forEditors];
let api: Api;
let base: string;
let target: SpecTarget;
let served = 0;
const closers: (() => unknown)[] = [];
afterAll(async () => {
  for (const c of closers.reverse()) await c();
});

beforeAll(async () => {
  const db = await createTestDatabase();
  closers.push(db.drop);
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-engine-'));
  closers.push(() => fs.rmSync(uploads, { recursive: true, force: true }));
  api = createApi(withModules(site, specs), {
    databaseUrl: db.url,
    jwtSecret: crypto.randomBytes(48).toString('base64url'),
    storage: localDiskStorage({ dir: uploads }),
    otp: { enabled: false },
    logger: { log: () => {}, warn: () => {}, error: () => {} },
    externalCollections: specs.map((s) => s.name),
  });
  closers.push(() => api.close());
  await api.migrate();
  await api.seed({ admin: OWNER });

  // the host: the engine first, then the module collections' routes of its own
  const { checkSession, checkPermission, collections: c, errorHandler } = api.engine;
  const host = express();
  host.use(api.app);
  for (const s of specs) {
    const r = express.Router();
    const perm = (req: Request, _res: Response, next: NextFunction) =>
      void checkSession(req)
        .then(() => checkPermission(req, `collection:${s.name}`))
        .then(() => next(), next);
    const signedIn = (req: Request, _res: Response, next: NextFunction) =>
      void checkSession(req).then(() => next(), next);
    const id = (req: Request) => Number(req.params.id) || 0;
    const send = (f: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
      served++;
      res.json(await f(req));
    };
    // the session and permission checks as the engine's functions, as a Nest guard calls them
    r.use(signedIn);
    r.get(
      '/',
      send((req) => c.list(req, s.name)),
    );
    r.post(
      '/reorder',
      perm,
      send((req) => c.reorder(req, s.name)),
    );
    r.get(
      '/:id',
      perm,
      send((req) => c.get(req, s.name, id(req))),
    );
    r.post(
      '/',
      perm,
      send((req) => c.create(req, s.name)),
    );
    r.put(
      '/:id',
      perm,
      send((req) => c.update(req, s.name, id(req))),
    );
    r.post(
      '/:id/duplicate',
      perm,
      send((req) => c.duplicate(req, s.name, id(req))),
    );
    for (const a of ['publish', 'unpublish', 'discard'] as const)
      r.post(
        `/:id/${a}`,
        perm,
        send((req) => c[a](req, s.name, id(req))),
      );
    r.delete(
      '/:id',
      perm,
      send((req) => c.remove(req, s.name, id(req))),
    );
    host.use(`/api/admin/collections/${s.name}`, r);
  }
  host.use(errorHandler);
  const server = host.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  closers.push(() => new Promise((r) => server.close(r)));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const req = requester(base);
  const adminToken = (await req('POST', '/api/auth/login', { body: OWNER })).body.token;
  const email = `editor-${crypto.randomBytes(3).toString('hex')}@example.test`;
  await req('POST', '/api/admin/users', {
    token: adminToken,
    body: { email, password: PASSWORD, role: 'editor' },
  });
  const editorToken = (await req('POST', '/api/auth/login', { body: { email, password: PASSWORD } })).body.token;
  target = { base, adminToken, editorToken };
});

describe.each(specs)('a host on the engine: $name', (spec) => specSuite(spec, () => target));

describe('the engine with external collections', () => {
  it('passed the module collections on to the host, and still serves the site’s own', async () => {
    expect(served).toBeGreaterThan(20);
    const before = served;
    const r = await requester(base)('GET', '/api/admin/collections/news', { token: target.adminToken });
    expect(r.status).toBe(200);
    expect(served).toBe(before);
  });
});

/*
 * External collections forwarded to another process (a Spring Boot project's modules, D72): the
 * engine checks the session, sends the request on with the user and the secret, sanitises rich
 * text first, and translates the upstream's error keys. A fake upstream stands in for Spring.
 */
import type { AddressInfo } from 'node:net';
import express from 'express';
import { withModules } from '@craeftware/schema';
import { forEditors } from '@craeftware/spec-tests';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UPSTREAM_HEADERS } from '../src/index.js';
import { startApi } from './helpers.js';
import { site } from './site.js';

type Seen = { method: string; url: string; headers: Record<string, string | string[] | undefined>; body: any };
const seen: Seen[] = [];
let upstream: ReturnType<express.Express['listen']>;
let t: Awaited<ReturnType<typeof startApi>>;
let owner: string;
const SECRET = 'test-upstream-secret';

beforeAll(async () => {
  const fake = express();
  fake.use(express.json());
  fake.all('/{*rest}', (req, res) => {
    seen.push({ method: req.method, url: req.originalUrl, headers: req.headers, body: req.body });
    if (req.originalUrl.includes('/404')) return void res.status(404).json({ key: 'not_found' });
    if (req.originalUrl.includes('/refused')) return void res.status(422).json({ error: 'No test drives on Sundays.' });
    if (req.originalUrl.includes('/broken')) return void res.status(500).type('text').send('<html>oops</html>');
    res.json({ ok: true, echo: req.body });
  });
  upstream = fake.listen(0, '127.0.0.1');
  await new Promise((r) => upstream.once('listening', r));
  const port = (upstream.address() as AddressInfo).port;
  t = await startApi({
    site: withModules(site, [forEditors]),
    options: {
      externalCollections: [forEditors.name],
      upstream: { url: `http://127.0.0.1:${port}/`, secret: SECRET },
      version: { app: '1.2.3', craeftware: '0.4.0' },
    },
  });
  owner = await t.login();
});
afterAll(async () => {
  await t.close();
  await new Promise((r) => upstream.close(r));
});

const path = `/api/admin/collections/${forEditors.name}`;

describe('forwarding external collections to an upstream', () => {
  it('reports the upstream and the versions in the health check (D84)', async () => {
    const r = await t.req('GET', '/api/health');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, db: true, modules: true, version: { app: '1.2.3', craeftware: '0.4.0' } });
    expect(seen.at(-1)!.url).toBe('/internal/ready');
    expect(seen.at(-1)!.headers[UPSTREAM_HEADERS.secret]).toBe(SECRET);
  });

  it('sends the request on with the user, the secret, the language and sanitised content', async () => {
    const r = await t.req('POST', `${path}?locale=fr`, {
      token: owner,
      headers: { 'accept-language': 'ar' },
      body: { name: '<p>Casa<script>alert(1)</script></p>', id: 9 },
    });
    expect(r.status).toBe(200);
    expect(r.body.echo).toEqual({ name: '<p>Casa</p>', id: 9 });
    const last = seen.at(-1)!;
    expect(last.method).toBe('POST');
    expect(last.url).toBe(`${path}?locale=fr`);
    expect(last.headers[UPSTREAM_HEADERS.secret]).toBe(SECRET);
    expect(last.headers[UPSTREAM_HEADERS.lang]).toBe('fr');
    const user = JSON.parse(Buffer.from(String(last.headers[UPSTREAM_HEADERS.user]), 'base64url').toString());
    expect(user).toMatchObject({ email: 'owner@example.test', role: 'superadmin' });
    expect(Array.isArray(user.permissions)).toBe(true);
    expect(last.headers.authorization).toBeUndefined();
    expect(last.headers.cookie).toBeUndefined();
  });

  it('translates the upstream’s error keys, and passes a ready message on', async () => {
    const fr = await t.req('GET', `${path}/404`, { token: owner, headers: { 'accept-language': 'fr' } });
    expect(fr.status).toBe(404);
    expect(fr.body.error).toMatch(/introuvable|existe/i);
    expect(fr.body.key).toBeUndefined();
    const refused = await t.req('PUT', `${path}/refused`, { token: owner, body: {} });
    expect(refused.status).toBe(422);
    expect(refused.body).toEqual({ error: 'No test drives on Sundays.' });
  });

  it('answers 502 when the upstream answers something that isn’t JSON', async () => {
    const r = await t.req('GET', `${path}/broken`, { token: owner, headers: { 'accept-language': 'en' } });
    expect(r.status).toBe(502);
    expect(r.body.error).toMatch(/not responding/);
  });

  it('forwards nothing without a session, and serves the site’s own collections itself', async () => {
    const before = seen.length;
    expect((await t.req('GET', path)).status).toBe(401);
    expect((await t.req('GET', '/api/admin/collections/news', { token: owner })).status).toBe(200);
    expect(seen.length).toBe(before);
  });
});

describe('an upstream that is down', () => {
  it('answers 502 in the request’s language', async () => {
    const down = await startApi({
      site: withModules(site, [forEditors]),
      options: { externalCollections: [forEditors.name], upstream: { url: 'http://127.0.0.1:9', secret: SECRET } },
    });
    try {
      const r = await down.req('GET', path, { token: await down.login(), headers: { 'accept-language': 'fr' } });
      expect(r.status).toBe(502);
      expect(r.body.error).toMatch(/ne répond pas/);
      // and the health check says so, for a platform's probe
      const health = await down.req('GET', '/api/health');
      expect(health.status).toBe(503);
      expect(health.body).toEqual({ ok: false, db: true, modules: false });
    } finally {
      await down.close();
    }
  });
});

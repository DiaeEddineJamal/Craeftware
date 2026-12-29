/*
 * The back office served at /admin (DECISIONS.md D27): files, the screen-address fallback, its CSP.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-admin-'));
fs.mkdirSync(path.join(dir, 'assets'));
fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><div id="app"></div>');
fs.writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');

let env: Awaited<ReturnType<typeof startApi>>;
beforeAll(async () => {
  env = await startApi({ options: { admin: { dir }, siteUrl: 'https://www.example.test/fr' } });
});
afterAll(async () => {
  await env.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the back office at /admin', () => {
  it('serves the app for every screen address, with its own CSP', async () => {
    for (const p of ['/admin', '/admin/', '/admin/pages/home', '/admin/collections/news/12']) {
      const r = await env.req('GET', p);
      expect(r.status, p).toBe(200);
      expect(r.body).toContain('id="app"');
      expect(r.headers.get('cache-control')).toBe('no-cache');
      const policy = r.headers.get('content-security-policy') ?? '';
      expect(policy).toContain("script-src 'self'");
      expect(policy).toContain('frame-src https://www.example.test');
      expect(policy).toContain("frame-ancestors 'none'");
    }
  });

  it('serves hashed assets for a year and never answers a missing file with the app', async () => {
    const js = await env.req('GET', '/admin/assets/app-abc123.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('cache-control')).toContain('immutable');
    expect((await env.req('GET', '/admin/assets/gone-123.js')).status).toBe(404);
    expect((await env.req('GET', '/admin/favicon.ico')).status).toBe(404);
  });

  it('tells the back office where the site is', async () => {
    const token = await env.login();
    expect((await env.req('GET', '/api/admin/schema', { token })).body.siteUrl).toBe('https://www.example.test/fr');
  });

  it('leaves the API with its own strict policy', async () => {
    const r = await env.req('GET', '/api/health');
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
  });
});

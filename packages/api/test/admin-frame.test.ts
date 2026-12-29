/*
 * Framing the back office (DECISIONS.md D27, D110): never, unless the platform running the project on
 * this machine is named, and then only that local origin; anything else named is ignored.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-frame-'));
fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><div id="app"></div>');

let env: Awaited<ReturnType<typeof startApi>>;
beforeAll(async () => {
  env = await startApi({
    options: { admin: { dir }, adminFrameAncestors: ['http://localhost:4302', 'https://evil.example'] },
  });
});
afterAll(async () => {
  await env.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the back office in a frame', () => {
  it('lets the local platform show it, and no other site', async () => {
    const r = await env.req('GET', '/admin');
    const policy = r.headers.get('content-security-policy') ?? '';
    expect(policy).toContain('frame-ancestors http://localhost:4302');
    expect(policy).not.toContain('evil.example');
    expect(r.headers.get('x-frame-options')).toBeNull();
  });
});

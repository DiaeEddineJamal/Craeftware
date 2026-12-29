/*
 * The project's own files at /assets (DECISIONS.md D108): the wizard's logo, served with a policy that
 * keeps an SVG opened on its own from running anything; never a folder listing or a dotfile.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-assets-'));
fs.writeFileSync(path.join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
fs.writeFileSync(path.join(dir, '.gitkeep'), '');

let env: Awaited<ReturnType<typeof startApi>>;
beforeAll(async () => {
  env = await startApi({ options: { assets: { dir } } });
});
afterAll(async () => {
  await env.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the project’s files at /assets', () => {
  it('serves the logo, sandboxed', async () => {
    const r = await env.req('GET', '/assets/logo.svg');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('image/svg+xml');
    expect(r.headers.get('content-security-policy')).toContain('sandbox');
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
  });

  it('lists nothing and hides dotfiles', async () => {
    expect((await env.req('GET', '/assets/')).status).toBe(404);
    expect((await env.req('GET', '/assets/.gitkeep')).status).toBe(404);
    expect((await env.req('GET', '/assets/missing.png')).status).toBe(404);
  });
});

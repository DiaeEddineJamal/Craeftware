/*
 * The Brand tab's routes (DECISIONS.md D167), on a folder that is a project only by its files: what they
 * read and write in custom/, what they refuse, and how a picture is served beside the platform's session.
 * What needs an installed project is in server.test.ts.
 */
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPlatform } from '../server/app.js';
import { createHome } from '../server/home.js';
import { projectId } from '../server/projects.js';

const TOKEN = 'test-token-0123456789';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-identity-'));
const uiDir = path.join(dir, 'ui');
const root = path.join(dir, 'acme');
const at = (...p: string[]) => path.join(root, ...p);
let base: string;
let id: string;
let server: ReturnType<ReturnType<typeof createPlatform>['listen']>;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>');

const api = (p: string, init: RequestInit = {}) =>
  fetch(`${base}/api/projects/${id}/${p}`, {
    ...init,
    headers: { authorization: `Bearer ${TOKEN}`, ...(init.headers as object) },
  });
const json = async (r: Response) => ({ status: r.status, body: await r.json() });
const get = async () => json(await api('identity'));
const put = async (body: unknown) =>
  json(
    await api('identity', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const send = (kind: string, name: string, body: Uint8Array, type = 'application/octet-stream') =>
  api(`identity/assets/${kind}?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': type },
    body: new Uint8Array(body),
  });

beforeAll(async () => {
  fs.mkdirSync(path.join(uiDir, 'brand-preview'), { recursive: true });
  fs.writeFileSync(path.join(uiDir, 'index.html'), 'the platform');
  fs.writeFileSync(path.join(uiDir, 'brand-preview', 'index.html'), 'the preview');
  const home = createHome(path.join(dir, 'home'));
  fs.mkdirSync(at('core'), { recursive: true });
  home.update((d) => void d.projects.push({ path: root }));
  id = projectId(root);
  server = createPlatform({ home, token: TOKEN, uiDir, libraryDir: path.join(dir, 'library') }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
}, 60_000);
beforeEach(() => {
  fs.rmSync(at('custom'), { recursive: true, force: true });
  fs.mkdirSync(at('custom', 'site'), { recursive: true });
  fs.writeFileSync(at('core', 'manifest.json'), '{"packages":{}}');
  fs.writeFileSync(at('core', 'server.ts'), 'createApi({ brandFile })');
  fs.writeFileSync(at('custom', 'site', 'index.ts'), `brand: { name: 'Acmé', colors: { primary: '#0F766E' } }`);
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('before the project is installed', () => {
  it('reads what it can without running anything, and says what it doesn’t know', async () => {
    const r = await get();
    expect(r).toMatchObject({
      status: 200,
      body: {
        version: 'none',
        file: null,
        known: false,
        reading: 'not-installed',
        menu: [],
        site: null,
        applies: true,
        changedAt: null,
        base: { name: 'acme', colors: { primary: '#0f766e' } },
      },
    });
    fs.writeFileSync(at('core', 'server.ts'), 'createApi({})');
    expect((await get()).body.applies).toBe(false);
  });

  it('saves the identity, and the project’s colour follows it', async () => {
    const saved = await put({ file: { name: 'Acmé', colors: { primary: '#FF0000' } }, version: 'none' });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ file: { name: 'Acmé', colors: { primary: '#ff0000' } }, problems: [] });
    expect(saved.body.changedAt).toMatch(/^\d{4}-/);
    expect(JSON.parse(fs.readFileSync(at('custom', 'brand.json'), 'utf8'))).toEqual(saved.body.file);
    expect((await json(await api('brand'))).body).toEqual({ primary: '#ff0000' });
    // null means none: not the site definition's colour again
    await put({ file: { colors: { primary: null } }, version: saved.body.version });
    expect((await json(await api('brand'))).body).toEqual({ primary: null });
  });
});

describe('a save that is refused', () => {
  it('names each problem at its field in the three languages, and writes nothing', async () => {
    const r = await put({
      file: { name: '', radius: 99, logo: '/assets/none.png', signIn: { title: { ar: 'x'.repeat(91) } } },
      version: 'none',
    });
    expect(r).toMatchObject({ status: 400, body: { error: 'identity_invalid' } });
    expect(r.body.problems.map((p: any) => p.path)).toEqual(['name', 'radius', 'signIn.title.ar', 'logo']);
    for (const p of r.body.problems) expect(Object.keys(p.message)).toEqual(['fr', 'en', 'ar']);
    expect(fs.existsSync(at('custom', 'brand.json'))).toBe(false);
  });

  it('never overwrites a change made meanwhile, and gives it to choose from', async () => {
    const mine = (await get()).body.version;
    fs.writeFileSync(at('custom', 'brand.json'), '{"name":"A colleague","radius":4}');
    const r = await put({ file: { name: 'Me' }, version: mine });
    expect(r).toMatchObject({
      status: 409,
      body: { error: 'identity_changed', current: { file: { name: 'A colleague', radius: 4 } } },
    });
    expect(fs.readFileSync(at('custom', 'brand.json'), 'utf8')).toContain('A colleague');
    // once the person has chosen, with the version they were shown
    const kept = await put({ file: { name: 'Me', radius: 4 }, version: r.body.current.version });
    expect(kept).toMatchObject({ status: 200, body: { file: { name: 'Me', radius: 4 } } });
  });

  it('asks for the version, and answers a broken body as the page’s mistake', async () => {
    expect(await put({ file: { name: 'Me' } })).toEqual({ status: 400, body: { error: 'bad_request' } });
    expect(await put({ version: 'none' })).toEqual({ status: 400, body: { error: 'bad_request' } });
    expect(await put('{ nope')).toEqual({ status: 400, body: { error: 'bad_request' } });
    expect(await put({ file: { name: 'x'.repeat(3_000_000) }, version: 'none' })).toEqual({
      status: 413,
      body: { error: 'too_large' },
    });
  });

  it('reads a file that is not JSON as broken, and replaces it only when asked', async () => {
    fs.writeFileSync(at('custom', 'brand.json'), '{ nope');
    const r = await get();
    expect(r.body).toMatchObject({ file: null, problems: [{ path: '', code: 'not_json' }] });
    expect((await put({ file: { name: 'Acmé' }, version: 'none' })).status).toBe(409);
    expect((await put({ file: { name: 'Acmé' }, version: r.body.version })).status).toBe(200);
  });

  it('says when the project has no custom/ folder', async () => {
    fs.rmSync(at('custom'), { recursive: true });
    expect(await get()).toEqual({ status: 409, body: { error: 'project_incomplete' } });
  });
});

describe('its pictures and fonts', () => {
  it('saves one under our own name and serves it with its type, unable to run anything', async () => {
    const saved = await json(await send('logo', '../../My logo.SVG', SVG));
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({
      address: expect.stringMatching(/^\/assets\/logo-[0-9a-f]{10}\.svg$/),
      size: SVG.length,
    });
    const url = `identity${saved.body.address}`;
    const r = await api(url);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/svg+xml');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('x-frame-options')).toBe('DENY');
    expect(r.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(r.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox");
    expect(Buffer.from(await r.arrayBuffer())).toEqual(SVG);
    // an <img> sends the cookie, never a token in its address; without either it is refused
    const plain = `${base}/api/projects/${id}/${url}`;
    expect((await fetch(plain, { headers: { cookie: `fk_platform=${TOKEN}` } })).status).toBe(200);
    expect((await fetch(plain)).status).toBe(401);
    expect((await fetch(`${plain}?token=${TOKEN}`)).status).toBe(401);
    fs.writeFileSync(at('custom', 'assets', 'logo.png'), PNG);
    expect((await api('identity/assets/logo.png')).headers.get('content-type')).toBe('image/png');
  });

  it('refuses at its field what is not a plain picture, too large or empty', async () => {
    const why = async (r: Response) => {
      const { status, body } = await json(r);
      return [status, body.error, ...(body.problems ?? []).flatMap((p: any) => [p.path, p.code])];
    };
    const unsafe = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
    expect(await why(await send('logo', 'l.svg', unsafe))).toEqual([400, 'identity_invalid', 'logo', 'svg_unsafe']);
    expect(await why(await send('favicon', 'f.png', SVG))).toEqual([
      400,
      'identity_invalid',
      'favicon',
      'file_content',
    ]);
    expect(await why(await send('signInImage', 'p.svg', SVG))).toEqual([
      400,
      'identity_invalid',
      'signIn.image',
      'file_type',
    ]);
    expect(await why(await send('logo', 'l.png', Buffer.alloc(0)))).toEqual([
      400,
      'identity_invalid',
      'logo',
      'file_empty',
    ]);
    expect(await why(await send('emailLogo', 'l.png', Buffer.alloc(300_000)))).toEqual([
      400,
      'identity_invalid',
      'email.logo',
      'file_too_big',
    ]);
    expect(fs.existsSync(at('custom', 'assets'))).toBe(false);
  });

  it('takes only the type that another local page cannot send, and known uses', async () => {
    for (const type of ['text/plain', 'image/png', 'application/x-www-form-urlencoded'])
      expect([type, (await send('logo', 'l.png', PNG, type)).status]).toEqual([type, 415]);
    for (const kind of ['nope', 'constructor', '__proto__'])
      expect([kind, (await send(kind, 'l.png', PNG)).status]).toEqual([kind, 404]);
    expect((await api('install', { method: 'POST' })).status).toBe(415);
  });

  it('gives nothing outside custom/assets, whatever the address or a link says', async () => {
    fs.mkdirSync(at('custom', 'assets'));
    fs.writeFileSync(path.join(dir, 'secret.png'), PNG);
    fs.writeFileSync(at('custom', 'secret.png'), PNG);
    for (const name of [
      '..%2fsecret.png',
      '..%5csecret.png',
      '%2e%2e%2f%2e%2e%2fsecret.png',
      '.hidden.png',
      'a%00.png',
    ])
      expect([name, (await api(`identity/assets/${name}`)).status]).toEqual([name, 404]);
    // as written: fetch would resolve the dots first
    const raw = await new Promise<number>((resolve, reject) =>
      http
        .get(
          `${base}/x`,
          {
            path: `/api/projects/${id}/identity/assets/../../../../secret.png`,
            headers: { authorization: `Bearer ${TOKEN}` },
          },
          (r) => {
            r.resume();
            resolve(r.statusCode!);
          },
        )
        .on('error', reject),
    );
    expect(raw).toBe(404);
    fs.rmSync(at('custom', 'assets'), { recursive: true });
    fs.symlinkSync(dir, at('custom', 'assets'), 'junction');
    const linked = await json(await api('identity/assets/secret.png'));
    expect(linked).toMatchObject({ status: 400, body: { problems: [{ code: 'file_outside' }] } });
    expect((await send('logo', 'l.png', PNG)).status).toBe(400);
    fs.unlinkSync(at('custom', 'assets'));
  });
});

describe('the preview’s page', () => {
  it('is the only one that may be framed, by this address alone, and cannot call anything', async () => {
    const preview = await fetch(`${base}/brand-preview/index.html`);
    expect(await preview.text()).toBe('the preview');
    expect(preview.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    const policy = preview.headers.get('content-security-policy')!;
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'self'");
    expect(policy).not.toContain('connect-src');
    expect((await fetch(`${base}/projects/x`)).headers.get('x-frame-options')).toBe('DENY');
    // a missing one is missing: never the platform, framed
    expect((await fetch(`${base}/brand-preview/none.html`)).status).toBe(404);
  });
});

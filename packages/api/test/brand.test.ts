/*
 * The client's identity (custom/brand.json) in the back office and its e-mails: applied before sign-in,
 * inside the page itself; a mistake in it never stops the server; nothing in the API can change it.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineSite } from '@craeftware/schema';
import { brandHead, loadBrand } from '../src/brand.js';
import { OWNER, startApi } from './helpers.js';
import { site as testSite } from './site.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-brand-'));
const assets = path.join(root, 'custom', 'assets');
const admin = path.join(root, 'admin');
fs.mkdirSync(assets, { recursive: true });
fs.mkdirSync(admin);
fs.writeFileSync(
  path.join(admin, 'index.html'),
  '<!doctype html><html><head><title>Back office</title><!--fk-brand--><script src="/admin/early.js"></script></head><body></body></html>',
);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0]);
const require = createRequire(new URL('../../admin/package.json', import.meta.url));
fs.writeFileSync(path.join(assets, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>');
fs.writeFileSync(
  path.join(assets, 'bad.svg'),
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
);
fs.writeFileSync(path.join(assets, 'mail.png'), PNG);
fs.writeFileSync(path.join(root, 'custom', 'secret.png'), PNG);
fs.copyFileSync(
  require.resolve('@fontsource-variable/cairo/files/cairo-latin-wght-normal.woff2'),
  path.join(assets, 'brand.woff2'),
);

const start = async (brand: unknown, name = 'brand.json', site = testSite, otp = false) => {
  const file = path.join(root, 'custom', name);
  fs.writeFileSync(file, typeof brand === 'string' ? brand : JSON.stringify(brand));
  const said: string[] = [];
  const say = (...a: unknown[]) => void said.push(a.join(' '));
  const env = await startApi({
    site,
    options: {
      admin: { dir: admin },
      assets: { dir: assets },
      brandFile: file,
      otp: { enabled: otp },
      logger: { log: say, warn: say, error: say },
    },
  });
  return { ...env, said };
};
const dataOf = (html: string) =>
  JSON.parse(/<script type="application\/json" id="fk-brand">(.*?)<\/script>/s.exec(html)![1]!);

let env: Awaited<ReturnType<typeof start>>;
beforeAll(async () => {
  env = await start({
    name: 'Zellige </title><script>alert(1)</script> $& "é"',
    logo: '/assets/logo.svg',
    favicon: '/assets/logo.svg',
    colors: { primary: '#facc15' },
    font: '/assets/brand.woff2',
    radius: 2,
    theme: 'dark',
    signIn: { title: { fr: 'Bonjour</script>', ar: 'مرحبا' } },
    menu: [
      { key: 'media', hidden: true },
      { key: 'collection:news', label: { fr: 'Le journal' } },
    ],
    email: { senderName: 'Café Zellige', logo: '/assets/mail.png', footer: { fr: 'Rue 1\nRabat' } },
  });
});
afterAll(async () => {
  await env.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('the page of the back office', () => {
  it('leaves with the identity in it, before anyone signs in', async () => {
    const { body, headers } = await env.req('GET', '/admin/sign-in');
    expect(body).not.toContain('<script>alert(1)');
    expect(body.match(/<title>/g)).toHaveLength(1);
    expect(body).toContain('$&amp; &quot;é&quot;</title>');
    // before the early script, which reads it
    expect(body.indexOf('id="fk-brand"')).toBeLessThan(body.indexOf('early.js'));
    expect(body).toMatch(/<link rel="icon" href="\/assets\/logo\.svg\?v=[0-9a-f]{10}">/);
    expect(body).toMatch(/@font-face\{font-family:'Client Font';src:url\("\/assets\/brand\.woff2\?v=/);
    expect(body).toContain('font-weight:100 900');
    expect(body).toContain('--radius:0.125rem');
    // the yellow is darkened to read on white; the policy is the one it was
    expect(body).toContain(':root:root{--primary:#af8f0f;');
    expect(body).toContain(':root:root.dark{--primary:#facc15;');
    expect(headers.get('content-security-policy')).toContain("script-src 'self';");
    expect(headers.get('content-security-policy')).toContain("font-src 'self';");
    const look = dataOf(body);
    expect(look).toMatchObject({ theme: 'dark', primary: '#facc15', signIn: { title: { ar: 'مرحبا' } } });
    expect(look.logo).toMatch(/^\/assets\/logo\.svg\?v=/);
    expect((await env.req('GET', look.logo)).status).toBe(200);
    // the same for a page that Vite serves
    expect((await env.req('GET', '/api/auth/brand')).body).toEqual(look);
  });

  it('names a collection as the brand does, and keeps what is hidden working', async () => {
    const token = await env.login();
    const { body } = await env.req('GET', '/api/admin/schema', { token });
    const news = body.collections.find((c: any) => c.name === 'news');
    expect(news.label.fr).toBe('Le journal');
    expect(news.label.en).toBe(
      typeof testSite.collection('news')!.label === 'string'
        ? testSite.collection('news')!.label
        : (testSite.collection('news')!.label as any).en,
    );
    expect((await env.req('GET', '/api/admin/media', { token })).status).toBe(200);
  });

  it('draws the tab’s icon from the initial for a client who gave none', () => {
    const brand = { name: ' <été>', colors: { primary: '#0f4c4a' } };
    const site = { ...testSite, brand } as unknown as Parameters<typeof loadBrand>[0];
    const log = { info() {}, warn() {}, error() {} } as unknown as Parameters<typeof loadBrand>[1]['log'];
    const page = brandHead(loadBrand(site, { log }))('<head><title>x</title></head>');
    const svg = decodeURIComponent(/href="data:image\/svg\+xml,([^"]+)"/.exec(page)![1]!);
    expect(svg).toContain('&lt;</text>');
    expect(svg).toContain('fill="#0f4c4a"');
  });

  it('gives the public site the design only', async () => {
    const { brand } = (await env.req('GET', '/api/public/bootstrap')).body;
    expect(Object.keys(brand).sort()).toEqual(['colors', 'favicon', 'font', 'logo', 'name', 'radius']);
  });

  it('cannot be changed from the back office, by anyone', async () => {
    const token = await env.login();
    const before = fs.readFileSync(path.join(root, 'custom', 'brand.json'), 'utf8');
    for (const method of ['PUT', 'POST', 'PATCH', 'DELETE'] as const)
      for (const p of ['/api/auth/brand', '/api/admin/brand', '/api/admin/settings/brand', '/api/admin/schema'])
        expect((await env.req(method, p, { token, body: { name: 'x' } })).status, `${method} ${p}`).toBe(404);
    expect(fs.readFileSync(path.join(root, 'custom', 'brand.json'), 'utf8')).toBe(before);
  });
});

describe('a mistake in the file', () => {
  it('leaves the wrong part out, says which, and serves the rest', async () => {
    const e = await start(
      {
        name: 'Ok',
        logo: '/assets/bad.svg',
        logoDark: '/assets/missing.svg',
        colors: { primary: 'red' },
        font: 'Papyrus',
        radius: 4,
      },
      'wrong.json',
    );
    try {
      const look = (await e.req('GET', '/api/auth/brand')).body;
      expect(look).toMatchObject({ name: 'Ok', radius: 4 });
      expect(look.logo).toBeUndefined();
      expect(look.logoDark).toBeUndefined();
      const said = e.said.join('\n');
      for (const x of ['colors.primary', 'font:', 'bad.svg', 'missing.svg']) expect(said).toContain(x);
    } finally {
      await e.close();
    }
  });

  it('starts with the site definition’s identity when the file is not JSON or not there', async () => {
    const e = await start('{ nope', 'broken.json');
    try {
      expect((await e.req('GET', '/api/auth/brand')).body.name).toBe(testSite.brand.name);
      expect(e.said.join('\n')).toContain('not valid JSON');
    } finally {
      await e.close();
    }
  });

  it('shows the initial instead of a logo on another website (an older project)', async () => {
    const old = defineSite({ ...testSite.input, brand: { name: 'Old', logo: 'https://cdn.example.test/logo.png' } });
    const e = await start({}, 'empty.json', old);
    try {
      expect((await e.req('GET', '/api/auth/brand')).body.logo).toBeUndefined();
      expect(e.said.join('\n')).toContain('another website');
      // the site itself may show it: its answer doesn't change
      expect((await e.req('GET', '/api/public/bootstrap')).body.brand.logo).toBe('https://cdn.example.test/logo.png');
    } finally {
      await e.close();
    }
  });

  it('never reads outside custom/assets, through a link either', async () => {
    try {
      fs.symlinkSync(path.join(root, 'custom', 'secret.png'), path.join(assets, 'link.png'));
    } catch {
      return; // Windows without the right to make links
    }
    const e = await start({ logo: '/assets/link.png', email: { logo: '/assets/link.png' } }, 'link.json');
    try {
      expect((await e.req('GET', '/api/auth/brand')).body.logo).toBeUndefined();
    } finally {
      await e.close();
    }
  });
});

describe('its e-mails', () => {
  it('come from the client, with its logo, colour and last line', async () => {
    const e = await start(
      { email: { senderName: 'Café Zellige', logo: '/assets/mail.png', footer: { fr: 'Rue 1\nRabat' } } },
      'mail.json',
      testSite,
      true,
    );
    try {
      const r = await e.req('POST', '/api/auth/login', {
        body: OWNER,
        headers: { 'accept-language': 'fr' },
      });
      expect(r.body.otpRequired).toBe(true);
      const m = e.mails.at(-1)!;
      expect(m.fromName).toBe('Café Zellige');
      expect(m.attachments![0]!.contentType).toBe('image/png');
      expect(m.html).toContain('Rue 1<br>Rabat');
      expect(m.text).toContain('Rabat');
    } finally {
      await e.close();
    }
  });
});

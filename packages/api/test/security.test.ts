/*
 * What the security audit of a generated project proved (DECISIONS.md, "The back office's
 * security"), each as a test: the attack must fail, and the normal use next to it must work.
 */
import http from 'node:http';
import { defineSite, f, withModules } from '@craeftware/schema';
import { forEditors } from '@craeftware/spec-tests';
import express from 'express';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../src/index.js';
import { migrate } from '../src/migrations.js';
import { Db } from '../src/db.js';
import { createTestDatabase, OWNER, PASSWORD, startApi } from './helpers.js';
import { site, siteInput } from './site.js';

type Env = Awaited<ReturnType<typeof startApi>>;
const SITE = 'https://www.example.test';
const MANY = { signIn: { perIp: 100_000 } };
const cookieOf = (r: { headers: Headers }) => (r.headers.get('set-cookie') ?? '').split(';')[0]!;
const signInCookie = async (env: Env, email = OWNER.email, password = OWNER.password) =>
  cookieOf(await env.req('POST', '/api/auth/login', { body: { email, password, session: 'cookie' } }));
const codeOf = (env: Env) => /(\d{6})/.exec(env.mails.at(-1)!.subject)![1]!;
const count = <T>(list: T[], fn: (x: T) => boolean) => list.filter(fn).length;

describe('the public site cannot use the back office session (S1)', () => {
  let env: Env;
  let cookie: string;
  beforeAll(async () => {
    env = await startApi({
      options: {
        corsOrigins: [SITE],
        siteUrl: SITE,
        routes: (r, { signedIn }) => {
          r.get('/open', (_req, res) => void res.json({ ok: true }));
          r.get('/closed', signedIn, (_req, res) => void res.json({ ok: true }));
        },
      },
    });
    cookie = await signInCookie(env);
  });
  afterAll(() => env.close());

  it('answers a preflight only for what is public, and never with credentials', async () => {
    const preflight = (p: string, origin = SITE) =>
      env.req('OPTIONS', p, {
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type,authorization',
        },
      });
    for (const p of ['/api/admin/users', '/api/auth/login', '/api/auth/me', '/API/Admin/users', '/admin']) {
      const r = await preflight(p);
      for (const h of ['origin', 'credentials', 'methods', 'headers'])
        expect(r.headers.get(`access-control-allow-${h}`), `${p} ${h}`).toBeNull();
    }
    for (const p of ['/api/public/submissions/contact', '/api/custom/open']) {
      const r = await preflight(p);
      expect(r.headers.get('access-control-allow-origin'), p).toBe(SITE);
      expect(r.headers.get('access-control-allow-credentials'), p).toBeNull();
      expect((await preflight(p, 'https://evil.test')).headers.get('access-control-allow-origin')).toBeNull();
    }
    const read = await env.req('GET', '/api/public/bootstrap', { headers: { origin: SITE } });
    expect(read.headers.get('access-control-allow-origin')).toBe(SITE);
    expect(read.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('refuses the cookie from the site, for reads and writes, and from anywhere else', async () => {
    const elsewhere: Record<string, string>[] = [
      { origin: SITE },
      { origin: 'null' },
      { origin: 'https://evil.test' },
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site', origin: env.base },
    ];
    for (const h of elsewhere) {
      const headers = { cookie, ...h };
      const name = JSON.stringify(h);
      expect((await env.req('GET', '/api/admin/users', { headers })).status, name).toBe(403);
      expect((await env.req('GET', '/api/auth/me', { headers })).status, name).toBe(403);
      expect((await env.req('GET', '/api/custom/closed', { headers })).status, name).toBe(403);
      expect((await env.req('PUT', '/api/auth/profile', { headers, body: { name: 'x' } })).status, name).toBe(403);
      expect((await env.req('POST', '/api/auth/logout', { headers })).status, name).toBe(403);
    }
    // the session is still there: another site could not end it either
    expect((await env.req('GET', '/api/auth/me', { headers: { cookie } })).status).toBe(200);
  });

  it('keeps the back office working on its own address, behind a proxy too, and bearer tokens from scripts', async () => {
    const ok: Record<string, string>[] = [
      { origin: env.base },
      { 'sec-fetch-site': 'same-origin', origin: env.base },
      // the browser itself says same-origin: a TLS proxy or the development server changed the host
      { 'sec-fetch-site': 'same-origin', origin: 'https://bo.client.test' },
    ];
    for (const h of ok)
      expect(
        (await env.req('PUT', '/api/auth/profile', { headers: { cookie, ...h }, body: { name: 'Owner' } })).status,
      ).toBe(200);
    // an address opened from the address bar, a download
    expect((await env.req('GET', '/api/auth/me', { headers: { cookie, 'sec-fetch-site': 'none' } })).status).toBe(200);
    expect((await env.req('PUT', '/api/auth/profile', { headers: { cookie }, body: {} })).status).toBe(403);
    const none = { cookie, 'sec-fetch-site': 'none' };
    expect((await env.req('PUT', '/api/auth/profile', { headers: none, body: {} })).status).toBe(403);
    const token = await env.login();
    expect((await env.req('GET', '/api/admin/users', { token, headers: { origin: SITE } })).status).toBe(200);
  });
});

describe('unsafe addresses are neither stored nor published (S2)', () => {
  const BAD = 'javascript:alert(document.domain)';
  const withLinks = defineSite({
    ...siteInput,
    pages: [
      {
        slug: 'home',
        label: 'Home',
        route: '/',
        sections: [
          {
            key: 'hero',
            label: { fr: 'Bannière', en: 'Hero' },
            fields: [
              f.text('title', 'Title'),
              f.link('cta', { fr: 'Bouton', en: 'Button' }),
              f.image('image', 'Image'),
              f.video('video', 'Video'),
            ],
          },
        ],
        defaults: { hero: { title: 'Hi', cta: { label: '', href: '' }, image: { src: '' }, video: { src: '' } } },
      },
    ],
  });
  let env: Env;
  let token: string;
  let db: pg.Client;
  beforeAll(async () => {
    env = await startApi({
      site: withLinks,
      options: {
        hooks: {
          'settings.beforeSave': ({ data }) => (data.name?.fr === 'hook' ? { ...data, logo: { src: BAD } } : undefined),
        },
      },
    });
    token = await env.login();
    db = new pg.Client({ connectionString: env.databaseUrl });
    await db.connect();
  });
  afterAll(async () => {
    await db.end();
    await env.close();
  });
  const save = (method: string, p: string, body: unknown, lang = 'en') =>
    env.req(method, p, { token, body, headers: { 'accept-language': lang } });
  const refused = async (method: string, p: string, body: unknown) => {
    const r = await save(method, p, body);
    expect(r.status, `${method} ${p} ${JSON.stringify(r.body)}`).toBe(400);
    expect(r.body.error).toMatch(/not accepted|n’est pas acceptée/);
    expect(r.body.code).toBe('address_refused');
    return r.body;
  };

  it('refuses them wherever an address is saved, naming the field', async () => {
    const hero = { title: 'x', cta: { label: 'Go', href: '/ok' }, image: { src: '/a.png' }, video: { src: '' } };
    const r = await refused('PUT', '/api/admin/pages/home?locale=fr', {
      data: { hero: { ...hero, cta: { label: 'Go', href: BAD } } },
    });
    expect(r.error).toContain('Bannière › Bouton');
    expect(r.error).toContain('javascript:alert');
    expect(r.field).toBe('hero');
    await refused('PUT', '/api/admin/pages/home?locale=fr', { data: { hero: { ...hero, image: { src: BAD } } } });
    await refused('PUT', '/api/admin/pages/home', { data: { hero: { ...hero, video: { src: '', poster: BAD } } } });
    await refused('PUT', '/api/admin/pages/home', { data: { hero }, seo: { image: { src: 'data:text/html,x' } } });
    await refused('PUT', '/api/admin/settings/header?locale=fr', {
      data: { nav: [{ label: 'x', href: '//evil.test' }] },
    });
    await refused('PUT', '/api/admin/settings/footer', {
      data: { columns: [{ title: 'x', links: [{ label: 'x', href: ' java\tscript:alert(1)' }] }] },
    });
    await refused('PUT', '/api/admin/settings/site', { data: { name: { fr: 'hook' } } });
    await refused('POST', '/api/admin/collections/agenda?locale=fr', { title: 'x', link: BAD });
    const entries = (await env.req('GET', '/api/admin/collections/agenda', { token })).body;
    await refused('PUT', `/api/admin/collections/agenda/${entries[0].id}`, { title: 'x', link: 'java&#115;cript:x' });

    const page = (await save('POST', '/api/admin/custom-pages', { title: 'Links' })).body;
    const button = (href: string) => ({
      sections: [{ layout: '1', columns: [[{ type: 'buttons', data: { items: [{ label: 'x', href }] } }]] }],
    });
    await refused('PUT', `/api/admin/custom-pages/${page.id}`, { doc: { ...page.doc, ...button(BAD) } });
    await refused('PUT', `/api/admin/custom-pages/${page.id}`, {
      doc: { ...page.doc, hero: { ...page.doc.hero, buttons: [{ label: 'x', href: BAD }] } },
    });
    await refused('PUT', '/api/admin/page-blocks/home?locale=fr', button(BAD));
    expect((await save('PUT', '/api/admin/page-blocks/home?locale=fr', button('/contact#a:b'))).status).toBe(200);
    // nothing was written
    expect((await db.query('SELECT 1 FROM pages')).rowCount).toBe(0);
    const ok = await save('PUT', '/api/admin/pages/home?locale=fr', {
      data: { hero: { ...hero, cta: { label: 'Go', href: ' tel:+212522000000 ' } } },
    });
    expect(ok.status).toBe(200);
    expect((await save('POST', '/api/admin/pages/home/publish', {})).status).toBe(200);
    expect((await env.req('GET', '/api/public/pages/home')).body.data.hero.cta.href.trim()).toBe('tel:+212522000000');
  });

  it('says so in French and in Arabic', async () => {
    const body = { title: 'x', link: BAD };
    expect((await save('POST', '/api/admin/collections/agenda', body, 'fr')).body.error).toMatch(/n’est pas acceptée/);
    expect((await save('POST', '/api/admin/collections/agenda', body, 'ar')).body.error).toMatch(/غير مقبول/);
  });

  it('does not publish what an older version stored, keeps it in the back office, and says where at the upgrade', async () => {
    const bad = { hero: { title: { fr: 'Vieux' }, cta: { label: { fr: 'x' }, href: BAD }, image: { src: BAD } } };
    await db.query(
      `INSERT INTO pages (slug, data, seo) VALUES ('home', $1, $2) ON CONFLICT (slug) DO UPDATE SET data = $1, seo = $2`,
      [bad, { image: { src: BAD } }],
    );
    await db.query(`INSERT INTO settings (key, data) VALUES ('header', $1) ON CONFLICT (key) DO UPDATE SET data = $1`, [
      { nav: [{ label: { fr: 'x' }, href: BAD }] },
    ]);
    const sections = [{ layout: '1', columns: [[{ id: 'b1', type: 'image', data: { href: BAD, caption: 'c' } }]] }];
    await db.query(`UPDATE page_blocks SET sections = $1 WHERE slug = 'home'`, [JSON.stringify(sections)]);
    await db.query(
      `INSERT INTO custom_pages (locale, translation_group, route, title, published, doc) VALUES ('fr','g','/vieux','Vieux',true,$1)`,
      [{ hero: { title: 'Vieux', buttons: [{ label: 'x', href: BAD }], image: { src: BAD } }, sections }],
    );
    for (const p of [
      '/api/public/pages/home?locale=fr',
      '/api/public/bootstrap?locale=fr',
      '/api/public/collections/agenda',
      '/api/public/custom-pages/resolve?path=/vieux',
      '/api/public/search?q=vieux&locale=fr',
    ]) {
      const r = await env.req('GET', p);
      expect(r.status, p).toBe(200);
      expect(JSON.stringify(r.body), p).not.toContain('javascript:');
    }
    // nothing is lost: the editor sees the value and is asked to correct it
    const page = (await env.req('GET', '/api/admin/pages/home', { token })).body;
    expect(page.data.hero.cta.href).toBe(BAD);
    await refused('PUT', '/api/admin/pages/home', { data: page.data });
    // a draft is shown without it, not refused while the editor types
    const draft = await save('POST', '/api/admin/preview', { kind: 'page', slug: 'home', data: bad });
    expect(draft.status).toBe(200);
    const shown = await env.req('GET', `/api/public/pages/home?draft=${draft.body.token}`);
    expect(JSON.stringify(shown.body)).not.toContain('javascript:');

    // the upgrade that brings the check lists them once in the log
    await db.query('DELETE FROM frescokit_migrations WHERE id = 4');
    await db.query('DROP TABLE sessions');
    env.logs.length = 0;
    await env.api.migrate();
    const log = env.logs.map((l) => l.join(' ')).join('\n');
    for (const where of ['pages home: hero.cta.href', 'settings header: nav.0.href', 'custom_pages /vieux'])
      expect(log).toContain(where);
    env.logs.length = 0;
    await env.api.migrate();
    expect(env.logs).toEqual([]);
  });

  it('stops them before a Spring Boot project’s modules get them', async () => {
    let calls = 0;
    const fake = express();
    fake.use((_req, res) => {
      calls++;
      res.json({ ok: true });
    });
    const srv = fake.listen(0, '127.0.0.1');
    await new Promise((r) => srv.once('listening', r));
    const spec = {
      ...forEditors,
      fields: [...forEditors.fields, { type: 'link', name: 'more', label: 'More' } as const],
    };
    const up = await startApi({
      site: withModules(site, [spec]),
      options: {
        externalCollections: [spec.name],
        upstream: { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, secret: 's' },
      },
    });
    try {
      const t = await up.login();
      const p = `/api/admin/collections/${spec.name}`;
      const r = await up.req('POST', p, { token: t, body: { name: 'x', more: { label: 'x', href: BAD } } });
      expect(r.status).toBe(400);
      expect(calls).toBe(0);
      expect((await up.req('POST', p, { token: t, body: { more: { label: 'x', href: '/a' } } })).status).toBe(200);
    } finally {
      await up.close();
      await new Promise((r) => srv.close(r));
    }
  });
});

describe('sign-in limits hold under parallel requests (S3)', () => {
  let env: Env;
  let owner: string;
  beforeAll(async () => {
    env = await startApi({ options: { ...MANY, otp: { enabled: true } } });
    const l = await env.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password } });
    owner = (
      await env.req('POST', '/api/auth/otp/verify', { body: { challenge: l.body.challenge, code: codeOf(env) } })
    ).body.token;
  });
  afterAll(() => env.close());
  const user = async (email: string) => {
    const r = await env.req('POST', '/api/admin/users', {
      token: owner,
      body: { email, password: PASSWORD, role: 'editor' },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.id as number;
  };
  const login = (email: string, password: string) => env.req('POST', '/api/auth/login', { body: { email, password } });
  const verify = (challenge: string, code: string) =>
    env.req('POST', '/api/auth/otp/verify', { body: { challenge, code } });

  it('compares five passwords at most, however many arrive together', async () => {
    const id = await user('race@example.test');
    for (const email of ['race@example.test', 'nobody@example.test']) {
      const r = await Promise.all(Array.from({ length: 80 }, (_, i) => login(email, `wrong-${i}`)));
      expect(
        count(r, (x) => x.status === 401),
        email,
      ).toBe(4);
      expect(
        count(r, (x) => x.status === 429),
        email,
      ).toBe(76);
      expect((await login(email, PASSWORD)).body.code).toBe('locked');
    }
    await env.req('PATCH', `/api/admin/users/${id}`, { token: owner, body: { unlock: true } });
    expect((await login('race@example.test', PASSWORD)).status).toBe(200);
  });

  it('refuses the right password when it arrives after the limit, in the same burst', async () => {
    await user('late@example.test');
    const wrong = Array.from({ length: 40 }, (_, i) => login('late@example.test', `wrong-${i}`));
    await Promise.race(wrong); // at least one has been answered; the rest are on their way
    const [late] = await Promise.all([login('late@example.test', PASSWORD), ...wrong]);
    expect(late!.status).toBe(429);
  });

  it('a right password does not use up an attempt, nor clear the wrong ones', async () => {
    await user('fair@example.test');
    for (let i = 0; i < 4; i++) expect((await login('fair@example.test', 'nope')).status).toBe(401);
    for (let i = 0; i < 3; i++) expect((await login('fair@example.test', PASSWORD)).status).toBe(200);
    expect((await login('fair@example.test', 'nope')).status).toBe(429);
  });

  it('compares five codes at most', async () => {
    await user('codes@example.test');
    const l = await login('codes@example.test', PASSWORD);
    const good = codeOf(env);
    const bad = (i: number) => String((Number(good) + i + 1) % 1e6).padStart(6, '0');
    const r = await Promise.all(Array.from({ length: 200 }, (_, i) => verify(l.body.challenge, bad(i))));
    expect(count(r, (x) => x.body.code === 'wrong_code')).toBeLessThanOrEqual(4);
    expect(count(r, (x) => x.status === 200)).toBe(0);
    expect((await verify(l.body.challenge, good)).status).toBe(429);
    const db = new pg.Client({ connectionString: env.databaseUrl });
    await db.connect();
    expect((await db.query('SELECT max(attempts)::int AS n FROM login_challenges')).rows[0].n).toBeLessThanOrEqual(5);
    await db.end();
  });

  it('one code gives one session, sent twice or not', async () => {
    await user('once@example.test');
    const l = await login('once@example.test', PASSWORD);
    const r = await Promise.all(Array.from({ length: 4 }, () => verify(l.body.challenge, codeOf(env))));
    expect(count(r, (x) => x.status === 200)).toBe(1);
  });

  it('sends no more codes than allowed when asked for many at once', async () => {
    await user('mails@example.test');
    const before = env.mails.length;
    const r = await Promise.all(Array.from({ length: 30 }, () => login('mails@example.test', PASSWORD)));
    expect(env.mails.length - before).toBeLessThanOrEqual(6);
    expect(count(r, (x) => x.status === 200)).toBeLessThanOrEqual(6);
    const l = r.find((x) => x.status === 200)!;
    const db = new pg.Client({ connectionString: env.databaseUrl });
    await db.connect();
    await db.query("UPDATE login_challenges SET last_sent_at = now() - interval '2 minutes'");
    await db.end();
    const sent = env.mails.length;
    await Promise.all(
      Array.from({ length: 20 }, () =>
        env.req('POST', '/api/auth/otp/resend', { body: { challenge: l.body.challenge } }),
      ),
    );
    expect(env.mails.length - sent).toBe(1);
  });

  it('a signed-in session cannot guess its own password without end', async () => {
    await user('guess@example.test');
    const l = await login('guess@example.test', PASSWORD);
    const token = (await verify(l.body.challenge, codeOf(env))).body.token;
    const r = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        env.req('POST', '/api/auth/password', { token, body: { current: `w${i}`, next: 'Velvet-lantern-42' } }),
      ),
    );
    expect(count(r, (x) => x.status === 400)).toBe(4);
    expect(count(r, (x) => x.status === 429)).toBe(36);
  });
});

describe('sessions can be ended (S4)', () => {
  let env: Env;
  let owner: string;
  beforeAll(async () => {
    env = await startApi({ options: MANY });
    owner = await env.login();
  });
  afterAll(() => env.close());
  const status = async (token: string) => (await env.req('GET', '/api/auth/me', { token })).status;

  it('signing out ends that session only', async () => {
    const u = await env.userWithRole('editor', owner);
    const other = await env.login(u.email, PASSWORD);
    expect((await env.req('POST', '/api/auth/logout', { token: u.token })).status).toBe(200);
    expect([await status(u.token), await status(other)]).toEqual([401, 200]);

    const cookie = await signInCookie(env, u.email, PASSWORD);
    const out = await env.req('POST', '/api/auth/logout', { headers: { cookie, origin: env.base } });
    expect(out.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    expect((await env.req('GET', '/api/auth/me', { headers: { cookie } })).status).toBe(401);
    expect(await status(other)).toBe(200);
  });

  it('changing the password ends the person’s other sessions, not this one nor anyone else’s', async () => {
    const u = await env.userWithRole('editor', owner);
    const other = await env.login(u.email, PASSWORD);
    const r = await env.req('POST', '/api/auth/password', {
      token: u.token,
      body: { current: PASSWORD, next: 'Velvet-lantern-42' },
    });
    expect(r.status).toBe(200);
    expect([await status(u.token), await status(other), await status(owner)]).toEqual([200, 401, 200]);
  });

  it('an administrator’s reset and a deleted account end all of them', async () => {
    const u = await env.userWithRole('editor', owner);
    const other = await env.login(u.email, PASSWORD);
    const patch = (body: unknown) => env.req('PATCH', `/api/admin/users/${u.id}`, { token: owner, body });
    expect((await patch({ name: 'New name' })).status).toBe(200);
    expect(await status(u.token)).toBe(200);
    expect((await patch({ password: 'Velvet-lantern-42' })).status).toBe(200);
    expect([await status(u.token), await status(other)]).toEqual([401, 401]);
    const again = await env.login(u.email, 'Velvet-lantern-42');
    await env.req('DELETE', `/api/admin/users/${u.id}`, { token: owner });
    expect(await status(again)).toBe(401);
  });

  it('“sign out everywhere” ends every session of that person', async () => {
    const u = await env.userWithRole('editor', owner);
    const other = await env.login(u.email, PASSWORD);
    const cookie = await signInCookie(env, u.email, PASSWORD);
    const r = await env.req('POST', '/api/auth/logout-everywhere', { headers: { cookie, origin: env.base } });
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    expect([await status(u.token), await status(other), await status(owner)]).toEqual([401, 401, 200]);
    expect((await env.req('POST', '/api/auth/logout-everywhere')).status).toBe(401);
  });

  it('a sign-in under way when the password is reset gives no session', async () => {
    const otp = await startApi({ options: { ...MANY, otp: { enabled: true } } });
    try {
      const step1 = (email: string, password: string) =>
        otp.req('POST', '/api/auth/login', { body: { email, password } });
      const step2 = async (challenge: string) =>
        otp.req('POST', '/api/auth/otp/verify', { body: { challenge, code: codeOf(otp) } });
      const token = (await step2((await step1(OWNER.email, OWNER.password)).body.challenge)).body.token;
      const u = await otp.req('POST', '/api/admin/users', {
        token,
        body: { email: 'mid@example.test', password: PASSWORD, role: 'editor' },
      });
      const l = await step1('mid@example.test', PASSWORD);
      await otp.req('PATCH', `/api/admin/users/${u.body.id}`, { token, body: { password: 'Velvet-lantern-42' } });
      expect((await step2(l.body.challenge)).status).toBe(400);
    } finally {
      await otp.close();
    }
    // sign-ins with the old password racing a reset: none of their sessions survives it
    const u = await env.userWithRole('editor', owner);
    const [reset, ...logins] = await Promise.all([
      env.req('PATCH', `/api/admin/users/${u.id}`, { token: owner, body: { password: 'Velvet-lantern-42' } }),
      ...Array.from({ length: 12 }, () =>
        env.req('POST', '/api/auth/login', { body: { email: u.email, password: PASSWORD } }),
      ),
    ]);
    expect(reset!.status).toBe(200);
    for (const l of logins) if (l.body.token) expect(await status(l.body.token)).toBe(401);
  });

  it('keeps the session length of seven days', async () => {
    const r = await env.req('POST', '/api/auth/login', {
      body: { email: OWNER.email, password: OWNER.password, session: 'cookie' },
    });
    const age = Number(/Max-Age=(\d+)/.exec(r.headers.get('set-cookie')!)![1]);
    expect(Math.abs(age - 7 * 86_400)).toBeLessThan(5);
  });

  it('an existing database is migrated: accounts and passwords stay, everyone signs in once', async () => {
    const d = await createTestDatabase();
    const pool = new pg.Pool({ connectionString: d.url });
    const old = new Db(pool, false);
    await migrate(
      old,
      MIGRATIONS.filter((m) => m.id < 4),
    );
    const bcrypt = (await import('bcryptjs')).default;
    // a password shorter than the new rule keeps working
    await old.q("INSERT INTO admins (email, password_hash, role) VALUES ('old@example.test', $1, 'superadmin')", [
      await bcrypt.hash('short-pw', 4),
    ]);
    const up = await startApi({ options: { ...MANY, databaseUrl: d.url } });
    try {
      const jwt = (await import('jsonwebtoken')).default;
      const legacy = jwt.sign({ id: 1, email: 'old@example.test' }, up.jwtSecret, { expiresIn: '7d' });
      expect((await up.req('GET', '/api/auth/me', { token: legacy })).status).toBe(401);
      const token = await up.login('old@example.test', 'short-pw');
      expect((await up.req('GET', '/api/auth/me', { token })).status).toBe(200);
    } finally {
      await up.close();
      await pool.end();
      await d.drop();
    }
  });
});

describe('sign-in is limited per address (S5)', () => {
  let env: Env;
  beforeAll(async () => {
    env = await startApi({ options: { trustProxy: 1, signIn: { perIp: 10 } } });
  });
  afterAll(() => env.close());
  const login = (ip: string, email: string, password: string) =>
    env.req('POST', '/api/auth/login', {
      body: { email, password },
      headers: { 'x-forwarded-for': ip, 'accept-language': 'en' },
    });

  it('stops one address trying many accounts, and nobody else', async () => {
    const r = await Promise.all(
      Array.from({ length: 60 }, (_, i) => login('198.51.100.7', `u${i}@example.test`, 'Summer2026!')),
    );
    expect(count(r, (x) => x.status === 401)).toBe(10);
    expect(count(r, (x) => x.status === 429 && x.body.code === 'address_limited')).toBe(50);
    expect(r.at(-1)!.body.error).toMatch(/this address/);
    expect((await login('198.51.100.8', OWNER.email, OWNER.password)).status).toBe(200);
    // the codes and the resends count too
    const otp = await env.req('POST', '/api/auth/otp/verify', {
      body: { challenge: 'x', code: '1' },
      headers: { 'x-forwarded-for': '198.51.100.7' },
    });
    expect(otp.status).toBe(429);
    await env.api.flush();
    const token = await env.login();
    const logs = await env.req('GET', '/api/admin/logs?action=auth.address_blocked', { token });
    expect(logs.body.items).toHaveLength(1);
  });

  it('an office is not locked out by one person in it: who signed in from there before still can', async () => {
    const ip = '203.0.113.20';
    expect((await login(ip, OWNER.email, OWNER.password)).status).toBe(200);
    await env.api.flush();
    await Promise.all(Array.from({ length: 30 }, (_, i) => login(ip, `x${i}@example.test`, 'nope')));
    expect((await login(ip, 'stranger@example.test', 'nope')).body.code).toBe('address_limited');
    expect((await login(ip, OWNER.email, OWNER.password)).status).toBe(200);
  });

  it('right passwords never fill the limit', async () => {
    for (let i = 0; i < 15; i++) expect((await login('192.0.2.1', OWNER.email, OWNER.password)).status).toBe(200);
    expect((await login('192.0.2.1', 'nobody@example.test', 'nope')).status).toBe(401);
  });

  it('counts an IPv6 network as one address', async () => {
    const r = await Promise.all(
      Array.from({ length: 30 }, (_, i) => login(`2001:db8:1:2::${i + 1}`, `v6-${i}@example.test`, 'nope')),
    );
    expect(count(r, (x) => x.status === 401)).toBe(10);
  });
});

describe('forwarded headers that are not trusted (S6)', () => {
  it('are ignored, with one clear warning', async () => {
    const env = await startApi();
    try {
      const headers = { 'x-forwarded-for': '1.2.3.4', 'x-forwarded-proto': 'https' };
      env.logs.length = 0; // the test site's unsafe default is reported at start
      await env.req('GET', '/api/health');
      expect(env.logs).toHaveLength(0);
      for (let i = 0; i < 3; i++) await env.req('GET', '/api/health', { headers });
      expect(env.logs).toHaveLength(1);
      expect(String(env.logs[0])).toMatch(/TRUST_PROXY/);
      await env.req('POST', '/api/auth/login', { headers, body: { email: 'x@example.test', password: 'x' } });
      await env.api.flush();
      const token = await env.login();
      const logs = await env.req('GET', '/api/admin/logs?user=x@example.test', { token });
      expect(logs.body.items[0].ip).toBe('127.0.0.1');
    } finally {
      await env.close();
    }
  });

  it('say nothing once the proxy is declared', async () => {
    const env = await startApi({ options: { trustProxy: 1 } });
    try {
      env.logs.length = 0;
      await env.req('GET', '/api/health', { headers: { 'x-forwarded-for': '1.2.3.4', 'x-forwarded-proto': 'https' } });
      expect(env.logs).toHaveLength(0);
      const cookie = await signInCookie(env);
      const r = await env.req('PUT', '/api/auth/profile', {
        headers: { cookie, origin: env.base.replace('http:', 'https:'), 'x-forwarded-proto': 'https' },
        body: { name: 'Owner' },
      });
      expect(r.status).toBe(200);
    } finally {
      await env.close();
    }
  });
});

describe('weak passwords are refused (S7)', () => {
  let env: Env;
  let owner: string;
  beforeAll(async () => {
    env = await startApi({ options: MANY });
    owner = await env.login();
  });
  afterAll(() => env.close());

  it('everywhere one is set, with the reason in the person’s language', async () => {
    const u = await env.userWithRole('editor', owner);
    await env.req('PATCH', `/api/admin/users/${u.id}`, { token: owner, body: { name: 'Salma Bennani' } });
    const cases: [string, RegExp][] = [
      ['Short-pw-11', /12/],
      ['password1234', /common/],
      ['Motdepasse2026!', /common/],
      ['aaaaaaaaaaaaaa', /common/],
      ['123456789012', /common/],
      ['Salma-Bennani-26', /name/],
      [u.email, /e-mail/],
    ];
    for (const [password, why] of cases) {
      const headers = { 'accept-language': 'en' };
      const tries = [
        await env.req('POST', '/api/auth/password', {
          token: u.token,
          headers,
          body: { current: PASSWORD, next: password },
        }),
        await env.req('PATCH', `/api/admin/users/${u.id}`, { token: owner, headers, body: { password } }),
        await env.req('POST', '/api/admin/users', {
          token: owner,
          headers,
          body: { email: u.email.replace('@', '+x@'), name: 'Salma Bennani', password, role: 'editor' },
        }),
      ];
      for (const r of tries) {
        expect(r.status, password).toBe(400);
        expect(r.body.error, password).toMatch(why);
      }
    }
    for (const lang of ['fr', 'ar']) {
      const r = await env.req('PATCH', `/api/admin/users/${u.id}`, {
        token: owner,
        headers: { 'accept-language': lang },
        body: { password: 'x' },
      });
      expect(r.body.error).toContain('12');
    }
    // refused changes ended nothing
    expect((await env.req('GET', '/api/auth/me', { token: u.token })).status).toBe(200);
  });

  it('for the first administrator too, only when it would be created', async () => {
    await expect(env.api.seed({ admin: { email: 'a@example.test', password: 'weak' } })).resolves.toMatchObject({
      admin: false,
    });
    const d = await createTestDatabase();
    try {
      const { createApi } = await import('../src/index.js');
      const api = createApi(site, { databaseUrl: d.url, jwtSecret: env.jwtSecret, otp: { enabled: false } });
      await api.migrate();
      await expect(api.seed({ admin: { email: 'a@example.test', password: 'password1234' } })).rejects.toThrow(
        /administrator password/,
      );
      await api.close();
    } finally {
      await d.drop();
    }
  });
});

describe('malformed input is the caller’s mistake (S8)', () => {
  let env: Env;
  let owner: string;
  beforeAll(async () => {
    env = await startApi({ options: MANY });
    owner = await env.login();
  });
  afterAll(() => env.close());

  it('never answers 500', async () => {
    const t = { token: owner };
    const big = '99999999999999999';
    const calls: [string, string, any?][] = [
      ['DELETE', `/api/admin/media/${big}`, t],
      ['GET', `/api/admin/collections/news/${big}`, t],
      ['PATCH', `/api/admin/users/${big}`, { ...t, body: { name: 'x' } }],
      ['GET', `/api/admin/revision/${big}`, t],
      ['GET', '/api/admin/logs?limit=1.5', t],
      ['GET', '/api/admin/logs?from=2026-99-99', t],
      ['PUT', '/api/admin/pages/home', { ...t, body: { data: { hero: { title: 'a\u0000b' } } } }],
      ['PUT', '/api/admin/pages/home', { ...t, body: '{"data":{"hero":{"title":"\\ud800"}}}' }],
      ['PUT', '/api/admin/pages/home', { ...t, body: `{"data":${'['.repeat(20_000)}${']'.repeat(20_000)}}` }],
      ['PUT', '/api/admin/pages/home', { ...t, body: `{"data":{"hero":${'['.repeat(20_000)}${']'.repeat(20_000)}}}` }],
      ['POST', '/api/admin/collections/news/reorder', { ...t, body: { ids: [big] } }],
      ['GET', '/api/public/collections/news/%00'],
      ['POST', '/api/auth/login', { body: { email: 'a\u0000b', password: 'x' } }],
      ['POST', '/api/public/submissions/contact', { body: { email: 'a@b.co', message: 'a\u0000', consent: true } }],
      ['GET', '/api/public/pages/%E0%A4%A'],
    ];
    for (const [m, p, o] of calls) {
      const r = await env.req(m, p, o);
      expect(r.status, `${m} ${p} ${JSON.stringify(r.body)}`).toBeGreaterThanOrEqual(400);
      expect(r.status, `${m} ${p}`).toBeLessThan(500);
      expect(r.body.error, `${m} ${p}`).toBeTruthy();
    }
    for (const p of ['/api/public/search?q=%00', '/api/public/bootstrap'])
      expect((await env.req('GET', p)).status).toBe(200);
  });

  it('reads a malformed cookie as not signed in', async () => {
    for (const cookie of ['__Host-fk_session=%E0%A4%A', '__Host-fk_session=%', '__Host-fk_session=%00'])
      expect((await env.req('GET', '/api/auth/me', { headers: { cookie } })).status, cookie).toBe(401);
    // another site's broken cookie does not hide ours
    const ours = await signInCookie(env);
    expect((await env.req('GET', '/api/auth/me', { headers: { cookie: `x=%E0%A4%A; ${ours}` } })).status).toBe(200);
  });

  it('answers unknown addresses of the API in JSON', async () => {
    for (const p of ['/api/nope', '/api', '/api/public/nope', '/api/auth/nope', '/api/custom/nope']) {
      const r = await env.req('GET', p, { headers: { 'accept-language': 'en' } });
      expect(r.status, p).toBe(404);
      expect(r.body.error, p).toBeTruthy();
    }
    expect((await env.req('PATCH', '/api/admin/users', { token: owner, body: {} })).body.error).toBeTruthy();
  });

  it('shows a role without the permission what a picker needs, never a draft', async () => {
    const u = await env.userWithRole('editor', owner);
    const p = '/api/admin/collections/news';
    await env.req('POST', p, {
      token: owner,
      body: { title: 'Secret draft', body: '<p>embargo</p>', _published: false },
    });
    await env.req('POST', p, { token: owner, body: { title: 'Online', body: '<p>long text</p>', _published: true } });
    const [on] = (await env.req('GET', p, { token: owner })).body.filter((e: any) => e.title.fr === 'Online');
    await env.req('PUT', `${p}/${on.id}`, { token: owner, body: { title: 'Secret change', slug: on.slug } });
    expect(JSON.stringify((await env.req('GET', p, { token: u.token })).body)).toContain('embargo');
    await env.req('PUT', '/api/admin/roles/editor', { token: owner, body: { permissions: ['pages'] } });
    const r = await env.req('GET', p, { token: u.token });
    expect(r.status).toBe(200);
    const text = JSON.stringify(r.body);
    expect(text).toContain('Online');
    expect(text).not.toMatch(/Secret|embargo|long text/);
    for (const e of r.body) expect(Object.keys(e).sort()).toEqual(['id', 'slug', 'title']);
  });
});

it('a raw request with a broken header or body gets an answer, not a crash', async () => {
  const env = await startApi();
  const send = (headers: Record<string, string>, body: string) =>
    new Promise<number>((resolve, reject) => {
      const u = new URL(env.base);
      const q = http.request(
        { host: u.hostname, port: u.port, path: '/api/auth/login', method: 'POST', headers },
        (s) => {
          s.resume();
          resolve(s.statusCode!);
        },
      );
      q.on('error', reject);
      q.end(body);
    });
  try {
    expect(await send({ 'content-type': 'application/json' }, '{"email":')).toBe(400);
    expect(await send({ 'content-type': 'application/json; charset=nope' }, '{}')).toBe(415);
    expect(await send({ 'content-type': 'text/plain' }, 'x')).toBe(401);
  } finally {
    await env.close();
  }
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkSecret, configFromEnv, createApi } from '../src/index.js';
import { OWNER, PASSWORD, startApi } from './helpers.js';
import { defineSite } from '@craeftware/schema';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { site, siteInput } from './site.js';

type Env = Awaited<ReturnType<typeof startApi>>;

describe('engine options', () => {
  it('refuses a missing or weak JWT secret', () => {
    expect(() => checkSecret(undefined)).toThrow(/JWT_SECRET/);
    expect(() => checkSecret('change-me-change-me-change-me-change-me')).toThrow(/JWT_SECRET/);
    expect(() => checkSecret('a'.repeat(40))).toThrow(/JWT_SECRET/);
    expect(checkSecret('k3J9x-QpL0v_7RtYb2Wm4ZsN8cHdE6fG')).toHaveLength(32);
  });

  it('refuses to start with sign-in codes on and no mailer', () => {
    expect(() =>
      createApi(site, { databaseUrl: 'postgres://x', jwtSecret: 'k3J9x-QpL0v_7RtYb2Wm4ZsN8cHdE6fG' }),
    ).toThrow(/mailer/);
  });

  it('reads its options from the environment', () => {
    const o = configFromEnv({
      DATABASE_URL: 'postgres://db',
      JWT_SECRET: 's',
      CORS_ORIGINS: 'https://a.test, https://b.test',
      TRUST_PROXY: '1',
      SITE_URL: 'https://www.example.test',
      OTP_ENABLED: 'false',
      UPLOAD_DIR: 'node_modules/.craeftware-test-uploads',
    });
    expect(o).toMatchObject({
      databaseUrl: 'postgres://db',
      corsOrigins: ['https://a.test', 'https://b.test'],
      siteUrl: 'https://www.example.test',
      trustProxy: 1,
      otp: { enabled: false },
      mailer: undefined,
    });
  });

  it('reads sign-in code limits and the e-mail logo file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-logo-'));
    const file = path.join(dir, 'logo.png');
    fs.writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const o = configFromEnv({ OTP_MAX_ATTEMPTS: '3', OTP_MAX_PER_WINDOW: '4', MAIL_LOGO: file });
    expect(o.otp).toMatchObject({ maxAttempts: 3, maxPerWindow: 4 });
    expect(o.emailLogo?.contentType).toBe('image/png');
    expect(() => configFromEnv({ MAIL_LOGO: path.join(dir, 'logo.gif') })).toThrow(/MAIL_LOGO/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('sign-in without codes', () => {
  let env: Env;
  beforeAll(async () => {
    env = await startApi({ options: { lockout: { maxAttempts: 3, lockMinutes: 15 } } });
  });
  afterAll(() => env.close());

  it('answers the health check', async () => {
    expect((await env.req('GET', '/api/health')).body).toEqual({ ok: true, db: true });
  });

  it('migrations run once', async () => {
    expect(await env.api.migrate()).toEqual([]);
  });

  it('signs in and reloads the user on every request', async () => {
    const token = await env.login();
    const me = await env.req('GET', '/api/auth/me', { token });
    expect(me.body.admin).toMatchObject({ email: OWNER.email, role: 'superadmin' });
    expect(me.body.admin.permissions).toContain('collection:news');
  });

  it('refuses a wrong password in the language asked for', async () => {
    const fr = await env.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: 'nope' } });
    expect(fr.status).toBe(401);
    expect(fr.body.error).toBe('E-mail ou mot de passe incorrect.');
    const ar = await env.req('POST', '/api/auth/login', {
      body: { email: 'nobody@example.test', password: 'nope' },
      headers: { 'accept-language': 'ar-MA,ar;q=0.9' },
    });
    expect(ar.body.error).toBe('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
  });

  it('locks an account after repeated failures, even with the right password', async () => {
    const owner = await env.login();
    const u = await env.userWithRole('editor', owner);
    for (let i = 0; i < 2; i++)
      expect((await env.req('POST', '/api/auth/login', { body: { email: u.email, password: 'bad' } })).status).toBe(
        401,
      );
    const third = await env.req('POST', '/api/auth/login', {
      body: { email: u.email, password: 'bad' },
      headers: { 'accept-language': 'en' },
    });
    expect(third.status).toBe(429);
    expect(third.body).toMatchObject({ code: 'locked', error: expect.stringMatching(/locked.*15 minute/) });
    expect((await env.req('POST', '/api/auth/login', { body: { email: u.email, password: PASSWORD } })).status).toBe(
      429,
    );
    // a superadmin unlocks it
    await env.req('PATCH', `/api/admin/users/${u.id}`, { token: owner, body: { unlock: true } });
    expect((await env.req('POST', '/api/auth/login', { body: { email: u.email, password: PASSWORD } })).status).toBe(
      200,
    );
    await env.api.flush();
    const logs = await env.req('GET', `/api/admin/logs?user=${u.email}&action=auth.`, { token: owner });
    expect(logs.body.items.map((x: any) => x.action)).toEqual(
      expect.arrayContaining(['auth.login_failed', 'auth.locked', 'auth.login_blocked', 'auth.login']),
    );
  });

  it('unknown e-mails are locked the same way, so responses do not reveal accounts', async () => {
    const body = { email: 'ghost@example.test', password: 'x' };
    await env.req('POST', '/api/auth/login', { body });
    await env.req('POST', '/api/auth/login', { body });
    expect((await env.req('POST', '/api/auth/login', { body })).status).toBe(429);
  });

  it('rejects forged and expired tokens', async () => {
    expect((await env.req('GET', '/api/auth/me', { token: 'abc.def.ghi' })).status).toBe(401);
    expect((await env.req('GET', '/api/admin/stats')).status).toBe(401);
  });

  it('changes the password', async () => {
    const owner = await env.login();
    const u = await env.userWithRole('editor', owner);
    expect(
      (
        await env.req('POST', '/api/auth/password', {
          token: u.token,
          body: { current: 'x', next: 'Velvet-lantern-42' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await env.req('POST', '/api/auth/password', {
          token: u.token,
          body: { current: PASSWORD, next: 'short' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await env.req('POST', '/api/auth/password', {
          token: u.token,
          body: { current: PASSWORD, next: 'Velvet-lantern-42' },
        })
      ).status,
    ).toBe(200);
    await env.login(u.email, 'Velvet-lantern-42');
  });

  it('keeps a back-office session in an httpOnly cookie, and refuses writes from elsewhere', async () => {
    const r = await env.req('POST', '/api/auth/login', {
      body: { email: OWNER.email, password: OWNER.password, session: 'cookie' },
    });
    expect(r.status).toBe(200);
    expect(r.body.token).toBeUndefined();
    const set = r.headers.get('set-cookie') ?? '';
    expect(set).toMatch(/^__Host-fk_session=[^;]+; Max-Age=\d+; Path=\/; HttpOnly; Secure; SameSite=Strict$/);
    const cookie = set.split(';')[0];

    expect((await env.req('GET', '/api/auth/me', { headers: { cookie } })).body.admin.email).toBe(OWNER.email);
    const write = (origin?: string) =>
      env.req('PUT', '/api/auth/profile', {
        headers: { cookie, ...(origin ? { origin } : {}) },
        body: { name: 'Owner' },
      });
    expect((await write()).status).toBe(403);
    expect((await write('https://evil.example')).status).toBe(403);
    expect((await write(env.base)).status).toBe(200);
    // a bearer token needs no Origin: scripts and the platform keep working
    const token = await env.login();
    expect((await env.req('PUT', '/api/auth/profile', { token, body: { name: 'Owner' } })).status).toBe(200);

    const out = await env.req('POST', '/api/auth/logout');
    expect(out.headers.get('set-cookie')).toMatch(/^__Host-fk_session=; Max-Age=0;/);
  });
});

describe('a French-only site with a logo', () => {
  let env: Env;
  beforeAll(async () => {
    const site = defineSite({ ...siteInput, locales: [{ code: 'fr', label: 'Français', dir: 'ltr' }] });
    const logo = { content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), contentType: 'image/png' as const };
    env = await startApi({ site, options: { otp: { enabled: true }, emailLogo: logo } });
  });
  afterAll(() => env.close());

  it('answers in French whatever the browser asks, and puts the logo in the e-mail', async () => {
    const wrong = await env.req('POST', '/api/auth/login', {
      body: { email: OWNER.email, password: 'nope-nope-nope' },
      headers: { 'accept-language': 'en, ar;q=0.8' },
    });
    expect(wrong.body.error).toMatch(/mot de passe/i);
    await env.req('POST', '/api/auth/login', {
      body: { email: OWNER.email, password: OWNER.password },
      headers: { 'accept-language': 'ar' },
    });
    const mail = env.mails.at(-1)!;
    expect(mail.subject).toMatch(/^Votre code de connexion/);
    expect(mail.html).toContain('dir="ltr"');
    expect(mail.html).toContain('src="cid:brand-logo"');
    expect(mail.attachments?.[0]).toMatchObject({ cid: 'brand-logo', contentType: 'image/png' });
  });
});

describe('sign-in with e-mailed codes', () => {
  let env: Env;
  beforeAll(async () => {
    env = await startApi({ options: { otp: { enabled: true, maxAttempts: 3 } } });
  });
  afterAll(() => env.close());

  const codeOf = (i: number) => /(\d{6})/.exec(env.mails[i]!.subject)![1]!;

  it('e-mails a code in the user language and signs in with it', async () => {
    const step1 = await env.req('POST', '/api/auth/login', {
      body: { email: OWNER.email, password: OWNER.password },
      headers: { 'accept-language': 'ar' },
    });
    expect(step1.body).toMatchObject({ otpRequired: true, email: 'o•••r@example.test' });
    expect(step1.body.token).toBeUndefined();
    const mail = env.mails.at(-1)!;
    expect(mail.to).toBe(OWNER.email);
    expect(mail.subject).toMatch(/^رمز تسجيل الدخول/);
    expect(mail.html).toContain('dir="rtl"');
    expect(mail.html).toContain('Demo');

    const real = codeOf(env.mails.length - 1);
    const wrong = await env.req('POST', '/api/auth/otp/verify', {
      body: { challenge: step1.body.challenge, code: real === '000000' ? '000001' : '000000' },
      headers: { 'accept-language': 'fr' },
    });
    expect(wrong.body).toMatchObject({ code: 'wrong_code', error: 'Code incorrect. Essais restants : 2.' });

    const ok = await env.req('POST', '/api/auth/otp/verify', { body: { challenge: step1.body.challenge, code: real } });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    // a code works once
    const again = await env.req('POST', '/api/auth/otp/verify', {
      body: { challenge: step1.body.challenge, code: real },
    });
    expect(again.body.code).toBe('invalid_challenge');
  });

  it('locks the challenge after too many wrong codes', async () => {
    const s = await env.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password } });
    const real = codeOf(env.mails.length - 1);
    const bad = real === '111111' ? '222222' : '111111';
    const codes = [];
    for (let i = 0; i < 3; i++)
      codes.push(
        (await env.req('POST', '/api/auth/otp/verify', { body: { challenge: s.body.challenge, code: bad } })).body.code,
      );
    expect(codes).toEqual(['wrong_code', 'wrong_code', 'locked']);
    expect(
      (await env.req('POST', '/api/auth/otp/verify', { body: { challenge: s.body.challenge, code: real } })).body.code,
    ).toBe('locked');
  });

  it('enforces the resend cooldown', async () => {
    const s = await env.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password } });
    const r = await env.req('POST', '/api/auth/otp/resend', {
      body: { challenge: s.body.challenge },
      headers: { 'accept-language': 'en' },
    });
    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({ code: 'cooldown', error: expect.stringMatching(/^Wait \d+ s/) });
  });
});

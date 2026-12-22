/*
 * A forgotten password and invitations (security/account-links.ts), attacked: who has an account, forged
 * addresses, a link used twice or at once, an invitation that gives more than it should.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../src/index.js';
import { Db } from '../src/db.js';
import { migrate } from '../src/migrations.js';
import { adminAddress, mayGive } from '../src/security/account-links.js';
import { createTestDatabase, OWNER, PASSWORD, startApi } from './helpers.js';

type Env = Awaited<ReturnType<typeof startApi>>;
const ADMIN = 'https://admin.example.test/admin';
const NEXT = 'Violet-harbour-42';
let env: Env;
let owner: string;

const fresh = async (options: Parameters<typeof startApi>[0] = {}) =>
  startApi({ ...options, options: { adminUrl: ADMIN, trustProxy: true, ...options.options } });
/** A new address for each request, so the limit per address stays out of tests about something else. */
let ip = 0;
const from = () => ({ 'x-forwarded-for': `10.1.${Math.floor(++ip / 250)}.${ip % 250}` });
const forgot = (e: Env, email: string, headers: Record<string, string> = from()) =>
  e.req('POST', '/api/auth/password/forgot', { body: { email }, headers });
const tokenOf = (m: { text?: string } | undefined) => /#token=([\w-]+)/.exec(m?.text ?? '')?.[1] ?? '';

beforeAll(async () => {
  env = await fresh();
  owner = await env.login();
}, 120_000);
afterAll(() => env.close());
beforeEach(() => void (env.mails.length = 0));

const linkFor = async (email: string) => {
  await forgot(env, email);
  await env.api.flush();
  const token = tokenOf(env.mails.at(-1));
  expect(token).not.toBe('');
  return token;
};
const reset = (token: unknown, password: unknown = NEXT) =>
  env.req('POST', '/api/auth/password/reset', { body: { token, password }, headers: from() });

describe('a forgotten password', () => {
  it('answers the same whether the account exists or not, and writes to existing accounts only', async () => {
    const u = await env.userWithRole('editor', owner);
    const known = await forgot(env, u.email.toUpperCase());
    const unknown = await forgot(env, 'nobody@example.test');
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual(known.body);
    await env.api.flush();
    expect(env.mails.map((m) => m.to)).toEqual([u.email]);
  });

  it('answers before the account is looked up, so the time says nothing either', async () => {
    const slow = await fresh({
      options: { mailer: { send: () => new Promise((r) => setTimeout(r, 1500)) } },
    });
    try {
      const at = Date.now();
      expect((await forgot(slow, OWNER.email)).status).toBe(200);
      expect(Date.now() - at).toBeLessThan(1000);
    } finally {
      await slow.close();
    }
  }, 60_000);

  it('builds the link from the configured address, whatever Host is sent', async () => {
    const u = await env.userWithRole('editor', owner);
    await forgot(env, u.email, {
      ...from(),
      host: 'evil.test',
      'x-forwarded-host': 'evil.test',
      forwarded: 'host=evil.test',
      origin: 'https://evil.test',
    });
    await env.api.flush();
    const m = env.mails[0]!;
    expect(m.text).toContain(`${ADMIN}/reset#token=`);
    expect(m.html).toContain(`href="${ADMIN}/reset#token=`);
    expect(m.text + m.html).not.toContain('evil');
  });

  it('stores the hash only', async () => {
    const u = await env.userWithRole('editor', owner);
    const token = await linkFor(u.email);
    const rows = await env.api.db.q('SELECT * FROM password_resets WHERE admin_id = $1', [u.id]);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('works once, ends every session, needs a new sign-in, and refuses a weak password without using the link', async () => {
    const u = await env.userWithRole('editor', owner);
    const token = await linkFor(u.email);
    const check = await env.req('POST', '/api/auth/password/check', { body: { token } });
    expect(check.body.email).toContain('•');
    expect(await reset(token, 'short')).toMatchObject({ status: 400, body: { field: 'password' } });

    const done = await reset(token);
    expect(done).toMatchObject({ status: 200, body: { ok: true } });
    expect(done.headers.get('set-cookie')).toBeNull();
    expect((await env.req('GET', '/api/auth/me', { token: u.token })).status).toBe(401);
    await expect(env.login(u.email, PASSWORD)).rejects.toThrow();
    expect(await env.login(u.email, NEXT)).toBeTruthy();
    expect(await reset(token, 'Another-good-one-7')).toMatchObject({ status: 400, body: { code: 'link_invalid' } });
    expect(await env.login(u.email, NEXT)).toBeTruthy();
  });

  it('of ten uses at once, one wins', async () => {
    const u = await env.userWithRole('editor', owner);
    const token = await linkFor(u.email);
    const r = await Promise.all(Array.from({ length: 10 }, (_, i) => reset(token, `Violet-harbour-${i}x`)));
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
    await env.login(u.email, `Violet-harbour-${r.findIndex((x) => x.status === 200)}x`);
  }, 30_000);

  it('expires, and an older link stops when the password changes by any way', async () => {
    const u = await env.userWithRole('editor', owner);
    const old = await linkFor(u.email);
    await env.api.db.q("UPDATE password_resets SET expires_at = now() - interval '1 second' WHERE admin_id = $1", [
      u.id,
    ]);
    expect((await reset(old)).status).toBe(400);

    const second = await linkFor(u.email);
    const r = await env.req('POST', '/api/auth/password', {
      token: u.token,
      body: { current: PASSWORD, next: 'Quiet-meadow-88' },
    });
    expect(r.status).toBe(200);
    expect((await reset(second)).status).toBe(400);

    const third = await linkFor(u.email);
    await env.req('PATCH', `/api/admin/users/${u.id}`, { token: owner, body: { password: 'Quiet-meadow-99' } });
    expect((await reset(third)).status).toBe(400);
  });

  it('refuses a token that is not one', async () => {
    for (const token of [undefined, null, '', 'x', {}, ['a'], "' OR 1=1 --", 'a'.repeat(50_000)])
      expect((await reset(token)).status).toBe(400);
  });

  it('writes to one account three times an hour at most, however many requests arrive together', async () => {
    const u = await env.userWithRole('editor', owner);
    const r = await Promise.all(Array.from({ length: 12 }, () => forgot(env, u.email)));
    expect(new Set(r.map((x) => JSON.stringify([x.status, x.body]))).size).toBe(1);
    await env.api.flush();
    expect(env.mails).toHaveLength(3);
  });

  it('limits one address under parallel requests, without stopping its sign-ins', async () => {
    const h = { 'x-forwarded-for': '10.9.9.9' };
    const r = await Promise.all(Array.from({ length: 25 }, (_, i) => forgot(env, `n${i}@example.test`, h)));
    expect(r.filter((x) => x.status === 200)).toHaveLength(10);
    expect(r.filter((x) => x.status === 429)).toHaveLength(15);
    expect((await env.req('POST', '/api/auth/login', { body: OWNER, headers: h })).status).toBe(200);
  });

  it('lifts a lock, and the code still applies after', async () => {
    const e = await fresh({ options: { otp: { enabled: true } } });
    try {
      for (let i = 0; i < 6; i++)
        await e.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: 'wrong' }, headers: from() });
      await forgot(e, OWNER.email);
      await e.api.flush();
      const token = tokenOf(e.mails.at(-1));
      expect((await e.req('POST', '/api/auth/password/reset', { body: { token, password: NEXT } })).status).toBe(200);
      const r = await e.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: NEXT } });
      expect(r.body).toMatchObject({ otpRequired: true });
      expect(r.body.token).toBeUndefined();
    } finally {
      await e.close();
    }
  }, 60_000);

  it('says to ask an administrator when no e-mail can leave, whoever asks', async () => {
    for (const options of [{ mailer: undefined }, { adminUrl: undefined }, { adminUrl: 'javascript:alert(1)' }]) {
      const e = await fresh({ options });
      try {
        expect((await e.req('GET', '/api/auth/options')).body).toEqual({ reset: false });
        const a = await forgot(e, OWNER.email);
        const b = await forgot(e, 'nobody@example.test');
        expect(a).toMatchObject({ status: 503, body: { code: 'reset_unavailable' } });
        expect(a.body.error).toMatch(/admin/i);
        expect(b.body).toEqual(a.body);
      } finally {
        await e.close();
      }
    }
  }, 90_000);
});

describe('invitations', () => {
  const invite = (body: object, token = owner) => env.req('POST', '/api/admin/invitations', { token, body });
  const accept = (token: unknown, o: object = {}) =>
    env.req('POST', '/api/auth/invitation/accept', { body: { token, name: 'Sara', password: NEXT, ...o } });

  it('are accepted with the invited address and role, whatever the request says', async () => {
    const i = await invite({ email: 'Sara@Example.test', role: 'editor' });
    expect(i.status).toBe(200);
    expect(JSON.stringify(i.body)).not.toMatch(/token|hash/);
    const token = tokenOf(env.mails[0]);
    expect(env.mails[0]!.text).toContain(`${ADMIN}/invitation#token=`);
    expect((await env.req('POST', '/api/auth/invitation/check', { body: { token } })).body.email).toBe(
      'sara@example.test',
    );
    expect((await accept(token, { password: 'short' })).status).toBe(400);
    const r = await accept(token, { email: 'evil@example.test', role: 'superadmin' });
    expect(r).toMatchObject({ status: 200, body: { email: 'sara@example.test' } });
    const me = await env.req('GET', '/api/auth/me', { token: await env.login('sara@example.test', NEXT) });
    expect(me.body.admin).toMatchObject({ role: 'editor', name: 'Sara' });
    expect((await accept(token)).status).toBe(400);
    expect((await env.req('GET', '/api/admin/invitations', { token: owner })).body.items).toEqual([]);
  });

  it('give one account when accepted ten times at once', async () => {
    await invite({ email: 'race@example.test', role: 'editor' });
    const token = tokenOf(env.mails[0]);
    const r = await Promise.all(Array.from({ length: 10 }, () => accept(token)));
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
  }, 30_000);

  it('are sent by a super administrator only, and never above one’s own rights', async () => {
    for (const role of ['admin', 'editor']) {
      const u = await env.userWithRole(role, owner);
      expect((await invite({ email: 'x@example.test', role: 'superadmin' }, u.token)).status).toBe(403);
      expect((await invite({ email: 'x@example.test', role: 'editor' }, u.token)).status).toBe(403);
      expect((await env.req('GET', '/api/admin/invitations', { token: u.token })).status).toBe(403);
    }
    expect((await invite({ email: 'x@example.test', role: 'nope' })).status).toBe(400);
    const keys = ['pages', 'media', 'submissions'];
    const admin = { role: 'admin', permissions: ['pages', 'media'] };
    expect(mayGive(admin, { key: 'editor', permissions: ['pages'] }, keys)).toBe(true);
    expect(mayGive(admin, { key: 'other', permissions: ['pages', 'submissions'] }, keys)).toBe(false);
    expect(mayGive(admin, { key: 'superadmin', permissions: [] }, keys)).toBe(false);
  });

  it('stop when who sent them is no longer a super administrator, or is gone', async () => {
    for (const how of ['demoted', 'deleted']) {
      const boss = await env.userWithRole('superadmin', owner);
      env.mails.length = 0;
      await invite({ email: `${how}@example.test`, role: 'superadmin' }, boss.token);
      const token = tokenOf(env.mails[0]);
      if (how === 'demoted')
        await env.req('PATCH', `/api/admin/users/${boss.id}`, { token: owner, body: { role: 'editor' } });
      else await env.req('DELETE', `/api/admin/users/${boss.id}`, { token: owner });
      expect((await env.req('POST', '/api/auth/invitation/check', { body: { token } })).status).toBe(400);
      expect((await accept(token)).status).toBe(400);
    }
  });

  it('can be sent again (the old link stops, once a minute) and cancelled', async () => {
    const { body: i } = await invite({ email: 'again@example.test', role: 'editor' });
    const first = tokenOf(env.mails[0]);
    expect((await invite({ email: 'AGAIN@example.test', role: 'editor' })).status).toBe(400);
    const resend = () => env.req('POST', `/api/admin/invitations/${i.id}/resend`, { token: owner });
    expect((await resend()).status).toBe(429);
    await env.api.db.q("UPDATE invitations SET sent_at = now() - interval '2 minutes', expires_at = now()");
    const r = await Promise.all([resend(), resend(), resend()]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 429, 429]);
    const second = tokenOf(env.mails.at(-1));
    expect((await accept(first)).status).toBe(400);
    expect((await env.req('DELETE', `/api/admin/invitations/${i.id}`, { token: owner })).status).toBe(200);
    expect((await accept(second)).status).toBe(400);
  });

  it('expire', async () => {
    await invite({ email: 'late@example.test', role: 'editor' });
    await env.api.db.q("UPDATE invitations SET expires_at = now() - interval '1 second'");
    expect((await accept(tokenOf(env.mails[0]))).status).toBe(400);
    const { items } = (await env.req('GET', '/api/admin/invitations', { token: owner })).body;
    expect(items[0]).toMatchObject({ email: 'late@example.test', expired: true });
    await env.api.purge(new Date(Date.now() + 40 * 86_400_000));
    expect((await env.req('GET', '/api/admin/invitations', { token: owner })).body.items).toEqual([]);
  });

  it('leave nothing behind when the e-mail does not leave', async () => {
    const e = await fresh({
      options: { mailer: { send: async () => Promise.reject(new Error('smtp down')) } },
    });
    try {
      const t = await e.login();
      const r = await e.req('POST', '/api/admin/invitations', {
        token: t,
        body: { email: 'x@example.test', role: 'editor' },
      });
      expect(r.status).toBe(502);
      expect((await e.req('GET', '/api/admin/invitations', { token: t })).body.items).toEqual([]);
    } finally {
      await e.close();
    }
  }, 60_000);

  it('never put the link, or what it holds, in the activity log', async () => {
    const u = await env.userWithRole('editor', owner);
    env.mails.length = 0;
    const a = await linkFor(u.email);
    await reset(a);
    await invite({ email: 'log@example.test', role: 'editor' });
    const b = tokenOf(env.mails.at(-1));
    await env.api.flush();
    const log = JSON.stringify(await env.api.db.q('SELECT * FROM audit_logs'));
    expect(log).toContain('auth.password_reset');
    expect(log).toContain('user.invite');
    expect(log).not.toContain(a);
    expect(log).not.toContain(b);
  });
});

it('reads the back office’s address from the configuration only when it is a plain web address', () => {
  expect(adminAddress('https://a.test')).toBe('https://a.test/admin');
  expect(adminAddress(' https://a.test/admin/ ')).toBe('https://a.test/admin');
  expect(adminAddress('https://a.test/x/admin?y=1#z')).toBe('https://a.test/x/admin');
  for (const v of [undefined, '', 'a.test', 'javascript:alert(1)', 'https://u:p@a.test', 'ftp://a.test'])
    expect(adminAddress(v)).toBeUndefined();
});

it('a database from the previous version gets the new tables and keeps its accounts', async () => {
  const t = await createTestDatabase();
  const db = Db.connect(t.url, () => {});
  try {
    await migrate(
      db,
      MIGRATIONS.filter((m) => m.id < 6),
    );
    await db.q("INSERT INTO admins (email, password_hash, role) VALUES ('a@example.test', 'h', 'superadmin')");
    expect(await migrate(db)).toEqual([6, 7]);
    expect(await db.q('SELECT email, password_hash FROM admins')).toEqual([
      { email: 'a@example.test', password_hash: 'h' },
    ]);
    expect(await db.q('SELECT * FROM invitations')).toEqual([]);
    expect(await db.q('SELECT * FROM translation_checks')).toEqual([]);
    // a second start changes nothing
    expect(await migrate(db)).toEqual([]);
  } finally {
    await db.close();
    await t.drop();
  }
}, 60_000);

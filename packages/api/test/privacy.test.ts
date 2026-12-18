/*
 * Law 09-08 (DECISIONS.md D21): notices, consent proof, retention, the rights of the people who
 * send forms, and the register.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi } from './helpers.js';

let env: Awaited<ReturnType<typeof startApi>>;
let owner: string;
beforeAll(async () => {
  env = await startApi({ options: { submissions: { perIp: 200, global: 500, windowMs: 60_000 } } });
  owner = await env.login();
});
afterAll(() => env.close());

const send = (type: string, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  env.req('POST', `/api/public/submissions/${type}`, { body, headers });
const latest = async (type: string) =>
  (await env.req('GET', `/api/admin/submissions?type=${type}`, { token: owner })).body[0];

describe('the notice shown with a form (art. 5)', () => {
  it('says who, why, on what basis, how long, the CNDP receipt and how to use one’s rights', async () => {
    const fr = (await env.req('GET', '/api/public/forms/contact/notice?locale=fr')).body;
    expect(fr).toMatchObject({
      locale: 'fr',
      controller: { name: 'Demo SARL', email: 'privacy@example.test' },
      purpose: 'Répondre à vos messages',
      legalBasis: 'consent',
      legalBasisText: 'votre consentement',
      retention: 'Vos données sont conservées 1 an après notre dernier échange.',
      cndpReceipt: 'D-TEST-1/2026',
      consentRequired: true,
      consentText: 'J’accepte d’être recontacté.',
      version: expect.stringMatching(/^[0-9a-f]{16}$/),
    });
    expect(fr.rights).toContain('privacy@example.test');
    expect(fr.cndpText).toContain('D-TEST-1/2026');

    const ar = (await env.req('GET', '/api/public/forms/contact/notice?locale=ar')).body;
    expect(ar).toMatchObject({ locale: 'ar', purpose: 'الرد على رسائلكم', consentText: 'أوافق على التواصل معي.' });
    expect(ar.version).not.toBe(fr.version);

    const news = (await env.req('GET', '/api/public/forms/newsletter/notice?locale=en')).body;
    expect(news.retention).toBe('Your data is kept until you unsubscribe.');
    const builder = (await env.req('GET', '/api/public/forms/form/notice?locale=en')).body;
    expect(builder).toMatchObject({ purpose: 'Answer your request', consentRequired: true });
    expect((await env.req('GET', '/api/public/forms/nope/notice')).status).toBe(404);
  });
});

describe('consent (art. 4)', () => {
  it('refuses a form sent without its consent box ticked', async () => {
    const r = await send('contact', { email: 'x@example.test', consent: 'yes' }, { 'accept-language': 'en' });
    expect(r.status).toBe(400);
    expect(r.body.fields).toEqual({ consent: 'Tick the box to send the form.' });
  });

  it('refuses a consent given on terms that have changed since', async () => {
    const r = await send('contact', { email: 'x@example.test', consent: true, consentVersion: 'old' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('consent_changed');
  });

  it('keeps the declared fields only, and proof of what the person agreed to', async () => {
    const notice = (await env.req('GET', '/api/public/forms/contact/notice?locale=ar')).body;
    const r = await send('contact?locale=ar', {
      email: 'Amina@Example.test',
      message: 'سلام',
      phone: '0600000000',
      consent: true,
      consentVersion: notice.version,
    });
    expect(r.body.ok).toBe(true);
    const row = await latest('contact');
    expect(row.data).toEqual({ email: 'amina@example.test', message: 'سلام', _ref: r.body.ref });
    expect(row).toMatchObject({
      locale: 'ar',
      subject: 'amina@example.test',
      consent: { locale: 'ar', version: notice.version, text: 'أوافق على التواصل معي.' },
      marketing: null,
      unsubscribe_token: null,
    });
    const days = (Date.parse(row.retain_until) - Date.parse(row.created_at)) / 86_400_000;
    expect(Math.round(days)).toBe(365);
  });

  it('requires the declared required fields', async () => {
    const r = await send('membership', { prenom: 'Salma', consent: true });
    expect(Object.keys(r.body.fields).sort()).toEqual(['email', 'nom']);
  });

  it('keeps promotional consent apart, and only when its box was ticked (art. 10)', async () => {
    await send('membership', { prenom: 'Omar', nom: 'Alami', email: 'omar@example.test' });
    const without = await latest('membership');
    expect(without).toMatchObject({ consent: null, marketing: null, retain_until: null });
    await send('membership', { prenom: 'Hind', nom: 'Bennani', email: 'hind@example.test', marketing: true });
    expect((await latest('membership')).marketing).toMatchObject({ text: 'Je veux recevoir les offres des membres.' });
  });

  it('gives each newsletter subscriber an unsubscribe token and no end date', async () => {
    await send('newsletter', { email: 'reader@example.test', consent: true });
    const row = await latest('newsletter');
    expect(row.unsubscribe_token).toMatch(/^[\w-]{32}$/);
    expect(row.retain_until).toBeNull();
  });
});

describe('retention (art. 3)', () => {
  const day = 86_400_000;
  const db = () => env.api.db;
  const at = (days: number) => new Date(Date.now() + days * day);

  it('deletes answers once their time is up, counted from receipt or from the last exchange', async () => {
    await send('contact', { email: 'old@example.test', consent: true });
    const old = await latest('contact');
    // received two years ago, no exchange since
    await db().q(
      "UPDATE submissions SET created_at = now() - interval '730 days', updated_at = now() - interval '730 days' WHERE id = $1",
      [old.id],
    );
    await send('contact', { email: 'busy@example.test', consent: true });
    const busy = await latest('contact');
    await db().q(
      "UPDATE submissions SET created_at = now() - interval '730 days', updated_at = now() - interval '730 days' WHERE id = $1",
      [busy.id],
    );
    // an answer two years ago, but the team wrote back today: the clock restarts
    await env.req('PATCH', `/api/admin/submissions/${busy.id}`, { token: owner, body: { status: 'answered' } });

    const r = await env.api.purge();
    expect(r.deleted).toBeGreaterThanOrEqual(1);
    const ids = (await db().q('SELECT id FROM submissions')).map((x: any) => x.id);
    expect(ids).not.toContain(old.id);
    expect(ids).toContain(busy.id);
  });

  it('starts the clock when the answer reaches its status, and keeps held fields under a legal hold', async () => {
    await send('membership', { prenom: 'Yasmine', nom: 'Tazi', email: 'yasmine@example.test', marketing: true });
    const m = await latest('membership');
    expect(m.retain_until).toBeNull();
    await env.req('PATCH', `/api/admin/submissions/${m.id}`, { token: owner, body: { status: 'closed' } });
    const closed = (await db().one('SELECT retain_until FROM submissions WHERE id = $1', [m.id])) as any;
    expect(Math.round((Date.parse(closed.retain_until) - Date.now()) / day)).toBe(1095);

    // four years later: past the 3 years, inside the 10-year hold
    expect((await env.api.purge(at(4 * 365))).anonymised).toBe(1);
    const held = (await db().one('SELECT * FROM submissions WHERE id = $1', [m.id])) as any;
    expect(held.data).toEqual({ nom: 'Tazi', _ref: m.data._ref });
    expect(held).toMatchObject({ subject: null, marketing: null, retain_until: null });
    // eleven years later: the hold is over
    await env.api.purge(at(11 * 365));
    expect(await db().one('SELECT id FROM submissions WHERE id = $1', [m.id])).toBeNull();
  });

  it('keeps newsletter subscribers until they leave', async () => {
    await send('newsletter', { email: 'loyal@example.test', consent: true });
    const n = await latest('newsletter');
    await env.api.purge(at(20 * 365));
    expect(await db().one('SELECT id FROM submissions WHERE id = $1', [n.id])).not.toBeNull();
  });

  it('removes IPs and browsers from the activity log after a year, and old rows after two', async () => {
    await env.api.flush();
    await db().q(
      `INSERT INTO audit_logs (action, ip, user_agent, created_at) VALUES
       ('test.old', '1.2.3.4', 'UA', now() - interval '400 days'),
       ('test.ancient', '1.2.3.4', 'UA', now() - interval '800 days')`,
    );
    const r = await env.api.purge();
    expect(r.logsAnonymised).toBeGreaterThanOrEqual(1);
    expect(r.logsDeleted).toBeGreaterThanOrEqual(1);
    expect(await db().one("SELECT ip, user_agent FROM audit_logs WHERE action = 'test.old'")).toEqual({
      ip: null,
      user_agent: null,
    });
    expect(await db().one("SELECT id FROM audit_logs WHERE action = 'test.ancient'")).toBeNull();
  });
});

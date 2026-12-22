/*
 * A client's hooks and own routes (DECISIONS.md D40, docs/hooks.md): a `before…` hook changes or
 * refuses a save with its own translated message; a broken or slow one refuses with a reference;
 * `after…` hooks see what was stored and never undo it; /api/custom/ routes keep the engine's guards.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineHooks, defineRoutes, HookError, type HookName } from '../src/index.js';
import { startApi } from './helpers.js';

const seen: { name: HookName; args: any }[] = [];
const hooks = defineHooks({
  'entry.beforeSave': ({ collection, data }) => {
    if (collection !== 'news') return;
    if (/interdit/i.test(JSON.stringify(data.title ?? '')))
      throw new HookError(
        { fr: 'Ce titre est refusé.', en: 'This title is refused.', ar: 'هذا العنوان مرفوض.' },
        'title',
      );
    if (/panne/i.test(JSON.stringify(data.title ?? ''))) throw new Error('the CRM is down');
    if (/lent/i.test(JSON.stringify(data.title ?? ''))) return new Promise(() => {}); // never answers
    return { ...data, summary: { fr: 'Résumé ajouté par le client' } };
  },
  'entry.beforePublish': ({ data }) => {
    if (/secret/i.test(JSON.stringify(data.title)))
      throw new HookError({ fr: 'Pas avant relecture.', en: 'Not before review.' });
  },
  'entry.afterSave': (args) => {
    seen.push({ name: 'entry.afterSave', args });
    if (/casse/i.test(JSON.stringify(args.data.title))) throw new Error('after hook broke');
  },
  'entry.afterDelete': (args) => void seen.push({ name: 'entry.afterDelete', args }),
  'settings.beforeSave': ({ key, data }) => (key === 'site' ? { ...data, name: String(data.name).trim() } : data),
  'submission.beforeSave': ({ type, data }) => {
    if (type === 'contact' && /spam/i.test(String(data.message)))
      throw new HookError({ fr: 'Message refusé.', en: 'Message refused.' }, 'message');
    return { ...data, source: 'site' };
  },
  'submission.afterSave': (args) => void seen.push({ name: 'submission.afterSave', args }),
  'customPage.beforePublish': ({ route }) => {
    if (route.startsWith('/brouillon')) throw new HookError({ fr: 'Pas en ligne.', en: 'Not online.' });
  },
});

const routes = defineRoutes((r, { signedIn, need, db }) => {
  r.get('/ping', (_req, res) => void res.json({ pong: true }));
  r.get('/count', signedIn, need('submissions'), async (_req, res) => {
    const row = await db.one<{ n: number }>('SELECT count(*)::int AS n FROM submissions');
    res.json({ n: row?.n });
  });
  r.post('/refuse', () => {
    throw new HookError({ fr: 'Non.', en: 'No.' });
  });
});

let env: Awaited<ReturnType<typeof startApi>>;
let token: string;
beforeAll(async () => {
  env = await startApi({ options: { hooks, routes, hookTimeoutMs: 300 } });
  token = await env.login();
});
afterAll(() => env.close());

const news = (title: string, extra: Record<string, unknown> = {}, lang = 'fr') =>
  env.req('POST', '/api/admin/collections/news', {
    token,
    headers: { 'accept-language': lang },
    body: { title: { fr: title }, _published: true, ...extra },
  });

describe('before hooks', () => {
  it('change what is saved', async () => {
    const r = await news('Un article');
    expect(r.status).toBe(200);
    expect(r.body.summary).toEqual({ fr: 'Résumé ajouté par le client' });
  });

  it('refuse a save with their own message, in the reader’s language, and log the refusal', async () => {
    const fr = await news('Titre interdit');
    expect(fr.status).toBe(400);
    expect(fr.body).toEqual({ error: 'Ce titre est refusé.', field: 'title' });
    const ar = await news('Titre interdit', {}, 'ar');
    expect(ar.body.error).toBe('هذا العنوان مرفوض.');
    await env.api.flush();
    const log = await env.api.db.one<any>("SELECT * FROM audit_logs WHERE action = 'hook.refuse' ORDER BY id DESC");
    expect(log).toMatchObject({ section: 'collection:news' });
    expect(log.details).toMatchObject({ hook: 'entry.beforeSave', message: 'This title is refused.' });
    const stored = await env.api.db.q("SELECT id FROM entries WHERE data->'title'->>'fr' = 'Titre interdit'");
    expect(stored).toHaveLength(0);
  });

  it('refuse the save, with a reference, when the hook breaks or does not answer in time', async () => {
    for (const title of ['En panne', 'Trop lent']) {
      const r = await news(title);
      expect(r.status, title).toBe(500);
      expect(r.body.ref).toMatch(/^[0-9a-f]{8}$/);
      expect(r.body.error).toContain(r.body.ref);
      expect(JSON.stringify(env.logs)).toContain(`[hook ${r.body.ref}]`);
    }
    expect(
      await env.api.db.q("SELECT id FROM entries WHERE data->'title'->>'fr' IN ('En panne', 'Trop lent')"),
    ).toHaveLength(0);
  });

  it('check an entry when it goes online, not while it is a draft', async () => {
    expect((await news('Projet secret')).body.error).toBe('Pas avant relecture.');
    const draft = await news('Projet secret', { _published: false });
    expect(draft.status).toBe(200);
    const edit = await env.req('PUT', `/api/admin/collections/news/${draft.body.id}`, {
      token,
      body: { title: { fr: 'Projet secret' }, summary: { fr: 'Corrigé' }, _published: false },
    });
    expect(edit.status).toBe(200);
    const online = await env.req('PUT', `/api/admin/collections/news/${draft.body.id}`, {
      token,
      headers: { 'accept-language': 'fr' },
      body: { title: { fr: 'Projet secret' }, _published: true },
    });
    expect(online.status).toBe(400);
    expect(online.body.error).toBe('Pas avant relecture.');
  });

  it('adjust or refuse a visitor’s form', async () => {
    const refused = await env.req('POST', '/api/public/submissions/contact', {
      headers: { 'accept-language': 'en' },
      body: { email: 'a@example.test', message: 'Buy spam', consent: true },
    });
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({ error: 'Message refused.', field: 'message' });
    const ok = await env.req('POST', '/api/public/submissions/contact', {
      body: { email: 'b@example.test', message: 'Bonjour', consent: true },
    });
    expect(ok.status).toBe(200);
    const row = await env.api.db.one<any>('SELECT data FROM submissions WHERE id = $1', [ok.body.id]);
    expect(row.data).toMatchObject({ source: 'site', _ref: ok.body.ref });
  });

  it('adjust a settings group', async () => {
    const r = await env.req('PUT', '/api/admin/settings/site', { token, body: { data: { name: { fr: '  Démo  ' } } } });
    expect(r.status).toBe(200);
    expect((await env.req('POST', '/api/admin/settings/site/publish', { token })).status).toBe(200);
    const row = await env.api.db.one<any>("SELECT data FROM settings WHERE key = 'site'");
    expect(JSON.stringify(row.data.name)).not.toContain('  ');
  });

  it('check a built page before it goes online', async () => {
    const page = await env.req('POST', '/api/admin/custom-pages', {
      token,
      body: { title: 'Brouillon secret', route: '/brouillon-secret' },
    });
    const r = await env.req('PUT', `/api/admin/custom-pages/${page.body.id}`, {
      token,
      headers: { 'accept-language': 'fr' },
      body: { published: true },
    });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('Pas en ligne.');
  });
});

describe('after hooks', () => {
  it('see what was stored, after the answer', async () => {
    seen.length = 0;
    const r = await news('Nouvelles du jour');
    await env.api.flush();
    const after = seen.find((s) => s.name === 'entry.afterSave');
    expect(after?.args).toMatchObject({ collection: 'news', id: r.body.id, created: true, published: true });
    expect(after?.args.user.email).toBe('owner@example.test');
    await env.req('DELETE', `/api/admin/collections/news/${r.body.id}`, { token });
    await env.api.flush();
    expect(seen.find((s) => s.name === 'entry.afterDelete')?.args).toMatchObject({ id: r.body.id });
  });

  it('never undo a save when they break', async () => {
    const r = await news('Tout casse');
    expect(r.status).toBe(200);
    await env.api.flush();
    expect(await env.api.db.one('SELECT id FROM entries WHERE id = $1', [r.body.id])).toBeTruthy();
    expect(JSON.stringify(env.logs)).toContain('entry.afterSave failed (the save stands)');
  });

  it('receive a visitor’s answer with its reference', async () => {
    seen.length = 0;
    const ok = await env.req('POST', '/api/public/submissions/contact', {
      body: { email: 'c@example.test', message: 'Salam', consent: true },
    });
    await env.api.flush();
    expect(seen.find((s) => s.name === 'submission.afterSave')?.args).toMatchObject({
      type: 'contact',
      id: ok.body.id,
      ref: ok.body.ref,
      user: null,
    });
  });
});

describe('the client’s own routes under /api/custom/', () => {
  it('answer, keep the engine’s sign-in and permission guards, and translate refusals', async () => {
    expect((await env.req('GET', '/api/custom/ping')).body).toEqual({ pong: true });
    expect((await env.req('GET', '/api/custom/count')).status).toBe(401);
    const editor = await env.userWithRole('editor', token);
    const forbidden = await env.req('GET', '/api/custom/count', { token: editor.token });
    expect(forbidden.status).toBe(403);
    const count = await env.req('GET', '/api/custom/count', { token });
    expect(count.status).toBe(200);
    expect(count.body.n).toBeGreaterThan(0);
    const no = await env.req('POST', '/api/custom/refuse', { headers: { 'accept-language': 'en' } });
    expect(no).toMatchObject({ status: 400, body: { error: 'No.' } });
  });
});

/* What waits for each person when they open the back office, and the filters of the activity log. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi } from './helpers.js';

let env: Awaited<ReturnType<typeof startApi>>;
let owner: string;
beforeAll(async () => {
  env = await startApi();
  owner = await env.login();
});
afterAll(() => env.close());
const call = (method: string, p: string, body?: unknown, token = owner) =>
  env.req(method, `/api/admin${p}`, { token, body, headers: { 'accept-language': 'fr' } });
const board = async (token = owner) => (await call('GET', '/dashboard', undefined, token)).body;

describe('the dashboard', () => {
  it('starts empty: the content a project comes with is nobody’s work', async () => {
    expect(await board()).toEqual({
      drafts: { total: 0, items: [] },
      recent: [],
      requests: { open: 0, late: 0, due: null },
    });
  });

  it('names what was saved and not published, once each, the latest first', async () => {
    await call('PUT', '/settings/site?locale=fr', { data: { name: 'Démo' } });
    await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'Salut', lead: '' } } });
    await call('PUT', '/page-blocks/home?locale=fr', {
      sections: [{ layout: '1', columns: [[{ id: 'b1', type: 'text', data: { body: '<p>Oui</p>' } }]] }],
    });
    const news = (await call('POST', '/collections/news?locale=fr', { title: '<b>Portes</b> ouvertes' })).body;
    const built = (await call('POST', '/custom-pages', { title: 'Offre', locale: 'fr' })).body;
    const b = await board();
    expect(b.drafts.total).toBe(4);
    expect(b.drafts.items.map((x: any) => [x.kind, x.ref, x.title])).toEqual([
      ['custom-page', String(built.id), 'Offre'],
      ['entry', String(news.id), 'Portes ouvertes'],
      ['page', 'home', 'Accueil'],
      ['settings', 'site', 'Site'],
    ]);
    expect(b.drafts.items[1]).toMatchObject({
      collection: 'news',
      collectionLabel: 'Actualités',
      by: 'owner@example.test',
    });
    expect(b.recent).toHaveLength(4);
  });

  it('drops what goes online or is taken off on purpose, and keeps it among the last changes', async () => {
    const before = await board();
    const id = before.drafts.items[1].ref;
    await call('POST', '/pages/home/publish');
    await call('POST', `/collections/news/${id}/publish`);
    await call('POST', `/collections/news/${id}/unpublish`);
    const b = await board();
    expect(b.drafts.items.map((x: any) => x.kind)).toEqual(['custom-page', 'settings']);
    expect(b.recent.map((x: any) => x.kind).slice(0, 2)).toEqual(['entry', 'page']);
  });

  it('says who put a page online, not who saved its blocks before', async () => {
    const block = { sections: [{ layout: '1', columns: [[{ id: 'b2', type: 'text', data: { body: '<p>A</p>' } }]] }] };
    await call('PUT', '/page-blocks/about?locale=fr', block);
    await call('POST', '/pages/about/publish');
    await env.api.db.q("UPDATE page_blocks SET draft_at = now() + interval '1 day' WHERE slug = 'about'");
    await call('PUT', '/settings/site?locale=fr', { data: { name: 'Plus récent' } });
    expect((await board()).recent[0].kind).toBe('settings');
  });

  it('counts the data requests still open, and those that are late', async () => {
    await env.api.db.q(
      `INSERT INTO privacy_requests (kind, subject, due_at, status) VALUES
         ('access', 'a@example.test', now() + interval '9 days', 'open'),
         ('access', 'b@example.test', now() - interval '1 day', 'open'),
         ('access', 'c@example.test', now() - interval '9 days', 'done')`,
    );
    expect((await board()).requests).toMatchObject({ open: 2, late: 1 });
  });

  it('says nothing about what a person may not open', async () => {
    await call('PUT', '/roles/editor', { permissions: ['collection:agenda'] });
    const ed = await env.userWithRole('editor', owner);
    expect(await board(ed.token)).toEqual({ drafts: { total: 0, items: [] }, recent: [], requests: null });
    await call('PUT', '/roles/editor', { permissions: ['collection:news', 'settings:site'] });
    expect((await board(ed.token)).recent.map((x: any) => x.kind).sort()).toEqual(['entry', 'settings']);
    expect((await env.req('GET', '/api/admin/dashboard')).status).toBe(401);
  });
});

describe('the activity log', () => {
  const actions = async (q: string) =>
    new Set(
      (await call('GET', `/logs?limit=200&action=${encodeURIComponent(q)}`)).body.items.map((x: any) => x.action),
    );
  it('filters by several kinds of action at once', async () => {
    const some = await actions('page.,cpage.,settings.');
    expect(some).toEqual(new Set(['page.update', 'page.blocks', 'page.publish', 'cpage.create', 'settings.update']));
    expect(await actions('page.publish')).toEqual(new Set(['page.publish']));
    // a wildcard is a letter like another
    expect(await actions('%.')).toEqual(new Set());
    expect(await actions("x' OR 1=1,_age.")).toEqual(new Set());
  });
});

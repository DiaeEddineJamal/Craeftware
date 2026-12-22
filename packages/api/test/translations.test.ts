/*
 * What is left to translate: missing texts, translations older than the default language's text,
 * "still fits", and that nobody learns about a document they may not open.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, startApi } from './helpers.js';

let env: Awaited<ReturnType<typeof startApi>>;
let token: string;
let limited: string;
beforeAll(async () => {
  env = await startApi();
  token = await env.login();
  await env.req('PUT', '/api/admin/roles/editor', { token, body: { permissions: ['collection:news'] } });
  await env.req('POST', '/api/admin/users', {
    token,
    body: { email: 'ed@example.test', name: 'Ed', password: PASSWORD, role: 'editor' },
  });
  limited = await env.login('ed@example.test', PASSWORD);
});
afterAll(() => env.close());

const call = (method: string, p: string, body?: unknown, t = token) =>
  env.req(method, `/api/admin${p}`, { token: t, body, headers: { 'accept-language': 'fr' } });
const page = async (slug: string) => (await call('GET', `/translations?kind=page&ref=${slug}`)).body[0];
const save = async (locale: string, title: string) => {
  const { data } = (await call('GET', `/pages/home?locale=${locale}`)).body;
  const r = await call('PUT', `/pages/home?locale=${locale}`, { data: { hero: { ...data.hero, title } } });
  expect(r.status).toBe(200);
};

describe('a page', () => {
  it('lists the texts another language lacks', async () => {
    const p = await page('home');
    expect(p.title).toBe('Accueil');
    expect(p.languages.en).toEqual({ missing: [], outdated: [] });
    expect(p.languages.ar).toEqual({ missing: ['hero.title'], outdated: [] });
    const list = (await call('GET', '/translations?kind=page')).body;
    expect(list.map((x: any) => x.ref)).toEqual(['home', 'about', 'search']);
    expect(list[0].languages.ar).toEqual({ missing: 1, outdated: 0 });
  });

  it('says a translation is older once the default language changed, and up to date once it follows', async () => {
    await save('fr', 'Bonjour à tous');
    expect((await page('home')).languages.en.outdated).toEqual(['hero.title']);
    await save('en', 'Hello everyone');
    expect((await page('home')).languages.en.outdated).toEqual([]);
  });

  it('counts the texts of its SEO', async () => {
    await call('PUT', '/pages/home?locale=fr', { seo: { title: 'Accueil du site' } });
    expect((await page('home')).languages.en.missing).toEqual(['__seo.title']);
    await call('PUT', '/pages/home?locale=en', { seo: { title: 'Home of the site' } });
    expect((await page('home')).languages.en.missing).toEqual([]);
  });

  it('forgets a change that was discarded', async () => {
    await call('POST', '/pages/home/publish');
    await save('fr', 'Un essai');
    expect((await page('home')).languages.en.outdated).toEqual(['hero.title']);
    await call('POST', '/pages/home/discard');
    expect((await page('home')).languages.en.outdated).toEqual([]);
  });

  it('takes "still fits" up to the version it was said about, not later ones', async () => {
    await save('fr', 'Bonjour a tous');
    const seen = await page('home');
    expect(seen.languages.en.outdated).toEqual(['hero.title']);
    await save('fr', 'Tout autre chose');
    const check = (version: number) =>
      call('POST', '/translations/checked', { kind: 'page', ref: 'home', locale: 'en', version });
    expect((await check(seen.version)).status).toBe(200);
    expect((await page('home')).languages.en.outdated).toEqual(['hero.title']);
    await check((await page('home')).version);
    expect((await page('home')).languages.en.outdated).toEqual([]);
    // a version from the future counts as now
    await check(Number.MAX_SAFE_INTEGER);
    await save('fr', 'Encore autre chose');
    expect((await page('home')).languages.en.outdated).toEqual(['hero.title']);
  });

  it('counts its added blocks as one text', async () => {
    const blocks = (body: string) => ({
      sections: [{ layout: '1', columns: [[{ id: 'b1', type: 'text', data: { body } }]] }],
    });
    await call('PUT', '/page-blocks/about?locale=fr', blocks('<p>Bonjour</p>'));
    expect((await page('about')).languages.ar.missing).toEqual(['_blocks']);
    await call('PUT', '/page-blocks/about?locale=ar', blocks('<p>مرحبا</p>'));
    expect((await page('about')).languages.ar).toEqual({ missing: [], outdated: [] });
    await call('PUT', '/page-blocks/about?locale=fr', blocks('<p>Au revoir</p>'));
    expect((await page('about')).languages.ar.outdated).toEqual(['_blocks']);
    // a change that was discarded makes no translation older
    await call('PUT', '/page-blocks/about?locale=ar', blocks('<p>وداعا</p>'));
    await call('POST', '/pages/about/publish');
    await call('PUT', '/page-blocks/about?locale=fr', blocks('<p>Un essai</p>'));
    expect((await page('about')).languages.ar.outdated).toEqual(['_blocks']);
    await call('POST', '/pages/about/discard');
    expect((await page('about')).languages.ar.outdated).toEqual([]);
  });
});

describe('items, settings and built pages', () => {
  it('follows each item of a collection', async () => {
    const list = async () => (await call('GET', '/translations?kind=entry&collection=news')).body;
    const [item] = await list();
    expect(item.title).toBe('Bienvenue');
    expect(item.languages).toEqual({ en: { missing: 1, outdated: 0 }, ar: { missing: 1, outdated: 0 } });
    const news = (await call('GET', `/collections/news/${item.ref}?locale=fr`)).body;
    await call('PUT', `/collections/news/${item.ref}?locale=fr`, { ...news, title: 'Bienvenue à tous' });
    expect((await list())[0].languages.ar).toEqual({ missing: 1, outdated: 1 });
  });

  it('follows a settings group', async () => {
    const r = (await call('GET', '/translations?kind=settings&ref=header')).body[0];
    expect(r.languages).toEqual({
      en: { missing: [], outdated: [] },
      ar: { missing: ['nav.0.label'], outdated: [] },
    });
  });

  it('follows a built page by its language versions; a new address does not make them older', async () => {
    const made = (await call('POST', '/custom-pages', { title: 'Offre', locale: 'fr' })).body;
    const state = async () =>
      (await call('GET', `/translations?kind=custom-page&ref=${made.translationGroup}`)).body[0].languages;
    expect(await state()).toEqual({
      en: { missing: ['_page'], outdated: [] },
      ar: { missing: ['_page'], outdated: [] },
    });
    await call('POST', '/custom-pages', { title: 'Offer', locale: 'en', translationOf: made.id });
    expect((await state()).en).toEqual({ missing: [], outdated: [] });
    await call('PUT', `/custom-pages/${made.id}`, { route: '/offre-2027' });
    expect((await state()).en.outdated).toEqual([]);
    await call('PUT', `/custom-pages/${made.id}`, { title: 'Offre 2027' });
    expect((await state()).en.outdated).toEqual(['_page']);
  });

  it('sums up what waits, by language', async () => {
    const sum = (await call('GET', '/translations/summary')).body;
    expect(sum.map((x: any) => x.locale)).toEqual(['en', 'ar']);
    const ar = sum[1];
    expect(ar.missing).toBeGreaterThan(2);
    expect(ar.items.length).toBeLessThanOrEqual(5);
    expect(ar.items[0]).toMatchObject({ kind: 'page', ref: 'home', title: 'Accueil' });
    const built = ar.items.find((x: any) => x.kind === 'custom-page');
    expect((await call('GET', `/custom-pages/${built.id}`)).body.title).toBe(built.title);
  });
});

describe('who may know', () => {
  it('answers about the documents a person may open, and nothing about the others', async () => {
    expect((await call('GET', '/translations?kind=entry&collection=news', undefined, limited)).status).toBe(200);
    for (const q of ['kind=page', 'kind=custom-page', 'kind=entry&collection=agenda', 'kind=settings&ref=private'])
      expect((await call('GET', `/translations?${q}`, undefined, limited)).status, q).toBe(403);
    const sum = (await call('GET', '/translations/summary', undefined, limited)).body;
    expect(new Set(sum.flatMap((x: any) => x.items.map((i: any) => i.kind)))).toEqual(new Set(['entry']));
    const no = await call('POST', '/translations/checked', { kind: 'page', ref: 'home', locale: 'en' }, limited);
    expect(no.status).toBe(403);
    expect((await env.req('GET', '/api/admin/translations?kind=page')).status).toBe(401);
  });

  it('refuses what it does not know', async () => {
    for (const q of ['', '?kind=user', '?kind=page&kind=entry']) {
      const r = await call('GET', `/translations${q}`);
      expect(r.status, q).toBe(400);
    }
    for (const q of ['kind=settings', 'kind=settings&ref=nope', 'kind=entry&collection=nope'])
      expect((await call('GET', `/translations?${q}`)).status, q).toBe(404);
    const check = (b: object) => call('POST', '/translations/checked', { kind: 'page', ref: 'home', ...b });
    expect((await check({ locale: 'fr' })).status).toBe(400);
    expect((await check({ locale: 'en', ref: 'nope' })).status).toBe(404);
  });
});

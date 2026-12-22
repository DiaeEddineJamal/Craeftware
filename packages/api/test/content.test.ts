import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi } from './helpers.js';

let env: Awaited<ReturnType<typeof startApi>>;
let owner: string;
beforeAll(async () => {
  env = await startApi();
  owner = await env.login();
});
afterAll(() => env.close());
/** Puts a page or a settings group online (drafts.test.ts says what a draft is). */
const publish = async (p: string) =>
  expect((await env.req('POST', `/api/admin/${p}/publish`, { token: owner })).status).toBe(200);

describe('schema and dashboard', () => {
  it('serves the site definition to the back office', async () => {
    const r = await env.req('GET', '/api/admin/schema', { token: owner });
    expect(r.body.locales.map((l: any) => l.code)).toEqual(['fr', 'en', 'ar']);
    expect(r.body.pages.map((p: any) => p.slug)).toEqual(['home', 'about', 'search']);
    expect(r.body.permissions.map((p: any) => p.key)).toContain('settings:header');
    expect(r.body.builder.templates.map((t: any) => t.key)).toEqual([
      ...['blank', 'article', 'home', 'about', 'services', 'landing', 'contact', 'faq'],
    ]);
  });

  it('gives page and permission labels in the request language, with a stable group key', async () => {
    const ar = { token: owner, headers: { 'accept-language': 'ar' } };
    const pages = await env.req('GET', '/api/admin/pages', ar);
    expect(pages.body.find((p: any) => p.slug === 'home').label).toBe('الرئيسية');
    const roles = await env.req('GET', '/api/admin/roles', ar);
    const news = roles.body.permissions.find((p: any) => p.key === 'collection:news');
    expect(news).toMatchObject({ label: 'الأخبار', group: 'المجموعات', groupKey: 'collections' });
    const en = await env.req('GET', '/api/admin/roles', { token: owner, headers: { 'accept-language': 'en' } });
    expect(en.body.permissions.find((p: any) => p.key === 'pages').description).toMatch(/^Edit the texts/);
  });

  it('seeds the default entries once', async () => {
    expect(await env.api.seed()).toEqual({ admin: false, entries: 0 });
    const r = await env.req('GET', '/api/admin/collections/news', { token: owner });
    expect(r.body).toHaveLength(1);
    expect(r.body[0]).toMatchObject({ title: { fr: 'Bienvenue', en: 'Welcome', ar: 'مرحبا' }, slug: 'bienvenue' });
  });
});

describe('pages in three languages', () => {
  it('stores localized fields per language and resolves them for the site', async () => {
    const put = await env.req('PUT', '/api/admin/pages/home', {
      token: owner,
      body: {
        data: {
          hero: {
            title: { fr: 'Bonjour', en: 'Hello', ar: 'مرحبا بكم' },
            lead: '<p>Texte<script>alert(1)</script></p>',
          },
        },
        seo: { title: { fr: 'Accueil', ar: 'الرئيسية' }, description: 'Plain description' },
      },
    });
    expect(put.status).toBe(200);
    expect(put.body.data.hero.lead).toEqual({ fr: '<p>Texte</p>' });
    await publish('pages/home');

    const ar = await env.req('GET', '/api/public/pages/home?locale=ar');
    expect(ar.headers.get('content-language')).toBe('ar');
    expect(ar.body).toMatchObject({
      locale: 'ar',
      dir: 'rtl',
      data: { hero: { title: 'مرحبا بكم', lead: '<p>Texte</p>' } },
    });
    expect(ar.body.seo.title).toBe('الرئيسية');

    // English has no lead or SEO title: falls back to the default language (French)
    const en = await env.req('GET', '/api/public/pages/home', { headers: { 'accept-language': 'en-GB,en;q=0.9' } });
    expect(en.body).toMatchObject({
      locale: 'en',
      dir: 'ltr',
      data: { hero: { title: 'Hello', lead: '<p>Texte</p>' } },
    });
    expect(en.body.seo).toMatchObject({ title: 'Accueil', description: 'Plain description' });
    expect(en.headers.get('vary')).toMatch(/Accept-Language/);

    // an unknown language gets the default one
    expect((await env.req('GET', '/api/public/pages/home?locale=de')).body.locale).toBe('fr');
  });

  it('keeps a history and resets to the design content', async () => {
    await env.req('PUT', '/api/admin/pages/home', { token: owner, body: { data: { hero: { title: 'Deux' } } } });
    const revs = await env.req('GET', '/api/admin/revisions/page/home', { token: owner });
    expect(revs.body.length).toBeGreaterThanOrEqual(1);
    const reset = await env.req('POST', '/api/admin/pages/home/reset', { token: owner });
    expect(reset.body.data.hero.title).toEqual({ fr: 'Bonjour', en: 'Hello' });
    await publish('pages/home');
  });

  it('previews unsaved content with a draft token', async () => {
    const d = await env.req('POST', '/api/admin/preview', {
      token: owner,
      body: { kind: 'page', slug: 'home', data: { hero: { title: 'Brouillon' } } },
    });
    // this server has no SITE_URL: nothing to open
    expect(d.body.url).toBeNull();
    const r = await env.req('GET', `/api/public/pages/home?draft=${d.body.token}`);
    expect(r.body.data.hero.title).toBe('Brouillon');
    expect((await env.req('GET', '/api/public/pages/home')).body.data.hero.title).toBe('Bonjour');
  });

  it('answers unknown pages with a translated 404', async () => {
    const r = await env.req('GET', '/api/public/pages/nope?locale=ar');
    expect(r.status).toBe(404);
    expect(r.body.error).toBe('صفحة غير معروفة.');
  });
});

describe('editing one language at a time', () => {
  it('reads one language without fallback and merges a save into it', async () => {
    await env.req('PUT', '/api/admin/settings/header', {
      token: owner,
      body: { data: { nav: [{ label: { fr: 'Actualités', en: 'News', ar: 'الأخبار' }, href: '/news' }] } },
    });
    const en = await env.req('GET', '/api/admin/settings/header?locale=en', { token: owner });
    expect(en.body.data.nav).toEqual([{ label: 'News', href: '/news' }]);
    const put = await env.req('PUT', '/api/admin/settings/header?locale=en', {
      token: owner,
      body: { data: { nav: [{ label: 'Latest news', href: '/news' }] } },
    });
    expect(put.body.data.nav[0].label).toBe('Latest news');
    const all = await env.req('GET', '/api/admin/settings/header', { token: owner });
    expect(all.body.data.nav[0].label).toEqual({ fr: 'Actualités', en: 'Latest news', ar: 'الأخبار' });
    await env.req('PUT', '/api/admin/settings/header', {
      token: owner,
      body: { data: { nav: [{ label: { fr: 'Actualités', en: 'News' }, href: '/news' }] } },
    });
  });

  it('does the same for pages, entries and history, and refuses unknown languages', async () => {
    const page = await env.req('GET', '/api/admin/pages/about?locale=ar', { token: owner });
    expect(page.status).toBe(200);
    const created = await env.req('POST', '/api/admin/collections/news?locale=fr', {
      token: owner,
      body: { title: 'Édition', slug: 'edition' },
    });
    await env.req('PUT', `/api/admin/collections/news/${created.body.id}?locale=ar`, {
      token: owner,
      body: { title: 'طبعة', slug: 'edition' },
    });
    const one = await env.req('GET', `/api/admin/collections/news/${created.body.id}`, { token: owner });
    expect(one.body.title).toEqual({ fr: 'Édition', ar: 'طبعة' });
    expect(one.body.slug).toBe('edition');
    const revs = await env.req('GET', `/api/admin/revisions/entry/${created.body.id}`, { token: owner });
    const rev = await env.req('GET', `/api/admin/revision/${revs.body[0].id}?locale=fr`, { token: owner });
    expect(rev.body.data.title).toBe('Édition');
    const bad = await env.req('GET', '/api/admin/pages/about?locale=xx', { token: owner });
    expect(bad.status).toBe(400);
  });
});

describe('settings', () => {
  it('only sends public settings to the site', async () => {
    await env.req('PUT', '/api/admin/settings/site', {
      token: owner,
      body: { data: { name: { fr: 'Démo', ar: 'تجريبي' } } },
    });
    await publish('settings/site');
    const r = await env.req('GET', '/api/public/bootstrap?locale=ar');
    expect(r.body.settings.site.name).toBe('تجريبي');
    expect(r.body.settings.header.nav[0]).toEqual({ label: 'Actualités', href: '/news' });
    expect(r.body.settings.private).toBeUndefined();
    expect(r.body.locales.find((l: any) => l.code === 'ar').dir).toBe('rtl');
  });

  it('rejects unknown settings', async () => {
    expect((await env.req('PUT', '/api/admin/settings/nope', { token: owner, body: { data: {} } })).status).toBe(404);
  });
});

describe('collections', () => {
  it('makes Arabic slugs from the default-language title, keeping Arabic letters', async () => {
    const r = await env.req('POST', '/api/admin/collections/news', {
      token: owner,
      body: {
        _published: true,
        title: { fr: 'Le Café ', ar: 'أخبار الشركة' },
        body: '<img src="x" onerror="alert(1)">',
      },
    });
    expect(r.body.slug).toBe('le-cafe');
    expect(r.body.body.fr).toBe('<img src="x" />');
    const ar = await env.req('POST', '/api/admin/collections/news', {
      token: owner,
      body: { title: { fr: 'أخبار الشركة' }, _published: true },
    });
    expect(ar.body.slug).toBe('اخبار-الشركة');
    const pub = await env.req('GET', `/api/public/collections/news/${encodeURIComponent('اخبار-الشركة')}?locale=en`);
    expect(pub.status).toBe(200);
    expect(pub.body.title).toBe('أخبار الشركة');
  });

  it('falls back to the ID when nothing is left of the title', async () => {
    const r = await env.req('POST', '/api/admin/collections/news', { token: owner, body: { title: '!!!' } });
    expect(r.body.slug).toBe(String(r.body.id));
  });

  it('hides unpublished entries and duplicates with the title in each language', async () => {
    const e = await env.req('POST', '/api/admin/collections/news', {
      token: owner,
      body: { title: { fr: 'Brouillon', en: 'Draft' }, _published: false },
    });
    const list = await env.req('GET', '/api/public/collections/news');
    expect(list.body.map((x: any) => x.id)).not.toContain(e.body.id);
    const copy = await env.req('POST', `/api/admin/collections/news/${e.body.id}/duplicate`, { token: owner });
    expect(copy.body.title).toEqual({ fr: 'Brouillon (copie)', en: 'Draft (copy)' });
    expect(copy.body._published).toBe(false);
  });

  it('updates, reorders and deletes', async () => {
    const e = await env.req('POST', '/api/admin/collections/news', { token: owner, body: { title: 'A' } });
    const u = await env.req('PUT', `/api/admin/collections/news/${e.body.id}`, {
      token: owner,
      body: { title: 'B', slug: 'bee' },
    });
    expect(u.body).toMatchObject({ title: { fr: 'B' }, slug: 'bee' });
    expect(
      (await env.req('POST', '/api/admin/collections/news/reorder', { token: owner, body: { ids: [e.body.id] } }))
        .status,
    ).toBe(200);
    expect((await env.req('DELETE', `/api/admin/collections/news/${e.body.id}`, { token: owner })).status).toBe(200);
    expect((await env.req('GET', `/api/admin/collections/news/${e.body.id}`, { token: owner })).status).toBe(404);
  });
});

describe('permissions', () => {
  it('limits an editor to content', async () => {
    const editor = await env.userWithRole('editor', owner);
    expect((await env.req('GET', '/api/admin/pages/home', { token: editor.token })).status).toBe(200);
    const s = await env.req('PUT', '/api/admin/settings/header', {
      token: editor.token,
      body: { data: {} },
      headers: { 'accept-language': 'en' },
    });
    expect(s.status).toBe(403);
    expect(s.body.error).toBe('You do not have permission to access this section.');
    expect((await env.req('GET', '/api/admin/submissions', { token: editor.token })).status).toBe(403);
    expect((await env.req('GET', '/api/admin/users', { token: editor.token })).status).toBe(403);
    expect((await env.req('GET', '/api/admin/revisions/settings/header', { token: editor.token })).status).toBe(403);
  });

  it('applies role changes immediately', async () => {
    const editor = await env.userWithRole('editor', owner);
    await env.req('PUT', '/api/admin/roles/editor', { token: owner, body: { permissions: ['media'] } });
    expect((await env.req('GET', '/api/admin/pages/home', { token: editor.token })).status).toBe(403);
    await env.req('PUT', '/api/admin/roles/editor', {
      token: owner,
      body: { permissions: ['pages', 'media', 'collection:news'] },
    });
    expect((await env.req('GET', '/api/admin/pages/home', { token: editor.token })).status).toBe(200);
  });
});

describe('site search', () => {
  it('finds entries, pages and their text in the requested language', async () => {
    const r = await env.req('GET', `/api/public/search?q=${encodeURIComponent('الشركة')}&locale=ar`);
    // two entries carry this Arabic title: "Le Café" (translated) and the Arabic-only one
    expect(r.body.slice(0, 2).map((x: any) => [x.type, x.title, x.href])).toEqual(
      expect.arrayContaining([
        ['خبر', 'أخبار الشركة', '/news/le-cafe'],
        ['خبر', 'أخبار الشركة', `/news/${encodeURIComponent('اخبار-الشركة')}`],
      ]),
    );
    const fr = await env.req('GET', '/api/public/search?q=cafe');
    expect(fr.body.map((x: any) => x.title)).toContain('Le Café');
    const page = await env.req('GET', '/api/public/search?q=hello&locale=en');
    expect(page.body).toContainEqual({ type: 'Page', title: 'Home', href: '/', excerpt: '' });
    expect((await env.req('GET', '/api/public/search?q=')).body).toEqual([]);
  });

  it('uses the search label and the link field of collections without a route', async () => {
    const r = await env.req('GET', '/api/public/search?q=fair&locale=en');
    expect(r.body.map((x: any) => [x.type, x.title, x.href])).toEqual([
      ['Diary', 'Book fair', '/news/bienvenue'],
      ['Diary', 'Trap fair', '/'],
    ]);
  });
});

describe('errors', () => {
  it('answers malformed JSON with a translated 400', async () => {
    const r = await env.req('POST', '/api/auth/login', { body: '{not json', headers: { 'accept-language': 'ar' } });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('طلب غير صالح.');
  });

  it('sets security headers', async () => {
    const r = await env.req('GET', '/api/health');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-security-policy')).toMatch(/default-src 'none'/);
    expect(r.headers.get('x-powered-by')).toBeNull();
  });
});

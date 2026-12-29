/*
 * Drafts and Publish everywhere: saving keeps a draft, the public site changes on Publish only.
 * Pages (fields, SEO and added blocks together), settings, collections and built pages; versions,
 * the warning when two people edit, the bin, previews and what an upgrade keeps.
 */
import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defineHooks, HookError, MIGRATIONS } from '../src/index.js';
import { migrate } from '../src/migrations.js';
import { Db } from '../src/db.js';
import { createTestDatabase, startApi } from './helpers.js';

const seen: { name: string; args: any }[] = [];
let refuseAll = false;
const hooks = defineHooks({
  'entry.beforeSave': ({ data, published }) => {
    seen.push({ name: 'entry.beforeSave', args: { published } });
    if (published && /sans prix/i.test(JSON.stringify(data.title))) throw new HookError('Price required.');
    if (!published && refuseAll) throw new HookError('No.');
  },
  'entry.beforePublish': () => void seen.push({ name: 'entry.beforePublish', args: {} }),
  'entry.afterSave': ({ data, published }) =>
    void seen.push({ name: 'entry.afterSave', args: { published, title: data.title } }),
  'page.beforeSave': ({ data, published }) => {
    seen.push({ name: 'page.beforeSave', args: { published } });
    if (published && /pas prêt/i.test(JSON.stringify(data))) throw new HookError('Not ready.');
    // changed where it is, and nothing returned
    if (published && data.hero?.title?.fr === 'À compléter') data.hero.title.fr = 'Complété';
  },
  'page.afterSave': ({ data }) => void seen.push({ name: 'page.afterSave', args: { title: data.hero?.title } }),
  'settings.afterSave': ({ key }) => void seen.push({ name: 'settings.afterSave', args: { key } }),
});

let env: Awaited<ReturnType<typeof startApi>>;
let token: string;
beforeAll(async () => {
  env = await startApi({ options: { hooks, siteUrl: 'https://site.test' } });
  token = await env.login();
});
afterAll(() => env.close());
beforeEach(() => void (seen.length = 0));

const call = (method: string, p: string, body?: unknown, t = token) =>
  env.req(method, `/api/admin${p}`, { token: t, body, headers: { 'accept-language': 'fr' } });
const pub = async (p: string) => (await env.req('GET', `/api/public${p}`)).body;
const names = () => seen.map((s) => s.name);
const block = (id: string, body: string) => ({
  layout: '1',
  columns: [[{ id, type: 'text', data: { body } }]],
});

describe('a site page', () => {
  it('keeps a draft of its texts and SEO, and goes online on Publish only', async () => {
    const start = (await call('GET', '/pages/home?locale=fr')).body;
    expect(start.status).toMatchObject({ state: 'published', publishedAt: null });
    const saved = (
      await call('PUT', '/pages/home?locale=fr', {
        data: { hero: { title: 'Brouillon', lead: '' } },
        seo: { title: 'SEO brouillon' },
      })
    ).body;
    expect(saved.status).toMatchObject({ state: 'changed', updatedBy: 'owner@example.test' });
    expect(saved.data.hero.title).toBe('Brouillon');
    let site = await pub('/pages/home?locale=fr');
    expect(site.data.hero.title).toBe('Bonjour');
    expect(site.seo.title).toBeUndefined();
    expect((await call('GET', '/pages')).body.find((p: any) => p.slug === 'home').state).toBe('changed');

    const out = await call('POST', '/pages/home/publish?locale=fr');
    expect(out.status).toBe(200);
    expect(out.body.status.state).toBe('published');
    expect(out.body.status.publishedAt).toBeTruthy();
    site = await pub('/pages/home?locale=fr');
    expect(site.data.hero.title).toBe('Brouillon');
    expect(site.seo.title).toBe('SEO brouillon');
    // the other languages were published as they were
    expect((await pub('/pages/home?locale=en')).data.hero.title).toBe('Hello');
  });

  it('publishes its added blocks with it, in every language, and never before', async () => {
    const put = await call('PUT', '/page-blocks/home?locale=ar', { sections: [block('b1', '<p>ياسمين</p>')] });
    expect(put.body.status.state).toBe('changed');
    expect((await call('GET', '/pages/home?locale=ar')).body).toMatchObject({
      blocks: 1,
      status: { state: 'changed' },
    });
    expect((await pub('/pages/home?locale=ar')).data._blocks).toBeUndefined();
    expect((await env.req('GET', `/api/public/search?q=${encodeURIComponent('ياسمين')}&locale=ar`)).body).toHaveLength(
      0,
    );
    await call('POST', '/pages/home/publish');
    expect((await pub('/pages/home?locale=ar')).data._blocks).toHaveLength(1);
    expect((await call('GET', '/page-blocks/home?locale=ar')).body.status.state).toBe('published');
  });

  it('discards its draft, blocks included, back to what is online', async () => {
    await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'À jeter', lead: '' } } });
    await call('PUT', '/page-blocks/home?locale=ar', { sections: [] });
    const out = await call('POST', '/pages/home/discard?locale=fr');
    expect(out.body.data.hero.title).toBe('Brouillon');
    expect(out.body.status.state).toBe('published');
    expect((await call('GET', '/page-blocks/home?locale=ar')).body.sections).toHaveLength(1);
    // a draft typed back to what is online is no draft
    await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'Autre', lead: '' } } });
    const back = await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'Brouillon', lead: '' } } });
    expect(back.body.status.state).toBe('published');
  });

  it('goes back to the design content as a draft', async () => {
    const r = await call('POST', '/pages/home/reset?locale=fr');
    expect(r.body).toMatchObject({ data: { hero: { title: 'Bonjour' } }, status: { state: 'changed' } });
    expect((await pub('/pages/home')).data.hero.title).toBe('Brouillon');
    await call('POST', '/pages/home/publish');
    expect((await pub('/pages/home')).data.hero.title).toBe('Bonjour');
  });

  it('runs its hooks: before on save and on publish, after once it is online', async () => {
    await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'Pas prêt', lead: '' } } });
    await env.api.flush();
    expect(seen).toEqual([{ name: 'page.beforeSave', args: { published: false } }]);
    const refused = await call('POST', '/pages/home/publish');
    expect(refused).toMatchObject({ status: 400, body: { error: 'Not ready.' } });
    expect((await pub('/pages/home')).data.hero.title).toBe('Bonjour');
    await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'Prêt', lead: '' } } });
    seen.length = 0;
    await call('POST', '/pages/home/publish');
    await env.api.flush();
    expect(names()).toEqual(['page.beforeSave', 'page.afterSave']);
    expect(seen[0]!.args.published).toBe(true);
  });

  it('puts online what a hook changed in the data it was given', async () => {
    await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'À compléter', lead: '' } } });
    await call('POST', '/pages/home/publish');
    expect((await pub('/pages/home?locale=fr')).data.hero.title).toBe('Complété');
  });

  it('does not go back to the design content over a save the editor has not seen', async () => {
    const { base } = (await call('GET', '/pages/home?locale=fr')).body;
    await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'Entre-temps', lead: '' } } });
    const r = await call('POST', '/pages/home/reset?locale=fr', { base });
    expect(r).toMatchObject({ status: 409, body: { code: 'edit_conflict' } });
    expect((await call('GET', '/pages/home?locale=fr')).body.data.hero.title).toBe('Entre-temps');
    await call('POST', '/pages/home/discard');
  });
});

describe('shared settings', () => {
  it('keep a draft until Publish', async () => {
    const path = '/settings/header?locale=fr';
    const nav = [{ label: 'Nouveautés', href: '/news' }];
    const r = await call('PUT', path, { data: { nav } });
    expect(r.body.status.state).toBe('changed');
    await env.api.flush();
    expect(names()).toEqual([]);
    expect((await pub('/bootstrap')).settings.header.nav[0].label).toBe('Actualités');
    expect((await call('GET', path)).body.data.nav).toEqual(nav);
    await call('POST', '/settings/header/publish');
    await env.api.flush();
    expect(names()).toEqual(['settings.afterSave']);
    expect((await pub('/bootstrap')).settings.header.nav[0].label).toBe('Nouveautés');
    await call('PUT', path, { data: { nav: [] } });
    expect((await call('POST', '/settings/header/discard?locale=fr')).body.data.nav).toEqual(nav);
  });
});

describe('a collection item', () => {
  it('says whether it was ever published, and tells hooks what goes online', async () => {
    const c = await call('POST', '/collections/news?locale=fr', { title: 'Sans prix' });
    const id = c.body.id;
    expect(c.body).toMatchObject({ _published: false, _status: { state: 'draft', publishedAt: null } });
    await env.api.flush();
    expect(seen).toMatchObject([
      { name: 'entry.beforeSave', args: { published: false } },
      { name: 'entry.afterSave', args: { published: false } },
    ]);
    const refused = await call('POST', `/collections/news/${id}/publish`);
    expect(refused).toMatchObject({ status: 400, body: { error: 'Price required.' } });
    await call('PUT', `/collections/news/${id}?locale=fr`, { title: 'Prix 10', slug: 'prix' });
    await env.api.flush();
    seen.length = 0;
    await call('POST', `/collections/news/${id}/publish`);
    await env.api.flush();
    expect(names()).toEqual(['entry.beforeSave', 'entry.beforePublish', 'entry.afterSave']);

    // a draft of what is online: hooks that follow the site are not told
    seen.length = 0;
    const d = await call('PUT', `/collections/news/${id}?locale=fr`, { title: 'Prix 20', slug: 'prix-20' });
    await env.api.flush();
    expect(d.body).toMatchObject({ _status: { state: 'changed' }, _slug: 'prix', slug: 'prix-20' });
    expect(names()).toEqual(['entry.beforeSave']);
    expect((await pub('/collections/news/prix')).title).toBe('Prix 10');
    // publishing the change is not going online again
    seen.length = 0;
    await call('POST', `/collections/news/${id}/publish`);
    expect(names()).not.toContain('entry.beforePublish');
    expect((await pub('/collections/news/prix-20')).title).toBe('Prix 20');

    const off = await call('POST', `/collections/news/${id}/unpublish`);
    expect(off.body._status.state).toBe('offline');
    expect((await env.req('GET', '/api/public/collections/news/prix-20')).status).toBe(404);
  });

  it('can always be taken off the site, even with content that is refused today', async () => {
    const { id } = (await call('POST', '/collections/news?locale=fr', { title: 'À retirer', _published: true })).body;
    refuseAll = true;
    const off = await call('POST', `/collections/news/${id}/unpublish`).finally(() => (refuseAll = false));
    expect(off).toMatchObject({ status: 200, body: { _published: false } });
    await call('DELETE', `/collections/news/${id}`);
  });

  it('still takes `_published` as an order, for scripts written before drafts', async () => {
    const c = await call('POST', '/collections/news?locale=fr', { title: 'Script', _published: true });
    expect((await pub('/collections/news/script')).title).toBe('Script');
    const { _base, ...item } = c.body;
    await call('PUT', `/collections/news/${item.id}?locale=fr`, { ...item, title: 'Script 2' });
    expect((await pub('/collections/news/script')).title).toBe('Script 2');
    // read then sent back, it carries the `_base` it was read with: a stale one is refused
    expect((await call('PUT', `/collections/news/${item.id}?locale=fr`, c.body)).status).toBe(409);
    await call('PUT', `/collections/news/${item.id}?locale=fr`, { ...item, _published: false });
    expect((await env.req('GET', '/api/public/collections/news/script')).status).toBe(404);
  });
});

describe('a built page', () => {
  it('keeps a draft of everything, its address and menu links included', async () => {
    const id = (await call('POST', '/custom-pages', { title: 'Équipe' })).body.id;
    const live = await call('POST', `/custom-pages/${id}/publish`);
    expect(live.body.status.state).toBe('published');
    const saved = await call('PUT', `/custom-pages/${id}`, {
      title: 'Notre équipe',
      route: '/notre-equipe',
      placements: [{ kind: 'header', group: '', label: 'Équipe', position: 'end' }],
    });
    expect(saved.body).toMatchObject({ route: '/notre-equipe', liveRoute: '/equipe', status: { state: 'changed' } });
    expect((await pub('/custom-pages/resolve?path=/equipe')).title).toBe('Équipe');
    expect((await pub('/bootstrap')).settings.header.nav.map((n: any) => n.href)).not.toContain('/notre-equipe');
    // nobody else takes an address a draft is about to use, nor the one still online
    for (const route of ['/notre-equipe', '/equipe'])
      expect((await call('POST', '/custom-pages', { title: 'x', route })).status, route).toBe(400);
    await call('POST', `/custom-pages/${id}/publish`);
    expect((await pub('/custom-pages/resolve?path=/notre-equipe')).title).toBe('Notre équipe');
    expect((await pub('/bootstrap')).settings.header.nav.map((n: any) => n.href)).toContain('/notre-equipe');
    const off = await call('POST', `/custom-pages/${id}/unpublish`);
    expect(off.body.status.state).toBe('offline');
    expect((await pub('/bootstrap')).settings.header.nav.map((n: any) => n.href)).not.toContain('/notre-equipe');
  });

  it('can always be taken off the site, even when its drafted address was taken since', async () => {
    const page = async (title: string) => (await call('POST', '/custom-pages', { title, locale: 'fr' })).body;
    const mine = await page('À retirer');
    await call('POST', `/custom-pages/${mine.id}/publish`);
    await call('PUT', `/custom-pages/${mine.id}`, { route: '/convoitee' });
    const other = await page('Autre page');
    await env.api.db.q('UPDATE custom_pages SET route = $1 WHERE id = $2', ['/convoitee', other.id]);
    const off = await call('POST', `/custom-pages/${mine.id}/unpublish`);
    expect(off).toMatchObject({ status: 200, body: { published: false, route: mine.route } });
    for (const x of [mine, other]) await call('DELETE', `/custom-pages/${x.id}`);
  });

  it('does not let someone without the menu permission publish menu links', async () => {
    const id = (await call('POST', '/custom-pages', { title: 'Avec lien' })).body.id;
    await call('PUT', `/custom-pages/${id}`, { placements: [{ kind: 'header', group: '', label: 'x' }] });
    const editor = await env.userWithRole('editor', token);
    expect((await call('POST', `/custom-pages/${id}/publish`, {}, editor.token)).status).toBe(403);
    expect((await call('POST', `/custom-pages/${id}/publish`)).status).toBe(200);
  });
});

describe('two people editing the same thing', () => {
  it('warns the second, says who and what, and lets them keep theirs', async () => {
    const other = await env.userWithRole('editor', token);
    const mine = (await call('GET', '/pages/home?locale=fr')).body;
    await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'La sienne', lead: '' } } }, other.token);
    const save = { data: { hero: { title: 'La mienne', lead: '' } }, base: mine.base };
    const r = await call('PUT', '/pages/home?locale=fr', save);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'edit_conflict', by: other.email, changes: ['hero.title'] });
    expect((await call('GET', '/pages/home?locale=fr')).body.data.hero.title).toBe('La sienne');
    const kept = await call('PUT', '/pages/home?locale=fr', { ...save, base: r.body.base });
    expect(kept.status).toBe(200);
    // publishing what one has not seen is a conflict too
    expect((await call('POST', '/pages/home/publish?locale=fr', { base: mine.base })).status).toBe(409);
    expect((await call('POST', '/pages/home/publish?locale=fr', { base: kept.body.base })).status).toBe(200);
  });

  it('does not warn someone working in another language', async () => {
    const fr = (await call('GET', '/pages/home?locale=fr')).body;
    await call('PUT', '/pages/home?locale=ar', { data: { hero: { title: 'مرحبا', lead: '' } } });
    const r = await call('PUT', '/pages/home?locale=fr', { data: { hero: { title: 'FR', lead: '' } }, base: fr.base });
    expect(r.status).toBe(200);
    expect((await call('GET', '/pages/home')).body.data.hero.title).toMatchObject({ fr: 'FR', ar: 'مرحبا' });
  });

  it('does the same for settings, blocks, items and built pages', async () => {
    const item = (await call('POST', '/collections/news?locale=fr', { title: 'Partagé' })).body;
    const cp = (await call('POST', '/custom-pages', { title: 'Partagée' })).body;
    for (const [path, base, body] of [
      [`/collections/news/${item.id}?locale=fr`, '_base', (n: number) => ({ title: `v${n}` })],
      [`/custom-pages/${cp.id}`, 'base', (n: number) => ({ title: `v${n}` })],
      ['/settings/site?locale=fr', 'base', (n: number) => ({ data: { name: `v${n}` } })],
      ['/page-blocks/about?locale=fr', 'base', (n: number) => ({ sections: [block('x', `<p>${n}</p>`)] })],
    ] as const) {
      const start = (await call('GET', path)).body[base];
      expect(start, path).toBeTruthy();
      const first = await call('PUT', path, { ...body(1), [base]: start });
      expect(first.status, path).toBe(200);
      const second = await call('PUT', path, { ...body(2), [base]: start });
      expect(second, path).toMatchObject({ status: 409, body: { code: 'edit_conflict', base: first.body[base] } });
    }
  });

  it('never loses a save to another one arriving at the same moment', async () => {
    const id = (await call('POST', '/collections/news?locale=fr', { title: 'Course' })).body.id;
    const results = await Promise.all(
      ['fr', 'en', 'ar', 'fr', 'en', 'ar'].map((l, i) =>
        call('PUT', `/collections/news/${id}?locale=${l}`, { title: `${l}${i}` }),
      ),
    );
    const ok = results.filter((r) => r.status === 200).length;
    expect(results.every((r) => r.status === 200 || r.status === 409)).toBe(true);
    const revisions = (await call('GET', `/revisions/entry/${id}`)).body;
    expect(revisions).toHaveLength(ok + 1);
  });
});

describe('versions', () => {
  it('leave the original to return to after the first save, SEO included, and say what changed', async () => {
    const first = await call('PUT', '/pages/about?locale=fr', { data: {}, seo: { title: 'Un' } });
    expect(first.status).toBe(200);
    await call('PUT', '/pages/about?locale=ar', { data: {}, seo: { title: 'واحد' } });
    const list = (await call('GET', '/revisions/page/about?locale=fr')).body;
    expect(list.map((v: any) => [v.changes, v.locale, v.original, v.current])).toEqual([
      [['__seo.title'], 'ar', false, true],
      [['__seo.title'], 'fr', false, false],
      [[], null, true, false],
    ]);
    const rev = (await call('GET', `/revision/${list[1].id}?locale=fr`)).body;
    expect(rev.seo.title).toBe('Un');
    expect((await call('GET', `/revision/${list[2].id}?locale=fr`)).body.seo.title ?? '').toBe('');
    await call('POST', '/pages/about/publish');
    expect((await call('GET', '/revisions/page/about')).body[0].published).toBeTruthy();
  });

  it('keep what an older Craeftware left, and the state it never recorded', async () => {
    await env.api.db.q(
      `INSERT INTO settings (key, data) VALUES ('footer', '{"columns":[{"title":{"fr":"Avant"},"links":[]}]}')`,
    );
    await env.api.db.q(
      `INSERT INTO revisions (kind, ref, data, created_at) VALUES ('settings', 'footer', '{"columns":[]}', now() - interval '1 day')`,
    );
    await call('PUT', '/settings/footer?locale=fr', { data: { columns: [{ title: 'Après', links: [] }] } });
    const list = (await call('GET', '/revisions/settings/footer')).body;
    expect(list).toHaveLength(3);
    const kept = (await call('GET', `/revision/${list[1].id}?locale=fr`)).body;
    expect(kept.data.columns[0].title).toBe('Avant');
  });
});

describe('the bin', () => {
  it('gives back a deleted item and a deleted page, as drafts, with their address and history', async () => {
    const item = (await call('POST', '/collections/news?locale=fr', { title: 'Jeté', _published: true })).body;
    await call('DELETE', `/collections/news/${item.id}`);
    const cp = (await call('POST', '/custom-pages', { title: 'Jetée' })).body;
    await call('POST', `/custom-pages/${cp.id}/publish`);
    await call('DELETE', `/custom-pages/${cp.id}`);
    const bin = (await call('GET', '/bin')).body;
    expect(bin.slice(0, 2)).toMatchObject([
      { kind: 'custom-page', title: 'Jetée', deletedBy: 'owner@example.test' },
      { kind: 'entry', title: 'Jeté', collection: 'news' },
    ]);
    const a = await call('POST', `/bin/${bin[1].id}/restore`);
    expect(a.body).toMatchObject({ kind: 'entry', collection: 'news', id: item.id });
    const b = await call('POST', `/bin/${bin[0].id}/restore`);
    expect(b.body).toMatchObject({ kind: 'custom-page', id: cp.id });
    expect((await call('GET', `/collections/news/${item.id}?locale=fr`)).body).toMatchObject({
      title: 'Jeté',
      slug: 'jete',
      _status: { state: 'offline' },
    });
    expect((await call('GET', `/revisions/entry/${item.id}`)).body.length).toBeGreaterThan(0);
    expect((await env.req('GET', '/api/public/custom-pages/resolve?path=/jetee')).status).toBe(404);
    expect((await call('POST', `/bin/${bin[1].id}/restore`)).status).toBe(404);
  });

  it('gives another address to a page whose own was taken since', async () => {
    const cp = (await call('POST', '/custom-pages', { title: 'Offres' })).body;
    await call('DELETE', `/custom-pages/${cp.id}`);
    await call('POST', '/custom-pages', { title: 'Offres' });
    const [first] = (await call('GET', '/bin')).body;
    const r = await call('POST', `/bin/${first.id}/restore`);
    expect((await call('GET', `/custom-pages/${r.body.id}`)).body.route).toBe('/offres-2');
  });

  it('shows and restores only what the person may edit', async () => {
    const item = (await call('POST', '/collections/agenda?locale=fr', { title: 'Privé' })).body;
    await call('DELETE', `/collections/agenda/${item.id}`);
    const [first] = (await call('GET', '/bin')).body;
    await call('PUT', '/roles/editor', { permissions: ['collection:news'] });
    const editor = await env.userWithRole('editor', token);
    const list = (await call('GET', '/bin', undefined, editor.token)).body;
    expect(list.every((x: any) => x.collection === 'news')).toBe(true);
    expect((await call('POST', `/bin/${first.id}/restore`, {}, editor.token)).status).toBe(404);
    await call('PUT', '/roles/editor', {
      permissions: ['pages', 'media', 'collection:news', 'collection:agenda'],
    });
  });
});

describe('the preview', () => {
  const draftOf = (url: string) => new URL(url).searchParams.get('fk-draft')!;

  it('shows unsaved texts, SEO and saved draft blocks of a page, in the language edited', async () => {
    await call('PUT', '/page-blocks/about?locale=ar', { sections: [block('p', '<p>كتلة</p>')] });
    const r = await call('POST', '/preview', {
      kind: 'page',
      slug: 'home',
      locale: 'ar',
      data: { hero: { title: 'معاينة', lead: '' } },
      seo: { title: 'سيو' },
    });
    expect(r.body.url).toMatch(/^https:\/\/site\.test\/\?fk-draft=[\w-]+&fk-locale=ar$/);
    const t = draftOf(r.body.url);
    expect((await call('GET', `/preview/${t}`)).body).toEqual({ seen: false });
    // the site passes the token on; without a language of its own, the edited one answers
    const p = await env.req('GET', `/api/public/pages/home?draft=${t}`);
    expect(p.body).toMatchObject({ locale: 'ar', data: { hero: { title: 'معاينة' } }, seo: { title: 'سيو' } });
    expect(p.headers.get('cache-control')).toBe('no-store');
    expect((await call('GET', `/preview/${t}`)).body).toEqual({ seen: true });
    expect((await pub('/pages/home?locale=ar')).data.hero.title).not.toBe('معاينة');
    const about = await call('POST', '/preview', { kind: 'page', slug: 'about', locale: 'ar' });
    expect((await pub(`/pages/about?draft=${draftOf(about.body.url)}`)).data._blocks).toHaveLength(1);
  });

  it('gives a new token for each edit, so a site that keeps answers shows the latest', async () => {
    const one = await call('POST', '/preview', {
      kind: 'page',
      slug: 'home',
      locale: 'fr',
      data: { hero: { title: '1' } },
    });
    const two = await call('POST', '/preview', {
      kind: 'page',
      slug: 'home',
      locale: 'fr',
      data: { hero: { title: '2' } },
      previous: one.body.token,
    });
    expect(two.body.token).not.toBe(one.body.token);
    expect((await pub(`/pages/home?draft=${two.body.token}`)).data.hero.title).toBe('2');
  });

  it('shows an item that was never published, alone and in the list', async () => {
    const r = await call('POST', '/preview', {
      kind: 'entry',
      collection: 'news',
      locale: 'fr',
      data: { title: 'Bientôt' },
    });
    expect(new URL(r.body.url).pathname).toBe('/news/bientot');
    const t = r.body.token;
    expect((await pub(`/collections/news/bientot?draft=${t}`)).title).toBe('Bientôt');
    expect((await pub(`/collections/news?draft=${t}`)).map((x: any) => x.title)).toContain('Bientôt');
    expect((await env.req('GET', '/api/public/collections/news/bientot')).status).toBe(404);
  });

  it('shows the menu and a built page before they are saved', async () => {
    const m = await call('POST', '/preview', {
      kind: 'settings',
      key: 'header',
      locale: 'fr',
      data: { nav: [{ label: 'Essai', href: '/essai' }] },
    });
    expect((await pub(`/bootstrap?draft=${m.body.token}`)).settings.header.nav[0].label).toBe('Essai');
    const c = await call('POST', '/preview', {
      kind: 'custom-page',
      title: 'Page',
      route: '/page',
      locale: 'fr',
      doc: { hero: { title: 'Page <script>1</script>' } },
      placements: [{ kind: 'header', group: '', label: 'Lien' }],
    });
    expect(c.body.url).toMatch(/^https:\/\/site\.test\/preview\?t=[\w-]+&fk-draft=[\w-]+&fk-locale=fr$/);
    const shown = await pub(`/custom-pages/preview/${c.body.token}`);
    expect(shown.title).toBe('Page');
    expect(JSON.stringify(shown)).not.toContain('<script');
    expect((await pub(`/bootstrap?draft=${c.body.token}`)).settings.header.nav.map((n: any) => n.label)).toContain(
      'Lien',
    );
  });

  it('needs the permission of what it shows, and never publishes an unsafe address', async () => {
    const editor = await env.userWithRole('editor', token);
    expect((await call('POST', '/preview', { kind: 'settings', key: 'header', data: {} }, editor.token)).status).toBe(
      403,
    );
    const r = await call('POST', '/preview', {
      kind: 'entry',
      collection: 'agenda',
      locale: 'fr',
      data: { title: 'x', link: 'javascript:alert(1)' },
    });
    expect((await pub(`/collections/agenda?draft=${r.body.token}`)).at(-1).link).toBe('');
  });
});

describe('links', () => {
  it('offers pages, built pages and items to link to, drafts only to who may edit them', async () => {
    const cp = (await call('POST', '/custom-pages', { title: 'Page secrète' })).body;
    const all = (await call('GET', '/links?locale=fr')).body;
    expect(all).toContainEqual(expect.objectContaining({ kind: 'page', href: '/about', label: 'À propos' }));
    expect(all).toContainEqual(expect.objectContaining({ kind: 'built', href: cp.route, online: false }));
    expect(all.find((l: any) => l.kind === 'entry' && l.href === '/news/bienvenue')).toMatchObject({
      label: 'Bienvenue',
      group: 'Actualités',
      online: true,
    });
    await call('PUT', '/roles/editor', { permissions: ['media'] });
    const editor = await env.userWithRole('editor', token);
    const few = (await call('GET', '/links?locale=fr', undefined, editor.token)).body;
    expect(few.map((l: any) => l.href)).not.toContain(cp.route);
  });
});

describe('the upgrade', () => {
  it('keeps what is online online, and what was a draft a draft', async () => {
    const own = await createTestDatabase();
    const db = Db.connect(own.url);
    try {
      await migrate(
        db,
        MIGRATIONS.filter((m) => m.id < 5),
      );
      await db.q(`INSERT INTO pages (slug, data, seo) VALUES ('home', '{"a":1}', '{"title":"t"}')`);
      await db.q(`INSERT INTO entries (collection, slug, data, published) VALUES
        ('news', 'on', '{"title":"on"}', true), ('news', 'off', '{"title":"off"}', false), ('news', 'was', '{}', false)`);
      await db.q(
        `INSERT INTO audit_logs (action, section, target_id) VALUES ('entry.unpublish', 'collection:news', '3')`,
      );
      await db.q(
        `INSERT INTO custom_pages (locale, translation_group, route, published) VALUES ('fr', 'g', '/x', true)`,
      );
      await db.q(`INSERT INTO page_blocks (slug, locale, sections) VALUES ('home', 'fr', '[1]')`);
      await db.q(`INSERT INTO settings (key, data) VALUES ('header', '{"nav":[]}')`);
      expect((await migrate(db))[0]).toBe(5);
      const rows = await db.q(
        'SELECT slug, published, draft, published_at IS NOT NULL AS was FROM entries ORDER BY id',
      );
      expect(rows).toEqual([
        { slug: 'on', published: true, draft: null, was: true },
        { slug: 'off', published: false, draft: null, was: false },
        { slug: 'was', published: false, draft: null, was: true },
      ]);
      for (const t of ['pages', 'settings', 'custom_pages', 'page_blocks'])
        expect(await db.q(`SELECT draft, published_at = updated_at AS same FROM ${t}`), t).toEqual([
          { draft: null, same: true },
        ]);
      expect(await db.one('SELECT data, seo FROM pages')).toEqual({ data: { a: 1 }, seo: { title: 't' } });
    } finally {
      await db.close();
      await own.drop();
    }
  });

  it('never edits a migration that shipped', () => {
    const src = fs.readFileSync(new URL('../src/migrations.ts', import.meta.url), 'utf8');
    expect(src.match(/^ {4}id: \d+/gm)).toHaveLength(MIGRATIONS.length);
  });
});

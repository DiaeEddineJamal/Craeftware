/*
 * A project made before the ready-made blocks existed, once upgraded: editors are not offered what its
 * site may not draw, and a page that holds such a block anyway says so, saved or published.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineSite } from '@craeftware/schema';
import { startApi } from './helpers.js';
import { site } from './site.js';

let env: Awaited<ReturnType<typeof startApi>>;
let token: string;
beforeAll(async () => {
  const { builder: _, ...before } = site.input;
  env = await startApi({ site: defineSite(before) });
  token = await env.login();
});
afterAll(() => env.close());
const call = (method: string, p: string, body?: unknown) =>
  env.req(method, `/api/admin${p}`, { token, body, headers: { 'accept-language': 'fr' } });

describe('the block library of an upgraded project', () => {
  it('offers the blocks it had', async () => {
    const { builder } = (await call('GET', '/schema')).body;
    expect(builder.blocks.map((b: any) => b.type)).not.toContain('cards');
    expect(builder.templates.map((x: any) => x.key)).toEqual(['blank', 'article']);
    expect(builder.heroFields.map((x: any) => x.name)).not.toContain('video');
  });

  it('warns about a block the site is not known to draw, on opening, saving and in added blocks', async () => {
    const page = (await call('POST', '/custom-pages', { title: 'Offre', locale: 'fr' })).body;
    const sections = [
      { layout: '1', columns: [[{ id: 'c', type: 'cards', data: { columns: '3', items: [{ title: 'Un' }] } }]] },
    ];
    const hero = { ...page.doc.hero, style: 'image', video: { src: '/uploads/a.mp4' } };
    const saved = await call('PUT', `/custom-pages/${page.id}`, { doc: { ...page.doc, hero, sections } });
    expect(saved.status).toBe(200);
    expect(saved.body.doc.sections[0].columns[0][0].type).toBe('cards');
    expect(saved.body.warnings).toHaveLength(2);
    expect(saved.body.warnings[0]).toContain('Vidéo de l’en-tête');
    expect((await call('GET', `/custom-pages/${page.id}`)).body.warnings).toEqual(saved.body.warnings);
    expect((await call('PUT', '/page-blocks/home?locale=fr', { sections })).body.warnings).toHaveLength(1);
    expect((await call('GET', '/page-blocks/home?locale=fr')).body.warnings).toHaveLength(1);
    // the page's own editor publishes them too, so it says the same
    const home = (await call('GET', '/pages/home?locale=fr')).body;
    expect(home.warnings).toHaveLength(1);
    const online = await call('POST', '/pages/home/publish?locale=fr', { base: home.base });
    expect([online.status, online.body.warnings]).toEqual([200, home.warnings]);
  });

  it('checks the addresses in it all the same', async () => {
    const page = (await call('POST', '/custom-pages', { title: 'Piège', locale: 'fr' })).body;
    const bad = { src: 'javascript:alert(1)' };
    for (const doc of [
      { ...page.doc, hero: { ...page.doc.hero, video: bad } },
      { ...page.doc, sections: [{ layout: '1', columns: [[{ id: 'g', type: 'cards', data: { items: [{ image: bad }] } }]] }] }, // prettier-ignore
    ])
      expect((await call('PUT', `/custom-pages/${page.id}`, { doc })).body.code).toBe('address_refused');
  });
});

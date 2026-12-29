/*
 * Links to built pages go where this project's menu and footer really hold links: a project made by
 * the wizard has a one-level menu and a flat list of footer links, not columns.
 */
import { defineSite, f } from '@craeftware/schema';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startApi } from './helpers.js';
import { siteInput } from './site.js';

const link = () => [f.text('label', 'Label'), f.text('href', 'Link', { localized: false })];
const wizard = defineSite({
  ...siteInput,
  settings: [
    { key: 'header', label: 'Header', public: true, fields: [f.list('nav', 'Menu', link())], defaults: { nav: [] } },
    {
      key: 'footer',
      label: 'Footer',
      public: true,
      fields: [f.list('links', { fr: 'Liens', en: 'Links' }, link()), f.text('copyright', 'Copyright')],
      defaults: { links: [{ label: 'Contact', href: '/contact' }], copyright: '©' },
    },
  ],
});

let env: Awaited<ReturnType<typeof startApi>>;
let token: string;
beforeAll(async () => {
  env = await startApi({ site: wizard });
  token = await env.login();
});
afterAll(() => env.close());

it('offers the places this menu and footer have, and puts the links there', async () => {
  const call = async (method: string, p: string, body?: unknown) =>
    (await env.req(method, `/api/admin${p}`, { token, body, headers: { 'accept-language': 'fr' } })).body;
  const targets = await call('GET', '/custom-pages/targets?locale=fr');
  expect(targets.nav).toEqual([]); // one level: nothing to go under
  expect(targets.footer).toEqual({ columns: [], lists: [{ column: '__links', label: 'Liens', links: ['Contact'] }] });
  expect(targets.can).toEqual({ header: true, footer: true });

  const { id } = await call('POST', '/custom-pages', { title: 'Équipe' });
  await call('PUT', `/custom-pages/${id}`, {
    published: true,
    placements: [
      { kind: 'header', group: '', label: 'Équipe' },
      { kind: 'footer', column: '__links', label: 'Équipe' },
      // saved by an older back office, for a footer this site doesn't have
      { kind: 'footer', column: '__legal', label: 'Ancien', position: 'start' },
    ],
  });
  const { settings } = (await env.req('GET', '/api/public/bootstrap?locale=fr')).body;
  expect(settings.header.nav).toMatchObject([{ label: 'Équipe', href: '/equipe' }]);
  expect(settings.footer.links).toEqual([
    { label: 'Ancien', href: '/equipe' },
    { label: 'Contact', href: '/contact' },
    { label: 'Équipe', href: '/equipe' },
  ]);
  expect(Object.keys(settings.footer).sort()).toEqual(['copyright', 'links']);
});

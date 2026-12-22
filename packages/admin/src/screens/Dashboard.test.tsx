import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderAt, Route } from '@/test/render';
import { Dashboard } from './Dashboard';

const SCHEMA = {
  name: 'Site',
  siteUrl: null,
  locales: [
    { code: 'fr', label: 'Français', dir: 'ltr' },
    { code: 'ar', label: 'العربية', dir: 'rtl' },
  ],
  defaultLocale: 'fr',
  localizeByDefault: true,
  pages: [],
  collections: [
    { name: 'news', label: 'Actualités', singular: 'Actualité', titleField: 'title', fields: [] },
    { name: 'jobs', label: 'Offres', singular: 'Offre', titleField: 'title', fields: [] },
  ],
  settings: [],
  forms: [],
  brand: { name: 'Site' },
  permissions: [],
  builder: {},
};
const me = (role: string, permissions: string[]) => ({
  admin: { id: 1, email: 'a@b.ma', name: 'A', role, roleLabel: role, permissions },
});
const at = '2026-12-20T10:00:00Z';
const API = {
  'GET /api/admin/schema': () => SCHEMA,
  'GET /api/admin/stats': () => ({ entries: [], submissions: [], media: { n: 0, size: 0 }, recentSubmissions: [] }),
  'GET /api/admin/dashboard': () => ({
    drafts: {
      total: 8,
      items: [
        {
          kind: 'entry',
          ref: '4',
          title: 'Portes ouvertes',
          collection: 'news',
          collectionLabel: 'Actualités',
          at,
          by: 'sara',
        },
        { kind: 'custom-page', ref: '7', title: '', locale: 'ar', at, by: 'sara' },
      ],
    },
    recent: [{ kind: 'settings', ref: 'footer', title: 'Pied de page', at, by: 'omar' }],
    requests: { open: 2, late: 1, due: at },
  }),
  'GET /api/admin/translations/summary': () => [
    {
      locale: 'ar',
      total: 9,
      missing: 1,
      outdated: 1,
      items: [
        { kind: 'page', ref: 'home', title: 'Accueil', missing: 3, outdated: 0 },
        { kind: 'custom-page', ref: 'group', id: 12, title: 'Concours', missing: 1, outdated: 0 },
      ],
    },
  ],
};
afterEach(() => vi.unstubAllGlobals());
const open = () => renderAt('/', <Route path="/" element={<Dashboard />} />);
const href = (name: string | RegExp) => screen.getByRole('link', { name }).getAttribute('href');

describe('the dashboard', () => {
  it('shows what waits and leads to each', async () => {
    mockApi({ ...API, 'GET /api/auth/me': () => me('superadmin', []) });
    open();
    expect((await screen.findAllByText('À publier')).length).toBeGreaterThan(0);
    expect(href(/^Portes ouvertes/)).toBe('/collections/news/4');
    expect(href(/^Sans titre/)).toBe('/custom-pages/7');
    expect(screen.getByText('et 6 de plus')).toBeTruthy();
    expect(href(/^Pied de page/)).toBe('/settings/footer');
    expect(href(/a dépassé son délai/)).toBe('/privacy');
    expect(await screen.findByText('2 contenus')).toBeTruthy();
    expect(href(/^Accueil 3 textes à traduire|^Accueil3 textes/)).toBe('/pages/home?lang=ar');
    expect(href(/^Concours/)).toBe('/custom-pages/12');
  });

  it('offers the shortcuts a person has the rights for', async () => {
    mockApi({
      ...API,
      'GET /api/admin/dashboard': () => ({ drafts: { total: 0, items: [] }, recent: [], requests: null }),
      'GET /api/admin/translations/summary': () => [],
      'GET /api/auth/me': () => me('editor', ['collection:news']),
    });
    open();
    const nav = await screen.findByRole('navigation', { name: 'Raccourcis' });
    expect(within(nav).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/collections/news/new']); // prettier-ignore
    expect(screen.getByText('Tout est en ligne')).toBeTruthy();
    expect(screen.queryByText('Dernières demandes')).toBeNull();
    expect(screen.queryByText('Demandes sur les données')).toBeNull();
  });
});

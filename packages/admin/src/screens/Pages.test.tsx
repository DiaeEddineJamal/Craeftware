import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/App';
import { mockApi, renderAt, Route } from '@/test/render';
import { groupStatus, PagesList } from './Pages';

const SCHEMA = {
  name: 'Site',
  siteUrl: 'https://site.test',
  locales: [
    { code: 'fr', label: 'Français', dir: 'ltr' },
    { code: 'ar', label: 'العربية', dir: 'rtl' },
  ],
  defaultLocale: 'fr',
  localizeByDefault: true,
  pages: [],
  collections: [],
  settings: [],
  forms: [],
  brand: { name: 'Site' },
  permissions: [],
  builder: { templates: [{ key: 'blank', label: 'Vide' }], seoFields: [] },
};
const status = (state: string, updatedAt: string | null = null, updatedBy: string | null = null) => ({
  state,
  updatedAt,
  updatedBy,
  publishedAt: state === 'published' || state === 'changed' ? '2026-12-01T10:00:00Z' : null,
});
const SITE = [
  { slug: 'home', label: 'Accueil', route: '/', sections: 2, blocks: true, ...status('published') },
  { slug: 'terms', label: 'Mentions légales', route: '/mentions', group: 'Légal', blocks: false, ...status('changed') },
];
const built = (id: number, group: string, locale: string, title: string, s: ReturnType<typeof status>) => ({
  id,
  translationGroup: group,
  locale,
  title,
  route: `/${id}`,
  liveRoute: s.publishedAt ? `/${id}` : null,
  blocks: 1,
  sections: 1,
  status: s,
});
const BUILT = [
  built(4, 'g1', 'ar', 'عرض', status('draft', '2026-12-20T10:00:00Z', 'sara')),
  built(3, 'g1', 'fr', 'Offre', status('published', '2026-12-10T10:00:00Z', 'omar')),
  built(5, 'g2', 'fr', 'Concours', status('draft', '2026-12-11T10:00:00Z', 'omar')),
];
const API = {
  'GET /api/admin/schema': () => SCHEMA,
  'GET /api/admin/pages': () => SITE,
  'GET /api/admin/custom-pages': () => BUILT,
  'GET /api/admin/translations': (_b: any, url: URL) =>
    url.searchParams.get('kind') === 'page'
      ? [
          { ref: 'home', title: 'Accueil', version: 1, languages: { ar: { missing: 3, outdated: 0 } } },
          { ref: 'terms', title: 'Mentions', version: 1, languages: { ar: { missing: 0, outdated: 0 } } },
        ]
      : [
          { ref: 'g1', title: 'Offre', version: 1, languages: { ar: { missing: 0, outdated: 1 } } },
          { ref: 'g2', title: 'Concours', version: 1, languages: { ar: { missing: 1, outdated: 0 } } },
        ],
};
afterEach(() => vi.unstubAllGlobals());
const list = () =>
  renderAt(
    '/pages',
    <>
      <Route path="/pages" element={<PagesList />} />
      <Route path="*" element={<p>elsewhere</p>} />
    </>,
  );
const row = async (title: string) => (await screen.findByText(title)).closest('li')!;

describe('the pages', () => {
  it('lists the site’s pages and the ones built here together, one row per page', async () => {
    mockApi(API);
    list();
    const offre = await row('Offre');
    expect(screen.getByText('4 pages')).toBeTruthy();
    expect(screen.queryByText('عرض')).toBeNull();
    // one language online, the other not: there is something to publish
    expect(within(offre).getByText('Modifications non publiées')).toBeTruthy();
    expect(offre.textContent).toContain('par sara');
    expect(screen.getByRole('heading', { name: 'Légal' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Pages composées' })).toBeTruthy();
  });

  it('says where each language is, and leads to it', async () => {
    mockApi(API);
    list();
    const home = await row('Accueil');
    const ar = await within(home).findByRole('link', { name: 'العربية : 3 textes à traduire' });
    expect(ar.getAttribute('href')).toBe('/pages/home?lang=ar');
    const offre = await row('Offre');
    const old = await within(offre).findByRole('link', { name: 'العربية : À revoir : la page a changé depuis' });
    expect(old.getAttribute('href')).toBe('/custom-pages/4');
    // not made yet: from the editor of the language it has
    const none = within(await row('Concours')).getByRole('link', { name: 'العربية : Pas encore traduite' });
    expect(none.getAttribute('href')).toBe('/custom-pages/5');
  });

  it('filters by state, by translation and by a word in any language', async () => {
    mockApi(API);
    list();
    await row('Offre');
    fireEvent.click(await screen.findByRole('button', { name: /^À traduire/ }));
    expect(screen.queryByText('Mentions légales')).toBeNull();
    expect(screen.getByText('Accueil')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Tous/ }));
    fireEvent.change(screen.getByLabelText('Filtrer'), { target: { value: 'عرض' } });
    expect(screen.getByText('Offre')).toBeTruthy();
    expect(screen.queryByText('Accueil')).toBeNull();
    fireEvent.change(screen.getByLabelText('Filtrer'), { target: { value: 'zzz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Effacer la recherche' }));
    expect(screen.getByText('Accueil')).toBeTruthy();
  });

  it('puts a built page in the bin with all its languages, once it was confirmed', async () => {
    const { calls } = mockApi({
      ...API,
      'DELETE /api/admin/custom-pages/3': () => ({ ok: true }),
      'DELETE /api/admin/custom-pages/4': () => ({ ok: true }),
    });
    list();
    fireEvent.click(within(await row('Offre')).getByRole('button', { name: 'Actions pour « Offre »' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Supprimer' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Français, العربية');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(2));
  });

  it('keeps the old list’s address', () => {
    const inside = routes.flatMap((r) => r.children ?? []);
    const old = inside.find((r) => r.path === 'custom-pages')!.element as React.ReactElement<{ to: string }>;
    expect(old.props.to).toBe('/pages');
    expect(inside.some((r) => r.path === 'custom-pages/:id')).toBe(true);
  });

  it('gives several versions one state', () => {
    const s = (...states: string[]) => groupStatus(states.map((x) => ({ status: status(x) as any }))).state;
    expect(s('published', 'published')).toBe('published');
    expect(s('published', 'draft')).toBe('changed');
    expect(s('offline', 'draft')).toBe('draft');
    expect(s('offline', 'offline')).toBe('offline');
  });
});

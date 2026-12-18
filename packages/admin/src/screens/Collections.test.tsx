import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { f } from '@frescokit/schema';
import { mockApi, renderAt, Route } from '@/test/render';
import { CollectionItem, CollectionList } from './Collections';

const SCHEMA = {
  name: 'Site',
  siteUrl: null,
  locales: [{ code: 'fr', label: 'Français', dir: 'ltr' }],
  defaultLocale: 'fr',
  localizeByDefault: true,
  pages: [],
  collections: [
    {
      name: 'news',
      label: 'Actualités',
      singular: 'Actualité',
      titleField: 'title',
      fields: [f.text('title', 'Titre'), f.text('slug', 'Identifiant', { localized: false })],
    },
  ],
  settings: [],
  forms: [],
  brand: { name: 'Site' },
  permissions: [],
  builder: { seoFields: [] },
};
const entry = (id: number, title: string, published = true) => ({
  id,
  slug: `s${id}`,
  title,
  _published: published,
  _sort: id,
  _updatedAt: '2026-12-01T10:00:00Z',
});

afterEach(() => vi.unstubAllGlobals());

const routes = (
  <>
    <Route path="/collections/:name" element={<CollectionList />} />
    <Route path="/collections/:name/:id" element={<CollectionItem />} />
  </>
);

describe('collections', () => {
  it('lists items, filters by status, and unpublishes one without touching its content', async () => {
    const { calls } = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'GET /api/admin/collections/news': () => [entry(1, 'Un'), entry(2, 'Deux', false)],
      'GET /api/admin/collections/news/1': () => entry(1, 'Un'),
      'PUT /api/admin/collections/news/1': (b) => b,
    });
    renderAt('/collections/news', routes);
    expect(await screen.findByText('Un')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Brouillon' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Brouillon' }));
    await waitFor(() => expect(screen.queryByText('Un')).toBeNull());
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Tous' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Tous' }));
    const row = (await screen.findByText('Un')).closest('li')!;
    fireEvent.click(within(row).getByRole('switch', { name: 'Publié' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ title: 'Un', slug: 's1', _published: false });
  });

  it('creates an item and moves to its address', async () => {
    const { calls } = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'POST /api/admin/collections/news': (b) => ({ ...entry(7, b.title), slug: 'nouvelle' }),
      'GET /api/admin/collections/news/7': () => ({ ...entry(7, 'Nouvelle'), slug: 'nouvelle' }),
    });
    renderAt('/collections/news/new', routes);
    fireEvent.change(await screen.findByLabelText('Titre'), { target: { value: 'Nouvelle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ title: 'Nouvelle', _published: true });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/admin/collections/news/7')).toBe(true));
  });
});

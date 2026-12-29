import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { f } from '@craeftware/schema';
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
  _base: `b${id}`,
  _slug: published ? `s${id}` : null,
  _status: {
    state: published ? 'published' : 'draft',
    updatedAt: '2026-12-01T10:00:00Z',
    updatedBy: 'sara',
    publishedAt: published ? '2026-12-01T10:00:00Z' : null,
  },
});

afterEach(() => vi.unstubAllGlobals());

const routes = (
  <>
    <Route path="/collections/:name" element={<CollectionList />} />
    <Route path="/collections/:name/:id" element={<CollectionItem />} />
  </>
);

describe('collections', () => {
  it('lists items, filters by status, and takes one off the site from its menu', async () => {
    const { calls } = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'GET /api/admin/collections/news': () => [entry(1, 'Un'), entry(2, 'Deux', false)],
      'POST /api/admin/collections/news/1/unpublish': () => entry(1, 'Un', false),
    });
    renderAt('/collections/news', routes);
    expect(await screen.findByText('Un')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Brouillon/ }));
    await waitFor(() => expect(screen.queryByText('Un')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /^Tous/ }));
    await screen.findByText('Un');
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour « Un »' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Retirer du site' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/1/unpublish'))).toBe(true));
    // nothing of its content was sent
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('creates an item and moves to its address', async () => {
    const { calls } = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'POST /api/admin/collections/news': (b) => ({ ...entry(7, b.title, false), slug: 'nouvelle' }),
      'GET /api/admin/collections/news/7': () => ({ ...entry(7, 'Nouvelle', false), slug: 'nouvelle' }),
    });
    renderAt('/collections/news/new', routes);
    fireEvent.change(await screen.findByLabelText('Titre'), { target: { value: 'Nouvelle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ title: 'Nouvelle', slug: '' });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/admin/collections/news/7')).toBe(true));
  });
});

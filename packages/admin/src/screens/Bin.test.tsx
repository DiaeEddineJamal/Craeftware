import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { mockApi, renderAt, Route } from '@/test/render';
import { Bin } from './Bin';

afterEach(() => vi.unstubAllGlobals());

it('lists what was deleted, by whom, and gives it back', async () => {
  let rows = [
    {
      id: 5,
      kind: 'entry',
      title: 'Portes ouvertes',
      collectionLabel: 'Actualités',
      deletedAt: '2026-12-20T10:00:00Z',
      deletedBy: 'sara@atlas.ma',
    },
  ];
  const { calls } = mockApi({
    'GET /api/admin/bin': () => [200, rows],
    'POST /api/admin/bin/5/restore': () => {
      rows = [];
      return { kind: 'entry', collection: 'news', id: 3 };
    },
  });
  renderAt('/bin', <Route path="/bin" element={<Bin />} />);
  expect((await screen.findByText(/Actualités/)).textContent).toContain('sara@atlas.ma');
  fireEvent.click(screen.getByRole('button', { name: 'Restaurer « Portes ouvertes »' }));
  expect(await screen.findByText('La corbeille est vide')).toBeTruthy();
  expect(await screen.findByText('Restauré, hors du site.')).toBeTruthy();
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
});

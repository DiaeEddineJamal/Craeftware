import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderAt, Route } from '@/test/render';
import { Submissions } from './Submissions';

const SCHEMA = {
  name: 'Site',
  siteUrl: null,
  locales: [{ code: 'fr', label: 'Français', dir: 'ltr' }],
  defaultLocale: 'fr',
  localizeByDefault: true,
  pages: [],
  collections: [],
  settings: [],
  forms: [
    {
      type: 'contact',
      label: 'Contact',
      fields: [
        { name: 'firstName', label: 'Prénom' },
        { name: 'email', label: 'E-mail' },
      ],
    },
  ],
  brand: { name: 'Site' },
  permissions: [],
  builder: { seoFields: [] },
};

afterEach(() => vi.unstubAllGlobals());

describe('submissions', () => {
  it('shows the answers with the form’s labels and the consent proof, and marks a new one as read', async () => {
    const { calls } = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'GET /api/admin/submissions': () => [
        {
          id: 4,
          type: 'contact',
          data: { firstName: 'Salma', email: 'salma@example.test', _ref: 'CON-1' },
          status: 'new',
          created_at: '2026-12-18T10:00:00Z',
          locale: 'fr',
          consent: { at: '2026-12-18T10:00:00Z', locale: 'fr', version: 'abc', text: 'J’accepte.' },
          marketing: null,
          retain_until: '2027-12-18T10:00:00Z',
          held_until: null,
          anonymised_at: null,
        },
      ],
      'PATCH /api/admin/submissions/4': (b) => ({ id: 4, status: b.status }),
    });
    renderAt('/submissions?open=4', <Route path="/submissions" element={<Submissions />} />);
    expect(await screen.findByText('Prénom')).toBeTruthy();
    expect(screen.getByText('CON-1')).toBeTruthy();
    expect(screen.getByText('J’accepte.')).toBeTruthy();
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'read' }));
  });
});

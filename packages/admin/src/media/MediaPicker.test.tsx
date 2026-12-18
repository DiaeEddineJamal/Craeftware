import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { f } from '@frescokit/schema';
import { newQueryClient, Providers } from '@/app/App';
import { EditProvider } from '@/fields/context';
import { FieldsForm } from '@/fields/FieldsForm';
import { mockApi } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

function Harness({ spy }: { spy(v: any): void }) {
  const [v, setV] = useState<any>({});
  return (
    <EditProvider
      value={{
        locale: { code: 'fr', label: 'Français', dir: 'ltr' },
        defaultLocale: 'fr',
        localizeByDefault: true,
        routes: [],
      }}
    >
      <FieldsForm
        fields={[f.image('cover', 'Couverture')]}
        value={v}
        onChange={(n) => {
          setV(n);
          spy(n);
        }}
      />
    </EditProvider>
  );
}

describe('the media picker', () => {
  it('fills an image field from the library, with the image’s alt text', async () => {
    const { calls } = mockApi({
      'GET /api/admin/media': () => [
        {
          id: 1,
          filename: 'a.jpg',
          original_name: 'plage.jpg',
          mime: 'image/jpeg',
          size: 10,
          url: '/uploads/a.jpg',
          alt: 'Une plage',
          folder: null,
          created_at: '2026-12-01',
        },
      ],
    });
    localStorage.setItem('fk-admin-locale', 'fr');
    const spy = vi.fn();
    render(
      <Providers client={newQueryClient()}>
        <Harness spy={spy} />
      </Providers>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Choisir…' })[0]!);
    fireEvent.click(await screen.findByRole('button', { name: /plage\.jpg/ }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith({ cover: { src: '/uploads/a.jpg', alt: 'Une plage' } }));
    expect(calls.find((c) => c.path === '/api/admin/media')).toBeTruthy();
    expect(new URL('http://x' + (globalThis.fetch as any).mock.calls[0][0]).searchParams.get('kind')).toBe('image');
  });
});

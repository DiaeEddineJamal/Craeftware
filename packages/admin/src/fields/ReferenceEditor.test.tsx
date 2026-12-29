import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { f } from '@craeftware/schema';
import { newQueryClient, Providers } from '@/app/Providers';
import { mockApi } from '@/test/render';
import { ReferenceEditor } from './ReferenceEditor';

const SCHEMA = {
  name: 'Site',
  locales: [{ code: 'fr', label: 'Français', dir: 'ltr' }],
  defaultLocale: 'fr',
  localizeByDefault: true,
  pages: [],
  collections: [{ name: 'news', label: 'Actualités', singular: 'Actualité', titleField: 'title', fields: [] }],
  settings: [],
  forms: [],
  brand: { name: 'Site' },
  permissions: [],
  builder: { seoFields: [] },
};

function Harness({ multiple, initial, spy }: { multiple: boolean; initial: any; spy(v: any): void }) {
  const [v, setV] = useState(initial);
  return (
    <ReferenceEditor
      id="ref"
      field={f.ref('related', 'Liées', 'news', { multiple })}
      value={v}
      onChange={(n: any) => {
        setV(n);
        spy(n);
      }}
    />
  );
}

const mount = (multiple: boolean, initial: any) => {
  localStorage.setItem('fk-admin-locale', 'fr');
  mockApi({
    'GET /api/admin/schema': () => SCHEMA,
    'GET /api/admin/collections/news': () => [
      { id: 1, slug: 'pluie', title: { fr: 'Il pleut' } },
      { id: 2, slug: 'soleil', title: { fr: 'Grand soleil' } },
    ],
  });
  const spy = vi.fn();
  render(
    <Providers client={newQueryClient()}>
      <Harness multiple={multiple} initial={initial} spy={spy} />
    </Providers>,
  );
  return spy;
};

afterEach(() => vi.unstubAllGlobals());

describe('reference editor', () => {
  it('picks one item by typing words of its title, and stores its slug', async () => {
    const spy = mount(false, '');
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'grand' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Grand soleil' }));
    expect(spy).toHaveBeenLastCalledWith('soleil');
  });

  it('keeps a stored slug the collection no longer has visible, named as unknown', async () => {
    mount(true, ['pluie', 'parti']);
    await waitFor(() => expect(screen.getAllByText('Il pleut').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Élément introuvable (parti)').length).toBeGreaterThan(0);
  });
});

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { f } from '@frescokit/schema';
import { mockApi, renderAt, Route } from '@/test/render';
import { PageEditor } from './Pages';

const SCHEMA = {
  name: 'Site',
  siteUrl: null,
  locales: [
    { code: 'fr', label: 'Français', dir: 'ltr' },
    { code: 'ar', label: 'العربية', dir: 'rtl' },
  ],
  defaultLocale: 'fr',
  localizeByDefault: true,
  pages: [
    {
      slug: 'home',
      label: 'Accueil',
      route: '/',
      sections: [
        { key: 'hero', label: 'En-tête', fields: [f.text('title', 'Titre')] },
        { key: 'about', label: 'À propos', fields: [f.textarea('text', 'Texte')] },
      ],
      defaults: {},
    },
  ],
  collections: [],
  settings: [],
  forms: [],
  brand: { name: 'Site' },
  permissions: [],
  builder: { seoFields: [f.text('title', 'Titre SEO')] },
};

afterEach(() => vi.unstubAllGlobals());

describe('the page editor', () => {
  it('edits one language, keeps the default language as hints, and saves to that language', async () => {
    const { calls } = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'GET /api/admin/pages/home': (_b, url) =>
        url.searchParams.get('locale') === 'ar'
          ? { data: { hero: { title: '' }, about: { text: '' } }, seo: {} }
          : { data: { hero: { title: 'Bienvenue' }, about: { text: 'Texte' } }, seo: {} },
      'PUT /api/admin/pages/home': (b) => ({ ok: true, data: b.data, seo: b.seo }),
    });
    renderAt('/pages/home?lang=ar', <Route path="/pages/:slug" element={<PageEditor />} />);

    const title = await screen.findByLabelText('Titre');
    expect(title.getAttribute('dir')).toBe('rtl');
    await waitFor(() => expect(title.getAttribute('placeholder')).toContain('Bienvenue'));
    fireEvent.change(title, { target: { value: 'أهلا' } });
    // hide the second section
    fireEvent.click(screen.getAllByRole('switch', { name: 'Visible sur le site' })[1]!);
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body.data).toEqual({ hero: { title: 'أهلا' }, about: { text: '', _hidden: true } });
    const url = (globalThis.fetch as any).mock.calls.find((c: any[]) => c[1]?.method === 'PUT')[0] as string;
    expect(url).toContain('locale=ar');
    expect(await screen.findByRole('button', { name: 'Enregistré' })).toBeTruthy();
  });
});

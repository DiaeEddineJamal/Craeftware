import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { f } from '@craeftware/schema';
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const status = (state: string, by: string | null = null) => ({
  state,
  updatedAt: by ? '2026-12-20T10:00:00Z' : null,
  updatedBy: by,
  publishedAt: null,
});
const page = (title: string, state = 'published', base = 'b1') => ({
  data: { hero: { title }, about: { text: 'Texte' } },
  seo: {},
  base,
  status: status(state),
  blocks: 2,
});
const open = (path = '/pages/home') => renderAt(path, <Route path="/pages/:slug" element={<PageEditor />} />);
const sent = (calls: { method: string; path: string; body: any }[], method: string, end: string) =>
  calls.find((c) => c.method === method && c.path.endsWith(end));

describe('the page editor', () => {
  it('edits one language, keeps the default language as hints, and saves a draft of that language', async () => {
    const { calls } = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'GET /api/admin/pages/home': (_b, url) =>
        url.searchParams.get('locale') === 'ar'
          ? { ...page(''), data: { hero: { title: '' }, about: { text: '' } } }
          : page('Bienvenue'),
      'PUT /api/admin/pages/home': (b) => ({ ...page(''), ...b, base: 'b2', status: status('changed', 'sara') }),
    });
    open('/pages/home?lang=ar');

    const title = await screen.findByLabelText('Titre');
    expect(title.getAttribute('dir')).toBe('rtl');
    await waitFor(() => expect(title.getAttribute('placeholder')).toContain('Bienvenue'));
    fireEvent.change(title, { target: { value: 'أهلا' } });
    // each section's switch is named by its section
    fireEvent.click(screen.getByRole('switch', { name: 'Afficher « À propos » sur le site' }));
    expect(screen.getByText('Modifications non enregistrées')).toBeTruthy();
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    expect(await screen.findByText('Modifications non publiées')).toBeTruthy();
    const put = sent(calls, 'PUT', '/home')!;
    expect(put.body.data).toEqual({ hero: { title: 'أهلا' }, about: { text: '', _hidden: true } });
    expect(put.body.base).toBe('b1');
    const url = (globalThis.fetch as any).mock.calls.find((c: any[]) => c[1]?.method === 'PUT')[0] as string;
    expect(url).toContain('locale=ar');
    expect(screen.getByRole('button', { name: 'Enregistré' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Publier' }).hasAttribute('disabled')).toBe(false);
  });

  it('saves what is typed, then publishes it, in one press', async () => {
    const { calls } = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'GET /api/admin/pages/home': () => page('Un'),
      'PUT /api/admin/pages/home': (b) => ({ ...page('', 'changed', 'b2'), ...b, base: 'b2' }),
      'POST /api/admin/pages/home/publish': () => page('Deux', 'published', 'b2'),
    });
    open();
    fireEvent.change(await screen.findByLabelText('Titre'), { target: { value: 'Deux' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publier' }));
    expect(await screen.findByText('Publié : c’est en ligne.')).toBeTruthy();
    expect(sent(calls, 'POST', '/publish')!.body).toEqual({ base: 'b2' });
    expect(screen.getByRole('button', { name: 'Publié' }).hasAttribute('disabled')).toBe(true);
  });

  it('never drops what is typed while a save is on its way', async () => {
    let answer: () => void = () => {};
    const wait = new Promise<void>((r) => (answer = r));
    const table = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'GET /api/admin/pages/home': () => page('Un'),
      'PUT /api/admin/pages/home': (b) => ({ ...page('', 'changed', 'b2'), ...b, base: 'b2' }),
    });
    const direct = table.fetch.getMockImplementation()!;
    table.fetch.mockImplementation(async (input, init) => {
      if (init?.method === 'PUT') await wait;
      return direct(input, init);
    });
    open();
    const title = (await screen.findByLabelText('Titre')) as HTMLInputElement;
    fireEvent.change(title, { target: { value: 'Deux' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    fireEvent.change(title, { target: { value: 'Deux et demi' } });
    answer();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Enregistrer' }).hasAttribute('disabled')).toBe(false),
    );
    expect(title.value).toBe('Deux et demi');
    expect(screen.getByText('Modifications non enregistrées')).toBeTruthy();
  });

  it('warns when someone else saved first, says what they changed, and lets the person choose', async () => {
    let tries = 0;
    const { calls } = mockApi({
      'GET /api/admin/schema': () => SCHEMA,
      'GET /api/admin/pages/home': () => page('Un'),
      'PUT /api/admin/pages/home': (b) =>
        tries++
          ? { ...page('', 'changed'), ...b, base: 'b9' }
          : [
              409,
              {
                error: 'x',
                code: 'edit_conflict',
                by: 'sara@atlas.ma',
                at: '2026-12-20T10:00:00Z',
                base: 'b8',
                changes: ['hero.title', '__seo.title'],
              },
            ],
    });
    open();
    fireEvent.change(await screen.findByLabelText('Titre'), { target: { value: 'Le mien' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Quelqu’un d’autre a modifié ce contenu' });
    expect(dialog.textContent).toContain('sara@atlas.ma');
    expect(dialog.textContent).toContain('En-tête › Titre, Référencement › Titre SEO');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Garder la mienne' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2));
    const second = calls.filter((c) => c.method === 'PUT')[1]!;
    expect(second.body).toMatchObject({ base: 'b8', data: { hero: { title: 'Le mien' } } });
  });

  it('says what is left to translate, and goes from one text to the next', async () => {
    const LIST = structuredClone(SCHEMA) as any;
    LIST.pages[0].sections.push({
      key: 'faq',
      label: 'Questions',
      fields: [f.list('items', 'Questions', [f.text('q', 'Question')])],
    });
    const doc = (title: string, text: string, q: string) => ({
      ...page(''),
      data: { hero: { title }, about: { text }, faq: { items: [{ q }] } },
    });
    const { calls } = mockApi({
      'GET /api/admin/schema': () => LIST,
      'GET /api/admin/pages/home': (_b, url) =>
        url.searchParams.get('locale') === 'ar' ? doc('', 'نص', '') : doc('Bienvenue', 'Texte', 'Pourquoi ?'),
      'GET /api/admin/translations': () => [
        {
          ref: 'home',
          title: 'Accueil',
          version: 12,
          languages: { ar: { missing: ['hero.title', 'faq.items.0.q'], outdated: ['about.text'] } },
        },
      ],
      'POST /api/admin/translations/checked': () => ({ ok: true }),
    });
    open('/pages/home?lang=ar');
    expect(await screen.findByText('2 textes à traduire')).toBeTruthy();
    expect(screen.getByText('1 texte à revoir : l’original (Français) a changé depuis')).toBeTruthy();
    const next = screen.getByRole('button', { name: 'Texte suivant' });
    fireEvent.click(next);
    expect(document.activeElement).toBe(screen.getByLabelText('Titre'));
    // the item of a list opens on the way
    expect(screen.queryByLabelText('Question')).toBeNull();
    fireEvent.click(next);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Question')));
    // counted as it is typed, before any save
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'لماذا؟' } });
    expect(await screen.findByText('1 texte à traduire')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'La traduction convient' }));
    await waitFor(() =>
      expect(sent(calls, 'POST', '/checked')!.body).toEqual({ kind: 'page', ref: 'home', locale: 'ar', version: 12 }),
    );
  });

  it('leads to the page’s added blocks in words', async () => {
    mockApi({ 'GET /api/admin/schema': () => SCHEMA, 'GET /api/admin/pages/home': () => page('Un') });
    open();
    const link = await screen.findByRole('link', { name: 'Gérer les blocs' });
    expect(link.getAttribute('href')).toBe('/pages/home/blocks');
    expect(screen.getByText(/2 blocs/)).toBeTruthy();
  });

  it('says plainly when the site does not show drafts, and sends each edit when it does', async () => {
    let seen = false;
    const { calls } = mockApi({
      'GET /api/admin/schema': () => ({ ...SCHEMA, siteUrl: 'https://site.test' }),
      'GET /api/admin/pages/home': () => page('Un'),
      'POST /api/admin/preview': () => ({ token: `t${calls.length}`, url: `about:blank?${calls.length}` }),
    });
    const direct = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (input: string, init: RequestInit) =>
      /\/preview\/t/.test(input) ? new Response(JSON.stringify({ seen })) : direct(input, init),
    );
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Aperçu' }));
    const frame = await waitFor(() => {
      const f = document.querySelector('iframe');
      expect(f).toBeTruthy();
      return f!;
    });
    expect(sent(calls, 'POST', '/preview')!.body).toMatchObject({
      kind: 'page',
      slug: 'home',
      locale: 'fr',
      data: { hero: { title: 'Un' } },
      seo: {},
    });
    fireEvent.load(frame);
    expect(await screen.findByText('Ce site n’affiche pas encore les brouillons', {}, { timeout: 9000 })).toBeTruthy();
    seen = true;
    fireEvent.click(screen.getByRole('button', { name: 'Fermer l’aperçu' }));
    await waitFor(() => expect(document.querySelector('iframe')).toBeNull());
  }, 15_000);
});

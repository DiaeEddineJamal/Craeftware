import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { f, type Field } from '@frescokit/schema';
import { newQueryClient, Providers } from '@/app/App';
import { EditProvider, type EditContext } from './context';
import { mockApi } from '@/test/render';
import { FieldsForm } from './FieldsForm';
import { toHref } from './LinkPicker';

const AR: EditContext = {
  locale: { code: 'ar', label: 'العربية', dir: 'rtl' },
  defaultLocale: 'fr',
  localizeByDefault: true,
};
const FR: EditContext = { ...AR, locale: { code: 'fr', label: 'Français', dir: 'ltr' } };

function Harness({
  fields,
  initial,
  hint,
  ctx,
  spy,
}: {
  fields: Field[];
  initial: any;
  hint?: any;
  ctx: EditContext;
  spy(v: any): void;
}) {
  const [v, setV] = useState(initial);
  return (
    <EditProvider value={ctx}>
      <FieldsForm
        fields={fields}
        value={v}
        hint={hint}
        onChange={(n) => {
          setV(n);
          spy(n);
        }}
      />
    </EditProvider>
  );
}

const mount = (fields: Field[], initial: any, ctx = FR, hint?: any) => {
  localStorage.setItem('fk-admin-locale', 'fr');
  const spy = vi.fn();
  render(
    <Providers client={newQueryClient()}>
      <Harness fields={fields} initial={initial} hint={hint} ctx={ctx} spy={spy} />
    </Providers>,
  );
  return spy;
};
const last = (spy: ReturnType<typeof vi.fn>) => spy.mock.calls.at(-1)?.[0];

afterEach(() => vi.unstubAllGlobals());

describe('field editors', () => {
  it('writes a translated field in the edited language, with the default language as a hint', () => {
    const spy = mount([f.text('title', 'Titre'), f.text('phone', 'Téléphone', { localized: false })], {}, AR, {
      title: 'Bonjour',
    });
    const title = screen.getByLabelText('Titre');
    expect(title.getAttribute('dir')).toBe('rtl');
    expect(title.getAttribute('lang')).toBe('ar');
    expect(title.getAttribute('placeholder')).toContain('Bonjour');
    expect(screen.getByLabelText('Téléphone').getAttribute('dir')).toBe('auto');
    expect(screen.getAllByLabelText(/Traduit/)).toHaveLength(1);
    fireEvent.change(title, { target: { value: 'مرحبا' } });
    expect(last(spy)).toEqual({ title: 'مرحبا' });
  });

  it('adds, moves and removes list items, keeping each item’s values', () => {
    const spy = mount([f.list('faq', 'Questions', [f.text('q', 'Question'), f.text('a', 'Réponse')])], {
      faq: [
        { q: 'Un', a: '1' },
        { q: 'Deux', a: '2' },
      ],
    });
    const list = screen.getByRole('group', { name: 'Questions' });
    expect(within(list).getByText('Un')).toBeTruthy();
    fireEvent.click(within(list).getAllByRole('button', { name: 'Descendre' })[0]!);
    expect(last(spy).faq.map((x: any) => x.q)).toEqual(['Deux', 'Un']);
    fireEvent.click(within(list).getByRole('button', { name: 'Ajouter' }));
    expect(last(spy).faq).toHaveLength(3);
    expect(last(spy).faq[2]).toEqual({ q: '', a: '' });
    // the new item opens for typing
    fireEvent.change(within(list).getByLabelText('Question'), { target: { value: 'Trois' } });
    expect(last(spy).faq[2].q).toBe('Trois');
    fireEvent.click(within(list).getAllByRole('button', { name: 'Retirer' })[0]!);
    expect(last(spy).faq.map((x: any) => x.q)).toEqual(['Un', 'Trois']);
  });

  it('edits groups, switches, numbers and links', () => {
    const spy = mount(
      [
        f.group('hero', 'En-tête', [f.text('title', 'Titre'), f.bool('dark', 'Fond sombre')]),
        f.number('max', 'Maximum'),
        f.link('cta', 'Bouton'),
      ],
      { hero: { title: 'A', dark: false } },
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Fond sombre' }));
    expect(last(spy).hero).toEqual({ title: 'A', dark: true });
    fireEvent.change(screen.getByLabelText('Maximum'), { target: { value: '12' } });
    expect(last(spy).max).toBe(12);
    fireEvent.change(screen.getByLabelText('Adresse'), { target: { value: '/contact' } });
    expect(last(spy).cta).toEqual({ label: '', href: '/contact' });
  });

  it('chooses where a link goes from the site, for a link field and for a menu’s text `href` alike', async () => {
    mockApi({
      'GET /api/admin/schema': () => ({ pages: [], collections: [] }),
      'GET /api/admin/links': () => [
        { kind: 'page', href: '/contact', label: 'Nous écrire', online: true },
        { kind: 'built', href: '/equipe', label: 'Équipe', online: false },
        { kind: 'entry', href: '/news/salon', label: 'Salon', group: 'Actualités', online: true },
      ],
    });
    const spy = mount(
      [
        f.link('cta', 'Bouton'),
        f.list('nav', 'Menu', [f.text('label', 'Libellé'), f.text('href', 'Lien', { localized: false })]),
      ],
      { nav: [{ label: 'Un', href: '' }] },
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Choisir…' })[0]!);
    let dialog = await screen.findByRole('dialog', { name: 'Choisir un lien' });
    // a built page that isn't online says so
    expect((await within(dialog).findByRole('button', { name: /Équipe/ })).textContent).toContain('pas en ligne');
    fireEvent.click(within(dialog).getByRole('button', { name: /Nous écrire/ }));
    // an empty link takes the name of the page it leads to
    expect(last(spy).cta).toEqual({ label: 'Nous écrire', href: '/contact' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Un' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Choisir…' })[1]!);
    dialog = await screen.findByRole('dialog', { name: 'Choisir un lien' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Actualités' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: /Salon/ }));
    expect(last(spy).nav).toEqual([{ label: 'Un', href: '/news/salon' }]);
  });

  it('reads an address as people type it', () => {
    expect(toHref('exemple.ma/offres')).toBe('https://exemple.ma/offres');
    expect(toHref(' contact@exemple.ma ')).toBe('mailto:contact@exemple.ma');
    expect(toHref('+212 5 22 00 00 00')).toBe('tel:+212522000000');
    expect(toHref('الموقع.المغرب')).toBe('https://الموقع.المغرب');
    for (const v of ['/contact', '#equipe', 'https://a.ma', 'mailto:a@b.ma', 'contact']) expect(toHref(v)).toBe(v);
  });

  it('keeps a date that is not ISO editable as text instead of wiping it', () => {
    mount([f.date('when', 'Quand'), f.date('day', 'Jour')], { when: 'Printemps 2026', day: '2026-05-11' });
    expect(screen.getByLabelText('Quand').getAttribute('type')).toBe('text');
    expect((screen.getByLabelText('Quand') as HTMLInputElement).value).toBe('Printemps 2026');
    // an ISO date opens the date picker, written in the interface's language (D102)
    expect(screen.getByLabelText('Jour').tagName).toBe('BUTTON');
    expect(screen.getByLabelText('Jour').textContent).toContain('2026');
  });
});

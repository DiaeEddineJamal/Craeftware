import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { f, type Field } from '@frescokit/schema';
import { newQueryClient, Providers } from '@/app/App';
import { EditProvider, type EditContext } from './context';
import { FieldsForm } from './FieldsForm';

const AR: EditContext = {
  locale: { code: 'ar', label: 'العربية', dir: 'rtl' },
  defaultLocale: 'fr',
  localizeByDefault: true,
  routes: [{ href: '/contact', label: 'Contact' }],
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

  it('keeps a date that is not ISO editable as text instead of wiping it', () => {
    mount([f.date('when', 'Quand'), f.date('day', 'Jour')], { when: 'Printemps 2026', day: '2026-05-11' });
    expect(screen.getByLabelText('Quand').getAttribute('type')).toBe('text');
    expect((screen.getByLabelText('Quand') as HTMLInputElement).value).toBe('Printemps 2026');
    // an ISO date opens the date picker, written in the interface's language (D102)
    expect(screen.getByLabelText('Jour').tagName).toBe('BUTTON');
    expect(screen.getByLabelText('Jour').textContent).toContain('2026');
  });
});

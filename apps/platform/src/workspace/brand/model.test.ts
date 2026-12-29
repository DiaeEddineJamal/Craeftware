import { describe, expect, it } from 'vitest';
import { backOfficeMenu, brandProblem, type Brand, type BrandFile } from '@craeftware/schema';
import {
  changedFields,
  effective,
  menuEntries,
  menuRows,
  moveRow,
  opened,
  previewLook,
  rebase,
  setField,
  setText,
  type Identity,
} from './model';

const base: Brand = {
  name: 'Acmé',
  logo: '/assets/logo.svg',
  colors: { primary: '#0f766e', ink: '#111111' },
  signIn: { title: { fr: 'Bonjour', ar: 'مرحبا' } },
};
const o = { base, saved: {} as BrandFile };
const usual = backOfficeMenu({
  collections: [
    { name: 'news', label: 'News' },
    { name: 'jobs', label: 'Jobs' },
  ],
  settings: [{ key: 'site', label: 'Site' }],
});

describe('one field changed', () => {
  it('writes a value, "none" over the project’s, or nothing where the project has nothing', () => {
    expect(setField({}, 'radius', 4, o)).toEqual({ radius: 4 });
    expect(setField({}, 'logo', '', o)).toEqual({ logo: null });
    expect(setField({ favicon: '/assets/f.png' }, 'favicon', null, o)).toEqual({});
    expect(setField({}, 'colors.primary', '#ff0000', o)).toEqual({ colors: { primary: '#ff0000' } });
    expect(effective({ logo: null }, base, 'logo')).toBeUndefined();
  });

  it('takes the project’s value typed again as no change, unless the file already said it', () => {
    const typed = setField({}, 'colors.primary', '#ff0000', o);
    expect(setField(typed, 'colors.primary', '#0f766e', o)).toEqual({});
    const saved = { colors: { primary: '#0f766e' } };
    expect(setField(typed, 'colors.primary', '#0f766e', { base, saved })).toEqual(saved);
  });

  it('writes a removed value as none while the project’s own is not known, so that it lasts', () => {
    const saved = { logo: '/assets/logo.png' };
    expect(setField(saved, 'logo', null, { base: {} as never, saved, known: false })).toEqual({ logo: null });
    expect(setField(saved, 'logo', null, { base: {} as never, saved, known: true })).toEqual({});
    expect(setField({}, 'logo', null, { base: {} as never, saved: {}, known: false })).toEqual({});
  });

  it('keeps an empty name, for the check to refuse', () => {
    expect(setField({ name: 'A' }, 'name', '', o)).toEqual({ name: '' });
  });

  it('changes one language and keeps the project’s others', () => {
    const one = setText({}, 'signIn.title', 'fr', 'Salut', o);
    expect(one).toEqual({ signIn: { title: { fr: 'Salut', ar: 'مرحبا' } } });
    expect(setText(one, 'signIn.title', 'fr', '', o)).toEqual({ signIn: { title: { ar: 'مرحبا' } } });
    expect(setText({ signIn: { title: { fr: 'x' } } }, 'signIn.title', 'fr', '', o)).toEqual({
      signIn: { title: null },
    });
  });

  it('spells out a group set to none, so that one field doesn’t bring the others back', () => {
    const file = opened({ signIn: null }, base);
    expect(setField(file, 'signIn.image', '/assets/p.jpg', o)).toEqual({
      signIn: { title: null, text: null, image: '/assets/p.jpg' },
    });
  });
});

it('puts my changes over a colleague’s file, whose other fields stay', () => {
  const saved: BrandFile = { name: 'Acmé', radius: 4, theme: 'dark' };
  const mine: BrandFile = { name: 'Acmé', radius: 8 };
  const theirs: BrandFile = { name: 'Acme SA', radius: 2, theme: 'dark', email: { senderName: 'Acme' } };
  expect(changedFields(mine, saved)).toEqual(['radius', 'theme']);
  expect(rebase(mine, saved, theirs)).toEqual({ name: 'Acme SA', radius: 8, email: { senderName: 'Acme' } });
});

describe('the menu', () => {
  const keys = (rows: { key: string }[]) => rows.map((r) => r.key);

  it('is nothing to write while it is the usual one, and the whole list as soon as one entry changes', () => {
    const rows = menuRows(usual);
    expect(menuEntries(rows, usual)).toEqual([]);
    // renaming the last entry of a group must not bring it to the top
    const renamed = rows.map((r) => (r.key === 'bin' ? { ...r, names: { fr: 'Poubelle' } } : r));
    const entries = menuEntries(renamed, usual);
    expect(keys(entries)).toEqual(keys(rows));
    expect(keys(menuRows(usual, entries))).toEqual(keys(rows));
  });

  it('moves an entry inside its group only', () => {
    const rows = menuRows(usual);
    const moved = moveRow(rows, 'collection:jobs', -1);
    expect(keys(moved).slice(0, 4)).toEqual(['dashboard', 'pages', 'collection:jobs', 'collection:news']);
    expect(keys(moveRow(rows, 'collection:jobs', 'pages')).slice(1, 4)).toEqual([
      'collection:jobs',
      'pages',
      'collection:news',
    ]);
    expect(moveRow(rows, 'collection:jobs', 1)).toEqual(rows);
    expect(moveRow(rows, 'pages', -1)).toEqual(rows);
    expect(moveRow(rows, 'pages', 'media')).toEqual(rows);
  });
});

describe('the look for the preview', () => {
  const identity: Identity = {
    version: 'x',
    file: { favicon: '/assets/gone.png' },
    problems: [brandProblem('favicon', 'file_missing')],
    base,
    baseProblems: [],
    menu: usual,
    known: true,
    reading: 'ok',
    applies: true,
    changedAt: null,
    site: null,
  };
  const look = (file: BrandFile, over: Partial<Identity> = {}) =>
    previewLook({ file, identity: { ...identity, ...over }, url: (a) => `/x${a}`, variable: true });

  it('is the engine’s: files at the addresses given, those it would refuse left out', () => {
    const l = look({ favicon: '/assets/gone.png', radius: 99, theme: 'dark' });
    expect(l.look.logo).toBe('/x/assets/logo.svg');
    expect(l.look.favicon).toBeUndefined();
    expect(l.look).toMatchObject({ radius: 10, theme: 'dark', primary: '#0f766e' });
    expect(look({}, { baseProblems: [brandProblem('logo', 'file_missing')] }).look.logo).toBeUndefined();
    // another file in its place is shown
    expect(look({ favicon: '/assets/new.png' }).look.favicon).toBe('/x/assets/new.png');
  });

  it('writes the client’s font, and gives e-mails a logo they can show', () => {
    const l = look({ font: '/assets/f.woff2', logo: '/assets/l.png' });
    expect(l.fontFace).toContain('url("/x/assets/f.woff2")');
    expect(l.look.font.family).toMatch(/^'Client Font'/);
    expect(l.mail.logo).toBe('/x/assets/l.png');
    expect(look({}).mail.logo).toBeNull();
    expect(look({ font: 'cairo' }).look.font.family).toBe("'Cairo Variable'");
  });
});

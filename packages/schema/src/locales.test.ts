import { describe, expect, it } from 'vitest';
import { f } from './fields.js';
import {
  fieldsForLocale,
  isLocalizedField,
  mergeLocale,
  negotiateLocale,
  normalizeFields,
  pickLocale,
  resolveFields,
  type LocaleContext,
} from './locales.js';
import { createTranslate } from './messages.js';

const ctx: LocaleContext = { locales: ['fr', 'en', 'ar'], defaultLocale: 'fr', localizeByDefault: true };

const fields = [
  f.text('title', 'Title'),
  f.image('image', 'Image'),
  f.image('banner', 'Banner', { localized: true }),
  f.text('code', 'Code', { localized: false }),
  f.group('hero', 'Hero', [f.textarea('lead', 'Lead'), f.link('cta', 'CTA')]),
  f.list('items', 'Items', [f.text('label', 'Label'), f.number('n', 'N')]),
];

describe('isLocalizedField', () => {
  it('follows the site default for text fields and the field option otherwise', () => {
    expect(isLocalizedField(f.text('a', 'A'), ctx)).toBe(true);
    expect(isLocalizedField(f.rich('a', 'A'), ctx)).toBe(true);
    expect(isLocalizedField(f.image('a', 'A'), ctx)).toBe(false);
    expect(isLocalizedField(f.image('a', 'A', { localized: true }), ctx)).toBe(true);
    expect(isLocalizedField(f.text('a', 'A', { localized: false }), ctx)).toBe(false);
    expect(isLocalizedField(f.text('a', 'A'), { localizeByDefault: false })).toBe(false);
  });
});

describe('pickLocale', () => {
  it('returns the requested language', () => {
    expect(pickLocale({ fr: 'Bonjour', ar: 'مرحبا' }, 'ar', ctx)).toBe('مرحبا');
  });
  it('falls back to the default language when the translation is missing or blank', () => {
    expect(pickLocale({ fr: 'Bonjour', ar: '' }, 'ar', ctx)).toBe('Bonjour');
    expect(pickLocale({ fr: '<p>Bonjour</p>', ar: '<p></p>' }, 'ar', ctx)).toBe('<p>Bonjour</p>');
  });
  it('falls back to any language when the default is missing too', () => {
    expect(pickLocale({ en: 'Hello' }, 'ar', ctx)).toBe('Hello');
  });
  it('reads a plain value as the default language', () => {
    expect(pickLocale('Bonjour', 'en', ctx)).toBe('Bonjour');
  });
});

describe('resolveFields', () => {
  const stored = {
    title: { fr: 'Titre', en: 'Title', ar: 'عنوان' },
    image: { src: '/a.jpg', alt: '' },
    banner: { fr: { src: '/fr.jpg' }, ar: { src: '' } },
    code: 'X1',
    hero: { lead: { fr: 'Intro', ar: 'مقدمة' }, cta: { label: 'Go', href: '/go' } },
    items: [{ label: { fr: 'Un', en: 'One' }, n: 1 }, { label: 'Deux' }],
    extra: 'kept',
  };

  it('resolves every localized field, recursively', () => {
    expect(resolveFields(fields, stored, 'ar', ctx)).toEqual({
      title: 'عنوان',
      image: { src: '/a.jpg', alt: '' },
      banner: { src: '/fr.jpg' },
      code: 'X1',
      hero: { lead: 'مقدمة', cta: { label: 'Go', href: '/go' } },
      items: [{ label: 'Un', n: 1 }, { label: 'Deux' }],
      extra: 'kept',
    });
    expect(resolveFields(fields, stored, 'en', ctx).items).toEqual([{ label: 'One', n: 1 }, { label: 'Deux' }]);
  });

  it('does not change the stored object', () => {
    const copy = structuredClone(stored);
    resolveFields(fields, stored, 'ar', ctx);
    expect(stored).toEqual(copy);
  });
});

describe('normalizeFields', () => {
  it('turns localized values into maps limited to the site languages', () => {
    const out = normalizeFields(
      fields,
      { title: 'Titre', banner: { src: '/x.jpg' }, items: [{ label: { en: 'One', de: 'Eins' } }] },
      ctx,
    );
    expect(out).toEqual({
      title: { fr: 'Titre' },
      banner: { fr: { src: '/x.jpg' } },
      items: [{ label: { en: 'One' } }],
    });
  });
  it('does not mistake a plain object for a language map', () => {
    expect(normalizeFields([f.image('i', 'I', { localized: true })], { i: { src: '/a', alt: '' } }, ctx)).toEqual({
      i: { fr: { src: '/a', alt: '' } },
    });
  });
});

describe('editing one language', () => {
  const stored = {
    title: { fr: 'Bonjour', en: 'Hello' },
    code: 'X1',
    hero: { lead: { fr: 'Intro', ar: 'مقدمة' }, cta: { label: { fr: 'Voir', en: 'See' }, href: '/a' } },
    items: [
      { label: { fr: 'Un', en: 'One' }, n: 1 },
      { label: { fr: 'Deux', en: 'Two' }, n: 2 },
      { label: { fr: 'Trois', en: 'Three' }, n: 3 },
    ],
  };

  it('shows one language with no fallback', () => {
    const ar = fieldsForLocale(fields, stored, 'ar', ctx);
    expect(ar.title).toBe('');
    expect(ar.code).toBe('X1');
    expect(ar.hero).toEqual({ lead: 'مقدمة', cta: { label: '', href: '/a' } });
    expect(ar.items.map((i: any) => i.label)).toEqual(['', '', '']);
  });

  it('merges an edit into its language and keeps the others', () => {
    const fr = fieldsForLocale(fields, stored, 'fr', ctx);
    const edited = { ...fr, title: 'Salut', hero: { ...fr.hero, cta: { label: 'Voir tout', href: '/b' } } };
    const out = mergeLocale(fields, edited, stored, 'fr', ctx);
    expect(out.title).toEqual({ fr: 'Salut', en: 'Hello' });
    expect(out.hero.lead).toEqual({ fr: 'Intro', ar: 'مقدمة' });
    expect(out.hero.cta).toEqual({ label: { fr: 'Voir tout', en: 'See' }, href: '/b' });
    expect(out.code).toBe('X1');
  });

  it('keeps the translations of list items that were moved, and of items next to a removed one', () => {
    const fr = fieldsForLocale(fields, stored, 'fr', ctx);
    const moved = mergeLocale(fields, { ...fr, items: [fr.items[2], fr.items[0]] }, stored, 'fr', ctx);
    expect(moved.items.map((i: any) => i.label)).toEqual([
      { fr: 'Trois', en: 'Three' },
      { fr: 'Un', en: 'One' },
    ]);
    const edited = mergeLocale(
      fields,
      { ...fr, items: [fr.items[0], { label: 'Deux !', n: 2 }, fr.items[2]] },
      stored,
      'fr',
      ctx,
    );
    expect(edited.items[1].label).toEqual({ fr: 'Deux !', en: 'Two' });
    const added = mergeLocale(fields, { ...fr, items: [...fr.items, { label: 'Quatre', n: 4 }] }, stored, 'fr', ctx);
    expect(added.items[3].label).toEqual({ fr: 'Quatre' });
  });

  it('takes a full language map as it is', () => {
    const out = mergeLocale(fields, { title: { fr: 'A', ar: 'ب' } }, stored, 'fr', ctx);
    expect(out.title).toEqual({ fr: 'A', ar: 'ب' });
  });
});

describe('negotiateLocale', () => {
  it('prefers ?locale=, then Accept-Language by quality, then the default', () => {
    expect(negotiateLocale('ar', 'en', ctx)).toBe('ar');
    expect(negotiateLocale(undefined, 'de;q=0.9, en-GB;q=0.8, ar;q=0.5', ctx)).toBe('en');
    expect(negotiateLocale('xx', 'fr-MA,fr;q=0.9', ctx)).toBe('fr');
    expect(negotiateLocale(undefined, 'de', ctx)).toBe('fr');
    expect(negotiateLocale(undefined, 'ar;q=0, en;q=0.1', ctx)).toBe('en');
  });
});

describe('createTranslate', () => {
  const t = createTranslate({
    hello: { fr: 'Bonjour {name}', en: 'Hello {name}', ar: 'مرحبا {name}' },
    only: { fr: 'Seul' },
  });
  it('translates with fallback to English, then any language-less key', () => {
    expect(t('hello', 'ar', { name: 'Luzi' })).toBe('مرحبا Luzi');
    expect(t('hello', 'fr-MA', { name: 'Luzi' })).toBe('Bonjour Luzi');
    expect(t('hello', 'es', { name: 'Luzi' })).toBe('Hello Luzi');
    expect(t('only', 'en')).toBe('only');
  });
});

describe('link fields', () => {
  const link = [f.link('cta', 'CTA'), f.link('fixed', 'Fixed', { localized: false })];

  it('store and resolve the label per language, the address once', () => {
    const stored = normalizeFields(
      link,
      { cta: { label: { fr: 'Écrire', ar: 'راسلونا', de: 'x' }, href: '/contact' }, fixed: { label: 'Go', href: '/' } },
      ctx,
    );
    expect(stored).toEqual({
      cta: { label: { fr: 'Écrire', ar: 'راسلونا' }, href: '/contact' },
      fixed: { label: 'Go', href: '/' },
    });
    expect(resolveFields(link, stored, 'ar', ctx).cta).toEqual({ label: 'راسلونا', href: '/contact' });
    expect(resolveFields(link, stored, 'en', ctx).cta).toEqual({ label: 'Écrire', href: '/contact' });
    expect(normalizeFields(link, { cta: { label: 'Plain', href: '/' } }, ctx).cta).toEqual({
      label: { fr: 'Plain' },
      href: '/',
    });
    expect(isLocalizedField(link[0]!, ctx)).toBe(true);
    expect(isLocalizedField(link[1]!, ctx)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { asciiKey, slugify, withDefaults } from './util.js';
import { f, labelText } from './fields.js';

describe('slugify', () => {
  it('strips accents and punctuation from Latin text', () => {
    expect(slugify('Événement & Expo 2027 !')).toBe('evenement-expo-2027');
    expect(slugify("L'Agence  d’été")).toBe('l-agence-d-ete');
  });

  it('keeps Arabic letters and digits (D6)', () => {
    expect(slugify('مهرجان موازين ٢٠٢٧')).toBe('مهرجان-موازين-٢٠٢٧');
  });

  it('removes Arabic diacritics and the tatweel', () => {
    expect(slugify('مَرْحَبًا')).toBe('مرحبا');
    expect(slugify('مـــرحبا')).toBe('مرحبا');
  });

  it('returns an empty string when nothing is left', () => {
    expect(slugify('—!?')).toBe('');
    expect(slugify(undefined as unknown as string)).toBe('');
  });

  it('cuts at the maximum length without a trailing dash', () => {
    expect(slugify('abc def ghi', 4)).toBe('abc');
    expect(slugify('مرحبا بكم', { max: 6 })).toBe('مرحبا');
  });
});

describe('asciiKey', () => {
  it('makes code-safe keys', () => {
    expect(asciiKey('Prénom')).toBe('prenom');
    expect(asciiKey('Date de naissance')).toBe('date_de_naissance');
  });
  it('is empty for text without Latin letters', () => {
    expect(asciiKey('الاسم')).toBe('');
  });
});

describe('withDefaults', () => {
  it('fills in new fields and keeps saved values', () => {
    const defaults = { title: 'Hello', hero: { image: { src: '', alt: '' }, lead: 'x' }, items: [1] };
    const saved = { title: 'Saved', hero: { lead: 'kept' }, items: [] };
    expect(withDefaults(defaults, saved)).toEqual({
      title: 'Saved',
      hero: { image: { src: '', alt: '' }, lead: 'kept' },
      items: [],
    });
  });
  it('ignores saved values of the wrong shape', () => {
    expect(withDefaults({ a: { b: 1 } }, { a: 'oops' })).toEqual({ a: { b: 1 } });
    expect(withDefaults([1, 2], 'oops')).toEqual([1, 2]);
  });
});

describe('field helpers', () => {
  it('build typed fields', () => {
    expect(f.select('size', 'Size', ['s', { value: 'm', label: 'Medium' }])).toEqual({
      type: 'select',
      name: 'size',
      label: 'Size',
      options: [
        { value: 's', label: 's' },
        { value: 'm', label: 'Medium' },
      ],
    });
    expect(f.text('title', 'Title', { localized: false })).toEqual({
      type: 'text',
      name: 'title',
      label: 'Title',
      localized: false,
    });
  });

  it('read translated labels with fallback', () => {
    expect(labelText({ fr: 'Titre', en: 'Title' }, 'fr')).toBe('Titre');
    expect(labelText({ fr: 'Titre', en: 'Title' }, 'ar')).toBe('Title');
    expect(labelText({ fr: 'Titre' }, 'ar')).toBe('Titre');
    expect(labelText('Plain', 'ar')).toBe('Plain');
  });
});

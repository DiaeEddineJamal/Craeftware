import { describe, expect, it } from 'vitest';
import { f } from './fields.js';
import { fieldsForLocale } from './locales.js';
import { translatedTexts, untranslated } from './translations.js';

const ctx = { locales: ['fr', 'en', 'ar'], defaultLocale: 'fr', localizeByDefault: true };
const fields = [
  f.group('hero', 'Hero', [f.text('title', 'Title'), f.rich('lead', 'Lead'), f.image('photo', 'Photo')]),
  f.group('about', 'About', [f.text('title', 'Title')]),
  f.list('slides', 'Slides', [f.text('text', 'Text'), f.link('cta', 'Button')]),
  f.text('phone', 'Phone', { localized: false }),
];
const data = {
  hero: { title: { fr: 'Bonjour', en: 'Hello' }, lead: { fr: '<p>Oui</p>', en: '<p></p>' }, photo: { src: '/a.png' } },
  about: { _hidden: true, title: { fr: 'Caché' } },
  slides: [
    { text: { fr: 'Un', en: 'One' }, cta: { label: { fr: 'Voir' }, href: '/a' } },
    { text: { fr: '', en: 'Two' }, cta: { label: '', href: '' } },
  ],
  phone: '+212',
};
const inLocale = (l: string) => fieldsForLocale(fields, data, l, ctx);

describe('what is left to translate', () => {
  it('names the texts the default language has and another lacks, down to the items of a list', () => {
    expect(untranslated(fields, inLocale('fr'), inLocale('en'), ctx)).toEqual(['hero.lead', 'slides.0.cta']);
    expect(untranslated(fields, inLocale('fr'), inLocale('ar'), ctx)).toEqual([
      'hero.title',
      'hero.lead',
      'slides.0.text',
      'slides.0.cta',
    ]);
  });
  it('leaves out hidden sections, shared values and what the default language leaves empty', () => {
    expect([...translatedTexts(fields, inLocale('fr'), ctx).keys()]).toEqual([
      'hero.title',
      'hero.lead',
      'slides.0.text',
      'slides.0.cta',
    ]);
    expect(untranslated(fields, inLocale('fr'), inLocale('fr'), ctx)).toEqual([]);
  });
  it('reads a document that is not there yet', () => {
    expect(untranslated(fields, undefined, undefined, ctx)).toEqual([]);
    expect(untranslated(fields, inLocale('fr'), undefined, ctx)).toHaveLength(4);
  });
});

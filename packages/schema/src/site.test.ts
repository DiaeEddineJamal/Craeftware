import { describe, expect, it } from 'vitest';
import { f } from './fields.js';
import { looksSensitive } from './privacy.js';
import { defineSite, SiteDefinitionError, type SiteInput } from './site.js';

const base: SiteInput = {
  name: 'Demo',
  locales: [
    { code: 'fr', label: 'Français', dir: 'ltr' },
    { code: 'en', label: 'English', dir: 'ltr' },
    { code: 'ar', label: 'العربية', dir: 'rtl' },
  ],
  pages: [
    {
      slug: 'home',
      label: 'Home',
      route: '/',
      sections: [
        { key: 'hero', label: 'Hero', fields: [f.text('title', 'Title'), f.ref('featured', 'Featured', 'news')] },
      ],
      defaults: {},
    },
    { slug: 'about', label: 'About', route: '/about-us', sections: [], defaults: {} },
  ],
  collections: [
    {
      name: 'news',
      label: 'News',
      singular: 'Article',
      titleField: 'title',
      route: '/news/:slug',
      fields: [f.text('title', 'Title')],
      defaults: [],
    },
  ],
  settings: [{ key: 'site', label: 'Site', fields: [f.text('name', 'Name')], defaults: {}, public: true }],
  privacy: {
    controller: { name: 'Demo', email: 'privacy@example.test' },
    rightsContact: 'privacy@example.test',
    builderForms: {
      purpose: 'Answer requests',
      legalBasis: 'consent',
      retention: { days: 365 },
      consentText: 'I agree.',
    },
  },
  forms: [
    {
      type: 'contact',
      label: 'Contact',
      fields: [{ name: 'email', label: 'E-mail', required: true }],
      emailFields: ['email'],
      purpose: 'Answer messages',
      legalBasis: 'consent',
      retention: { days: 365 },
      consentText: 'I agree to be contacted.',
    },
  ],
};

describe('defineSite', () => {
  it('returns a site with lookups and the first locale as default', () => {
    const site = defineSite(base);
    expect(site.defaultLocale).toBe('fr');
    expect(site.localizeByDefault).toBe(true);
    expect(site.page('home')?.route).toBe('/');
    expect(site.collection('news')?.singular).toBe('Article');
    expect(site.form('contact')).toBeTruthy();
    expect(site.locale('ar')?.dir).toBe('rtl');
    expect(site.pageFields('home')).toEqual([
      { type: 'group', name: 'hero', label: 'Hero', fields: site.page('home')!.sections[0]!.fields },
    ]);
    expect(site.isLocalized(f.text('x', 'X'))).toBe(true);
    expect(site.localeContext).toEqual({ locales: ['fr', 'en', 'ar'], defaultLocale: 'fr', localizeByDefault: true });
  });

  it('reserves the routes of the site pages and collections for custom pages', () => {
    const site = defineSite(base);
    expect(site.builder.routeProblem('/about-us/team')).toMatch(/already used/);
    expect(site.builder.routeProblem('/news')).toMatch(/already used/);
    expect(site.builder.routeProblem('/careers')).toBeNull();
  });

  it('reserves the path of a page route that carries a query or an anchor', () => {
    const site = defineSite({
      ...base,
      pages: [
        ...base.pages!,
        { slug: 'search', label: 'Search', route: '/search?q=demo', sections: [], defaults: {} },
        { slug: 'faq', label: 'FAQ', route: '/faq#top', sections: [], defaults: {} },
      ],
    });
    expect(site.builder.routeProblem('/search')).toMatch(/already used/);
    expect(site.builder.routeProblem('/faq/more')).toMatch(/already used/);
  });

  it('requires privacy settings on every form (law 09-08)', () => {
    const problems = (input: SiteInput) => {
      try {
        defineSite(input);
        return [];
      } catch (e) {
        return (e as SiteDefinitionError).problems;
      }
    };
    expect(problems({ ...base, privacy: undefined })).toContain(
      'privacy is required when the site has forms (controller, rightsContact)',
    );
    const form = base.forms![0]!;
    const out = problems({
      ...base,
      forms: [
        { ...form, consentText: undefined, retention: { days: null } },
        {
          ...form,
          type: 'join',
          fields: [{ name: 'consent', label: 'C' }],
          legalBasis: 'contract',
          uniqueBy: 'phone',
          retention: { days: 30, from: 'status', heldFields: ['x'] },
        },
      ],
    });
    expect(out).toEqual(
      expect.arrayContaining([
        'form "contact": consentText is required when the legal basis is consent',
        'form "contact": retention.days can only be null ("until unsubscribe") with unsubscribe: true',
        'form "join": "consent" is reserved by the engine',
        'form "join": "phone" is not one of its fields',
        'form "join": retention.status is required with from: \'status\'',
        'form "join": retention.heldFields needs legalHoldDays',
        'form "join": held field "x" is not one of its fields',
      ]),
    );
    expect(problems({ ...base, forms: [{ ...form, type: 'form' }] })).toContain(
      'form "form": "form" is the type of page builder forms',
    );
    expect(problems({ ...base, privacy: { ...base.privacy!, builderForms: undefined } })).toContain(
      'privacy.builderForms: privacy settings are required (purpose, legalBasis, retention)',
    );
  });

  it('refuses a form field that looks like sensitive data without a CNDP authorisation', () => {
    const form = base.forms![0]!;
    const withField = (extra: object) => ({
      ...base,
      forms: [
        {
          ...form,
          fields: [...form.fields, { name: 'numeroCin', label: { fr: 'N° de CIN', ar: 'رقم البطاقة الوطنية' } }],
          ...extra,
        },
      ],
    });
    expect(() => defineSite(withField({}))).toThrow(/"numeroCin" looks like sensitive data/);
    expect(() => defineSite(withField({ sensitive: { authorisation: 'A-123/2026' } }))).not.toThrow();
    expect(looksSensitive('État de santé')).toBe(true);
    expect(looksSensitive('Religion')).toBe(true);
    expect(looksSensitive('Cinéma préféré')).toBe(false);
    expect(looksSensitive('Société')).toBe(false);
  });

  it('lists every problem of a broken definition', () => {
    let err: SiteDefinitionError | undefined;
    try {
      defineSite({
        ...base,
        defaultLocale: 'de',
        locales: [...base.locales, { code: 'fr', label: 'Again', dir: 'ltr' }],
        pages: [
          ...base.pages!,
          {
            slug: 'bad',
            label: 'Bad',
            route: 'no-slash',
            sections: [
              { key: 's', label: 'S', fields: [f.ref('r', 'R', 'missing'), f.text('1x', 'X'), f.select('s', 'S', [])] },
            ],
            defaults: {},
          },
        ],
        collections: [{ ...base.collections![0]!, titleField: 'name', route: '/news' }],
      });
    } catch (e) {
      err = e as SiteDefinitionError;
    }
    expect(err).toBeInstanceOf(SiteDefinitionError);
    expect(err!.problems).toEqual([
      'locale "fr" is defined twice',
      'defaultLocale "de" is not one of the locales',
      'page "bad": route must start with "/"',
      'page "bad" section "s" field "r": unknown collection "missing"',
      'page "bad" section "s" field "1x": invalid name',
      'page "bad" section "s" field "s": a select needs options',
      'collection "news": titleField "name" is not one of its fields',
      'collection "news": route must contain ":slug"',
    ]);
  });
});

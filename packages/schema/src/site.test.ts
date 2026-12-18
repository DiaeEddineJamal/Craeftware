import { describe, expect, it } from 'vitest';
import { f } from './fields.js';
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
  forms: [{ type: 'contact', label: 'Contact', emailFields: ['email'] }],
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

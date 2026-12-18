/** A small neutral site in French, English and Arabic, for the API tests. */
import { defineSite, f, type SiteInput } from '@frescokit/schema';

export const siteInput: SiteInput = {
  name: 'Demo',
  locales: [
    { code: 'fr', label: 'Français', dir: 'ltr' },
    { code: 'en', label: 'English', dir: 'ltr' },
    { code: 'ar', label: 'العربية', dir: 'rtl' },
  ],
  brand: { name: 'Demo', colors: { primary: '#0f766e' } },
  pages: [
    {
      slug: 'home',
      label: { fr: 'Accueil', en: 'Home', ar: 'الرئيسية' },
      route: '/',
      sections: [{ key: 'hero', label: 'Hero', fields: [f.text('title', 'Title'), f.rich('lead', 'Lead')] }],
      defaults: { hero: { title: { fr: 'Bonjour', en: 'Hello' }, lead: '' } },
    },
    { slug: 'about', label: { fr: 'À propos', en: 'About' }, route: '/about', sections: [], defaults: {} },
    { slug: 'search', label: 'Search', route: '/search', sections: [], defaults: {}, blocks: false },
  ],
  collections: [
    {
      name: 'news',
      label: { fr: 'Actualités', en: 'News', ar: 'الأخبار' },
      singular: { fr: 'Actualité', en: 'News item', ar: 'خبر' },
      titleField: 'title',
      route: '/news/:slug',
      excerptFields: ['summary'],
      fields: [
        f.text('title', 'Title'),
        f.text('slug', 'Slug', { localized: false }),
        f.textarea('summary', 'Summary'),
        f.rich('body', 'Body'),
      ],
      defaults: [{ title: { fr: 'Bienvenue', en: 'Welcome', ar: 'مرحبا' }, summary: { fr: 'Premier article' } }],
    },
  ],
  settings: [
    { key: 'site', label: 'Site', fields: [f.text('name', 'Name')], defaults: { name: 'Demo' }, public: true },
    {
      key: 'header',
      label: { fr: 'En-tête & menu', en: 'Header & menu' },
      fields: [f.list('nav', 'Menu', [f.text('label', 'Label'), f.url('href', 'Link')])],
      defaults: { nav: [{ label: { fr: 'Actualités', en: 'News' }, href: '/news' }] },
      public: true,
    },
    {
      key: 'footer',
      label: 'Footer',
      fields: [
        f.list('columns', 'Columns', [
          f.text('title', 'Title'),
          f.list('links', 'Links', [f.text('label', 'Label'), f.url('href', 'Link')]),
        ]),
      ],
      defaults: { columns: [{ title: 'Infos', links: [] }] },
      public: true,
    },
    {
      key: 'private',
      label: 'Private',
      fields: [f.text('token', 'Token', { localized: false })],
      defaults: { token: 'hidden' },
    },
  ],
  forms: [
    { type: 'contact', label: 'Contact', emailFields: ['email'] },
    { type: 'newsletter', label: 'Newsletter', uniqueBy: 'email', emailFields: ['email'] },
  ],
};

export const site = defineSite(siteInput);

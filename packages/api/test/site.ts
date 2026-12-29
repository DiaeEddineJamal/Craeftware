/** A small neutral site in French, English and Arabic, for the API tests. */
import { defineSite, f, type SiteInput } from '@craeftware/schema';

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
    {
      name: 'agenda',
      label: 'Agenda',
      singular: 'Date',
      searchLabel: { fr: 'Agenda', en: 'Diary', ar: 'المفكرة' },
      titleField: 'title',
      hrefField: 'link',
      fields: [f.text('title', 'Title'), f.url('link', 'Link')],
      defaults: [
        { title: { fr: 'Salon du livre', en: 'Book fair' }, link: '/news/bienvenue' },
        { title: { fr: 'Salon piégé', en: 'Trap fair' }, link: 'javascript:alert(1)' },
      ],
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
  builder: { library: 'full' },
  privacy: {
    controller: { name: 'Demo SARL', address: '1 rue Test, Casablanca', email: 'privacy@example.test' },
    rightsContact: 'privacy@example.test',
    hosting: { country: 'MA' },
    builderForms: {
      purpose: { fr: 'Répondre à votre demande', en: 'Answer your request' },
      legalBasis: 'consent',
      retention: { days: 365 },
      consentText: { fr: 'J’accepte que mes données soient utilisées pour répondre.', en: 'I agree.' },
    },
  },
  forms: [
    {
      type: 'contact',
      label: 'Contact',
      fields: [
        { name: 'email', label: 'E-mail', required: true },
        { name: 'message', label: 'Message' },
      ],
      emailFields: ['email'],
      purpose: { fr: 'Répondre à vos messages', en: 'Answer your messages', ar: 'الرد على رسائلكم' },
      legalBasis: 'consent',
      cndpReceipt: 'D-TEST-1/2026',
      retention: { days: 365, from: 'updated' },
      consentText: { fr: 'J’accepte d’être recontacté.', en: 'I agree to be contacted.', ar: 'أوافق على التواصل معي.' },
    },
    {
      type: 'newsletter',
      label: 'Newsletter',
      fields: [{ name: 'email', label: 'E-mail', required: true }],
      uniqueBy: 'email',
      emailFields: ['email'],
      purpose: { fr: 'Envoyer notre lettre d’information', en: 'Send our newsletter' },
      legalBasis: 'consent',
      retention: { days: null },
      unsubscribe: true,
      consentText: { fr: 'Je veux recevoir la lettre.', en: 'I want the newsletter.' },
    },
    {
      type: 'membership',
      label: 'Membership',
      fields: [
        { name: 'prenom', label: 'Prénom', required: true },
        { name: 'nom', label: 'Nom', required: true },
        { name: 'email', label: 'E-mail', required: true },
      ],
      emailFields: ['email'],
      senderFields: ['prenom', 'nom'],
      purpose: { fr: 'Gérer votre adhésion', en: 'Manage your membership' },
      legalBasis: 'contract',
      retention: { days: 1095, from: 'status', status: 'closed', legalHoldDays: 3650, heldFields: ['nom'] },
      marketingText: { fr: 'Je veux recevoir les offres des membres.', en: 'Send me member offers.' },
    },
  ],
};

export const site = defineSite(siteInput);

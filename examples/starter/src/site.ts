/*
 * The starter's site definition: what a client project declares. Everything here is the client's
 * (pages, collections, settings, forms, brand); the engine knows none of it.
 */
import { defineSite, f } from '@frescokit/schema';

export const site = defineSite({
  name: 'Starter',
  locales: [
    { code: 'fr', label: 'Français', dir: 'ltr' },
    { code: 'en', label: 'English', dir: 'ltr' },
    { code: 'ar', label: 'العربية', dir: 'rtl' },
  ],
  defaultLocale: 'fr',
  brand: { name: 'Starter', colors: { primary: '#2563eb' } },

  pages: [
    {
      slug: 'home',
      label: { fr: 'Accueil', en: 'Home', ar: 'الرئيسية' },
      route: '/',
      sections: [
        {
          key: 'hero',
          label: { fr: 'Bandeau', en: 'Hero', ar: 'الواجهة' },
          fields: [
            f.text('title', { fr: 'Titre', en: 'Title', ar: 'العنوان' }),
            f.textarea('lead', { fr: 'Accroche', en: 'Lead', ar: 'المقدمة' }),
            f.image('image', { fr: 'Image', en: 'Image', ar: 'الصورة' }),
            f.video(
              'video',
              { fr: 'Vidéo', en: 'Video', ar: 'الفيديو' },
              {
                help: {
                  fr: 'Affichée à la place de l’image, qui reste son image fixe.',
                  en: 'Shown in place of the image, which stays as its still picture.',
                  ar: 'يظهر مكان الصورة، التي تبقى صورته الثابتة.',
                },
              },
            ),
            f.link('cta', { fr: 'Bouton', en: 'Button', ar: 'الزر' }),
          ],
        },
        {
          key: 'news',
          label: { fr: 'Actualités', en: 'News', ar: 'الأخبار' },
          fields: [
            f.text('title', { fr: 'Titre', en: 'Title', ar: 'العنوان' }),
            f.ref('items', { fr: 'Articles', en: 'Articles', ar: 'المقالات' }, 'news', { multiple: true }),
          ],
        },
      ],
      defaults: {
        hero: {
          title: { fr: 'Bienvenue', en: 'Welcome', ar: 'أهلا وسهلا' },
          lead: {
            fr: 'Un site FrescoKit en trois langues.',
            en: 'A FrescoKit site in three languages.',
            ar: 'موقع FrescoKit بثلاث لغات.',
          },
          image: { src: '', alt: '' },
          video: { src: '', poster: '', alt: '', playback: 'auto', loop: true },
          cta: { label: { fr: 'Nous écrire', en: 'Contact us', ar: 'راسلونا' }, href: '/contact' },
        },
        news: { title: { fr: 'Dernières nouvelles', en: 'Latest news', ar: 'آخر الأخبار' }, items: [] },
      },
    },
    {
      slug: 'contact',
      label: { fr: 'Contact', en: 'Contact', ar: 'اتصل بنا' },
      route: '/contact',
      sections: [
        {
          key: 'intro',
          label: { fr: 'Introduction', en: 'Introduction', ar: 'مقدمة' },
          fields: [
            f.text('title', { fr: 'Titre', en: 'Title', ar: 'العنوان' }),
            f.rich('text', { fr: 'Texte', en: 'Text', ar: 'النص' }),
          ],
        },
      ],
      defaults: { intro: { title: { fr: 'Contact', en: 'Contact', ar: 'اتصل بنا' }, text: '' } },
    },
  ],

  collections: [
    {
      name: 'news',
      label: { fr: 'Actualités', en: 'News', ar: 'الأخبار' },
      singular: { fr: 'Actualité', en: 'News item', ar: 'خبر' },
      titleField: 'title',
      imageField: 'cover',
      excerptFields: ['excerpt'],
      route: '/news/:slug',
      fields: [
        f.text('title', { fr: 'Titre', en: 'Title', ar: 'العنوان' }),
        f.text('slug', { fr: 'Adresse', en: 'Address', ar: 'العنوان في الرابط' }, { localized: false }),
        f.date('date', { fr: 'Date', en: 'Date', ar: 'التاريخ' }, { half: true }),
        f.image('cover', { fr: 'Image', en: 'Image', ar: 'الصورة' }),
        f.textarea('excerpt', { fr: 'Résumé', en: 'Summary', ar: 'ملخص' }),
        f.rich('body', { fr: 'Texte', en: 'Text', ar: 'النص' }),
      ],
      defaults: [
        {
          title: { fr: 'Le site est en ligne', en: 'The site is live', ar: 'الموقع متاح الآن' },
          date: '2026-12-18',
          excerpt: {
            fr: 'Premier article, à modifier dans le back office.',
            en: 'First article, to edit in the back office.',
            ar: 'المقال الأول، يمكن تعديله من لوحة الإدارة.',
          },
        },
      ],
    },
  ],

  settings: [
    {
      key: 'site',
      label: { fr: 'Identité du site', en: 'Site identity', ar: 'هوية الموقع' },
      public: true,
      fields: [
        f.text('name', { fr: 'Nom', en: 'Name', ar: 'الاسم' }),
        f.textarea('description', { fr: 'Description', en: 'Description', ar: 'الوصف' }),
        f.image('logo', { fr: 'Logo', en: 'Logo', ar: 'الشعار' }),
      ],
      defaults: { name: 'Starter', description: '', logo: { src: '', alt: '' } },
    },
    {
      key: 'header',
      label: { fr: 'En-tête & menu', en: 'Header & menu', ar: 'الترويسة والقائمة' },
      public: true,
      fields: [
        f.list('nav', { fr: 'Menu', en: 'Menu', ar: 'القائمة' }, [
          f.text('label', { fr: 'Libellé', en: 'Label', ar: 'التسمية' }),
          f.url('href', { fr: 'Lien', en: 'Link', ar: 'الرابط' }),
        ]),
      ],
      defaults: {
        nav: [
          { label: { fr: 'Actualités', en: 'News', ar: 'الأخبار' }, href: '/news' },
          { label: { fr: 'Contact', en: 'Contact', ar: 'اتصل بنا' }, href: '/contact' },
        ],
      },
    },
    {
      key: 'footer',
      label: { fr: 'Pied de page', en: 'Footer', ar: 'التذييل' },
      public: true,
      fields: [
        f.list('columns', { fr: 'Colonnes', en: 'Columns', ar: 'الأعمدة' }, [
          f.text('title', { fr: 'Titre', en: 'Title', ar: 'العنوان' }),
          f.list('links', { fr: 'Liens', en: 'Links', ar: 'الروابط' }, [
            f.text('label', { fr: 'Libellé', en: 'Label', ar: 'التسمية' }),
            f.url('href', { fr: 'Lien', en: 'Link', ar: 'الرابط' }),
          ]),
        ]),
        f.list('legal', { fr: 'Mentions', en: 'Legal', ar: 'قانوني' }, [
          f.text('label', { fr: 'Libellé', en: 'Label', ar: 'التسمية' }),
          f.url('href', { fr: 'Lien', en: 'Link', ar: 'الرابط' }),
        ]),
        f.text('copyright', { fr: 'Copyright', en: 'Copyright', ar: 'حقوق النشر' }),
      ],
      defaults: {
        columns: [{ title: { fr: 'Le site', en: 'The site', ar: 'الموقع' }, links: [] }],
        legal: [],
        copyright: { fr: '© Starter', en: '© Starter', ar: '© Starter' },
      },
    },
  ],

  privacy: {
    controller: { name: 'Starter', address: 'Casablanca, Maroc', email: 'privacy@starter.test' },
    rightsContact: 'privacy@starter.test',
    hosting: { country: 'MA' },
    builderForms: {
      purpose: { fr: 'Répondre à votre demande', en: 'Answer your request', ar: 'الرد على طلبكم' },
      legalBasis: 'consent',
      retention: { days: 365 },
      consentText: {
        fr: 'J’accepte que mes données servent à répondre à ma demande.',
        en: 'I agree that my data is used to answer my request.',
        ar: 'أوافق على استخدام بياناتي للرد على طلبي.',
      },
    },
  },
  forms: [
    {
      type: 'contact',
      label: { fr: 'Contact', en: 'Contact', ar: 'اتصل بنا' },
      fields: [
        { name: 'name', label: { fr: 'Nom', en: 'Name', ar: 'الاسم' } },
        { name: 'email', label: { fr: 'E-mail', en: 'E-mail', ar: 'البريد الإلكتروني' }, required: true },
        { name: 'message', label: { fr: 'Message', en: 'Message', ar: 'الرسالة' }, required: true },
      ],
      emailFields: ['email'],
      purpose: { fr: 'Répondre à vos messages', en: 'Answer your messages', ar: 'الرد على رسائلكم' },
      legalBasis: 'consent',
      retention: { days: 365, from: 'updated' },
      consentText: {
        fr: 'J’accepte que mes données servent à répondre à mon message.',
        en: 'I agree that my data is used to answer my message.',
        ar: 'أوافق على استخدام بياناتي للرد على رسالتي.',
      },
    },
  ],
});

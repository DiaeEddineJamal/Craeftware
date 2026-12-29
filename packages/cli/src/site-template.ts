/*
 * A new client's site definition from the wizard's choices (PLAN-phase-5 §3, DECISIONS.md D47):
 * the starter's parts, only in the chosen languages. Written as plain TypeScript the client then
 * owns and edits (custom/site/index.ts).
 *
 * Always there: a home page, the site's settings (identity, header, footer, contact details, what
 * search engines and shared links show), and the platform
 * modules (sign-in, media, privacy, team, the page builder). To choose: a news collection, a
 * contact form, a newsletter.
 */
import { brandFont, checkBrandFile, type BrandFile, type BrandProblem } from '@craeftware/schema';
import { CliError } from './core.js';

export const LOCALES = {
  fr: { label: 'Français', dir: 'ltr' },
  en: { label: 'English', dir: 'ltr' },
  ar: { label: 'العربية', dir: 'rtl' },
} as const;
export type LocaleCode = keyof typeof LOCALES;
export const MODULES = ['news', 'contact', 'newsletter'] as const;
export type ModuleName = (typeof MODULES)[number];
export const FRONTENDS = ['by-hand', 'nextjs', 'react', 'html'] as const;

export type SiteOptions = {
  /** As people write it: "Acmé Motors". */
  name: string;
  locales: LocaleCode[];
  defaultLocale: LocaleCode;
  modules: ModuleName[];
  brand: { primary: string; font?: string; logo?: string };
  /** The data controller, required by law 09-08 as soon as there is a form (there always is one: the page builder's). */
  privacy: { address: string; email: string };
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** The client's identity in the wizard's choices, as custom/brand.json takes it. */
const brandOf = (o: SiteOptions): BrandFile => {
  // a font the back office doesn't carry stays in the site definition alone, for whoever builds the site
  const font = brandFont(o.brand?.font)?.key;
  return {
    name: String(o.name ?? '').trim(),
    ...(o.brand?.logo?.trim() ? { logo: o.brand.logo.trim() } : {}),
    colors: { primary: String(o.brand?.primary ?? '').toLowerCase() },
    ...(font ? { font } : {}),
  };
};
/** What the identity would be refused for, field by field, in the three languages. */
export const siteBrandProblems = (o: SiteOptions): BrandProblem[] => checkBrandFile(brandOf(o));

/** What is wrong with the options, if anything. */
export function checkSiteOptions(o: SiteOptions): string[] {
  const problems: string[] = [];
  if (!o.name?.trim()) problems.push('name is required');
  if (!o.locales?.length || o.locales.some((l) => !(l in LOCALES))) problems.push('locales: choose among fr, en, ar');
  if (!o.locales?.includes(o.defaultLocale)) problems.push('defaultLocale must be one of the locales');
  if (o.modules?.some((m) => !MODULES.includes(m))) problems.push(`modules: choose among ${MODULES.join(', ')}`);
  if (!/^#[0-9a-f]{6}$/i.test(o.brand?.primary ?? '')) problems.push('brand.primary: a colour like #2563eb');
  // the same checks as the Brand screen's: a project must not start with an identity it could not save again
  for (const p of siteBrandProblems(o))
    if (p.path !== 'colors.primary' && p.code !== 'required') problems.push(`brand.${p.path}: ${p.message.en}`);
  if (!o.privacy?.address?.trim()) problems.push('privacy.address is required');
  if (!EMAIL.test(o.privacy?.email ?? '')) problems.push('privacy.email: an e-mail address');
  return problems;
}

/** custom/brand.json: the client's identity from the wizard's choices. */
export const brandSource = (o: SiteOptions): string => JSON.stringify(brandOf(o), null, 2) + '\n';

/** Generate custom/site/index.ts. */
export function siteSource(o: SiteOptions): string {
  const problems = checkSiteOptions(o);
  if (problems.length) throw new CliError(`Invalid site options:\n  - ${problems.join('\n  - ')}`);
  const has = (m: ModuleName) => o.modules.includes(m);
  const str = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  /** A label in the chosen languages only. */
  const L = (t: Record<LocaleCode, string>) => `{ ${o.locales.map((l) => `${l}: ${str(t[l])}`).join(', ')} }`;
  const name = o.name.trim();

  const nav = [
    ...(has('news') ? [`{ label: ${L({ fr: 'Actualités', en: 'News', ar: 'الأخبار' })}, href: '/news' }`] : []),
    ...(has('contact') ? [`{ label: ${L({ fr: 'Contact', en: 'Contact', ar: 'اتصل بنا' })}, href: '/contact' }`] : []),
  ];
  const brand = [
    `name: ${str(name)}`,
    `colors: { primary: ${str(o.brand.primary.toLowerCase())} }`,
    ...(o.brand.font?.trim() ? [`font: ${str(o.brand.font.trim())}`] : []),
    ...(o.brand.logo?.trim() ? [`logo: ${str(o.brand.logo.trim())}`] : []),
  ];

  const pages = [
    `{
      slug: 'home',
      label: ${L({ fr: 'Accueil', en: 'Home', ar: 'الرئيسية' })},
      route: '/',
      sections: [
        {
          key: 'hero',
          label: ${L({ fr: 'Bandeau', en: 'Hero', ar: 'الواجهة' })},
          fields: [
            f.text('title', ${L({ fr: 'Titre', en: 'Title', ar: 'العنوان' })}),
            f.textarea('lead', ${L({ fr: 'Accroche', en: 'Lead', ar: 'المقدمة' })}),
            f.image('image', ${L({ fr: 'Image', en: 'Image', ar: 'الصورة' })}),
            f.video('video', ${L({ fr: 'Vidéo', en: 'Video', ar: 'الفيديو' })}, {
              help: ${L({
                fr: 'Affichée à la place de l’image, qui reste son image fixe.',
                en: 'Shown in place of the image, which stays as its still picture.',
                ar: 'يظهر مكان الصورة، التي تبقى صورته الثابتة.',
              })},
            }),
            f.link('cta', ${L({ fr: 'Bouton', en: 'Button', ar: 'الزر' })}),
          ],
        },${
          has('news')
            ? `
        {
          key: 'news',
          label: ${L({ fr: 'Actualités', en: 'News', ar: 'الأخبار' })},
          fields: [
            f.text('title', ${L({ fr: 'Titre', en: 'Title', ar: 'العنوان' })}),
            f.ref('items', ${L({ fr: 'Articles', en: 'Articles', ar: 'المقالات' })}, 'news', { multiple: true }),
          ],
        },`
            : ''
        }
      ],
      defaults: {
        hero: {
          title: ${L({ fr: 'Bienvenue', en: 'Welcome', ar: 'أهلا وسهلا' })},
          lead: '',
          image: { src: '', alt: '' },
          video: { src: '', poster: '', alt: '', playback: 'auto', loop: true },
          cta: { label: '', href: '' },
        },${has('news') ? `\n        news: { title: ${L({ fr: 'Dernières nouvelles', en: 'Latest news', ar: 'آخر الأخبار' })}, items: [] },` : ''}
      },
    }`,
    ...(has('contact')
      ? [
          `{
      slug: 'contact',
      label: ${L({ fr: 'Contact', en: 'Contact', ar: 'اتصل بنا' })},
      route: '/contact',
      sections: [
        {
          key: 'intro',
          label: ${L({ fr: 'Introduction', en: 'Introduction', ar: 'مقدمة' })},
          fields: [
            f.text('title', ${L({ fr: 'Titre', en: 'Title', ar: 'العنوان' })}),
            f.rich('text', ${L({ fr: 'Texte', en: 'Text', ar: 'النص' })}),
          ],
        },
      ],
      defaults: { intro: { title: ${L({ fr: 'Contact', en: 'Contact', ar: 'اتصل بنا' })}, text: '' } },
    }`,
        ]
      : []),
  ];

  const collections = has('news')
    ? [
        `{
      name: 'news',
      label: ${L({ fr: 'Actualités', en: 'News', ar: 'الأخبار' })},
      singular: ${L({ fr: 'Actualité', en: 'News item', ar: 'خبر' })},
      titleField: 'title',
      imageField: 'cover',
      excerptFields: ['excerpt'],
      route: '/news/:slug',
      fields: [
        f.text('title', ${L({ fr: 'Titre', en: 'Title', ar: 'العنوان' })}),
        f.text('slug', ${L({ fr: 'Adresse', en: 'Address', ar: 'العنوان في الرابط' })}, { localized: false }),
        f.date('date', ${L({ fr: 'Date', en: 'Date', ar: 'التاريخ' })}, { half: true }),
        f.image('cover', ${L({ fr: 'Image', en: 'Image', ar: 'الصورة' })}),
        f.textarea('excerpt', ${L({ fr: 'Résumé', en: 'Summary', ar: 'ملخص' })}),
        f.rich('body', ${L({ fr: 'Texte', en: 'Text', ar: 'النص' })}),
      ],
      defaults: [],
    }`,
      ]
    : [];

  const consent = (t: Record<LocaleCode, string>) => L(t);
  const forms = [
    ...(has('contact')
      ? [
          `{
      type: 'contact',
      label: ${L({ fr: 'Contact', en: 'Contact', ar: 'اتصل بنا' })},
      fields: [
        { name: 'name', label: ${L({ fr: 'Nom', en: 'Name', ar: 'الاسم' })} },
        { name: 'email', label: ${L({ fr: 'E-mail', en: 'E-mail', ar: 'البريد الإلكتروني' })}, required: true },
        { name: 'message', label: ${L({ fr: 'Message', en: 'Message', ar: 'الرسالة' })}, required: true },
      ],
      emailFields: ['email'],
      purpose: ${L({ fr: 'Répondre à vos messages', en: 'Answer your messages', ar: 'الرد على رسائلكم' })},
      legalBasis: 'consent',
      retention: { days: 365, from: 'updated' },
      consentText: ${consent({
        fr: 'J’accepte que mes données servent à répondre à mon message.',
        en: 'I agree that my data is used to answer my message.',
        ar: 'أوافق على استخدام بياناتي للرد على رسالتي.',
      })},
    }`,
        ]
      : []),
    ...(has('newsletter')
      ? [
          `{
      type: 'newsletter',
      label: ${L({ fr: 'Lettre d’information', en: 'Newsletter', ar: 'النشرة الإخبارية' })},
      fields: [{ name: 'email', label: ${L({ fr: 'E-mail', en: 'E-mail', ar: 'البريد الإلكتروني' })}, required: true }],
      uniqueBy: 'email',
      emailFields: ['email'],
      purpose: ${L({ fr: 'Envoyer notre lettre d’information', en: 'Send our newsletter', ar: 'إرسال نشرتنا الإخبارية' })},
      legalBasis: 'consent',
      retention: { days: null },
      unsubscribe: true,
      consentText: ${consent({
        fr: 'Je veux recevoir la lettre d’information.',
        en: 'I want to receive the newsletter.',
        ar: 'أرغب في تلقي النشرة الإخبارية.',
      })},
    }`,
        ]
      : []),
  ];

  return `/*
 * ${name}'s site definition: what this project declares (pages, collections, settings, forms,
 * brand, languages). It is the client's: edit it freely. Generated by Craeftware's new client wizard.
 */
import { defineSite, f } from '@craeftware/schema';

export const site = defineSite({
  name: ${str(name)},
  locales: [
${o.locales.map((l) => `    { code: '${l}', label: ${str(LOCALES[l].label)}, dir: '${LOCALES[l].dir}' },`).join('\n')}
  ],
  defaultLocale: '${o.defaultLocale}',
  // custom/brand.json goes over this, field by field: change the identity there
  brand: { ${brand.join(', ')} },

  pages: [
    ${pages.join(',\n    ')},
  ],

  collections: [${collections.length ? `\n    ${collections.join(',\n    ')},\n  ` : ''}],

  settings: [
    {
      key: 'site',
      label: ${L({ fr: 'Identité du site', en: 'Site identity', ar: 'هوية الموقع' })},
      public: true,
      fields: [
        f.text('name', ${L({ fr: 'Nom', en: 'Name', ar: 'الاسم' })}),
        f.image('logo', ${L({ fr: 'Logo', en: 'Logo', ar: 'الشعار' })}),
      ],
      defaults: { name: ${str(name)}, logo: { src: '', alt: '' } },
    },
    {
      key: 'header',
      label: ${L({ fr: 'En-tête & menu', en: 'Header & menu', ar: 'الترويسة والقائمة' })},
      public: true,
      fields: [
        f.list('nav', ${L({ fr: 'Menu', en: 'Menu', ar: 'القائمة' })}, [
          f.text('label', ${L({ fr: 'Libellé', en: 'Label', ar: 'التسمية' })}),
          f.url('href', ${L({ fr: 'Lien', en: 'Link', ar: 'الرابط' })}),
        ]),
      ],
      defaults: { nav: [${nav.length ? `\n          ${nav.join(',\n          ')},\n        ` : ''}] },
    },
    {
      key: 'footer',
      label: ${L({ fr: 'Pied de page', en: 'Footer', ar: 'التذييل' })},
      public: true,
      fields: [
        f.list('links', ${L({ fr: 'Liens', en: 'Links', ar: 'الروابط' })}, [
          f.text('label', ${L({ fr: 'Libellé', en: 'Label', ar: 'التسمية' })}),
          f.url('href', ${L({ fr: 'Lien', en: 'Link', ar: 'الرابط' })}),
        ]),
        f.text('copyright', ${L({ fr: 'Copyright', en: 'Copyright', ar: 'حقوق النشر' })}),
      ],
      defaults: { links: [], copyright: ${str(`© ${name}`)} },
    },
    {
      key: 'contact',
      label: ${L({ fr: 'Coordonnées', en: 'Contact details', ar: 'بيانات الاتصال' })},
      public: true,
      fields: [
        f.text('phone', ${L({ fr: 'Téléphone', en: 'Phone', ar: 'الهاتف' })}, { half: true, localized: false }),
        f.text('whatsapp', ${L({ fr: 'WhatsApp', en: 'WhatsApp', ar: 'واتساب' })}, {
          half: true,
          localized: false,
          help: ${L({ fr: 'Le numéro, avec l’indicatif du pays : +212…', en: 'The number, with the country code: +212…', ar: 'الرقم مع رمز البلد: ‎+212…' })},
        }),
        f.text('email', ${L({ fr: 'E-mail', en: 'E-mail', ar: 'البريد الإلكتروني' })}, { localized: false }),
        f.textarea('address', ${L({ fr: 'Adresse', en: 'Address', ar: 'العنوان' })}),
        f.url('map', ${L({ fr: 'Lien vers le plan', en: 'Link to the map', ar: 'رابط الخريطة' })}),
        f.textarea('hours', ${L({ fr: 'Horaires', en: 'Opening hours', ar: 'أوقات العمل' })}),
        f.list(
          'social',
          ${L({ fr: 'Réseaux sociaux', en: 'Social networks', ar: 'شبكات التواصل' })},
          [
            f.select(
              'network',
              ${L({ fr: 'Réseau', en: 'Network', ar: 'الشبكة' })},
              ['Facebook', 'Instagram', 'LinkedIn', 'YouTube', 'TikTok', 'X', 'Pinterest', 'Telegram'],
              { half: true },
            ),
            f.url('href', ${L({ fr: 'Adresse de la page', en: 'Page address', ar: 'عنوان الصفحة' })}, { half: true }),
          ],
          { itemLabel: 'network' },
        ),
      ],
      defaults: { phone: '', whatsapp: '', email: '', address: '', map: '', hours: '', social: [] },
    },
    {
      key: 'seo',
      label: ${L({ fr: 'Référencement et partage', en: 'Search and sharing', ar: 'محركات البحث والمشاركة' })},
      public: true,
      fields: [
        f.text('titlePattern', ${L({ fr: 'Titre des pages', en: 'Title of the pages', ar: 'عنوان الصفحات' })}, {
          help: ${L({ fr: 'Le titre dans l’onglet et les moteurs de recherche. {page} est remplacé par le titre de la page.', en: 'The title in the tab and in search engines. {page} is replaced by the page’s title.', ar: 'العنوان في علامة التبويب ومحركات البحث. يُستبدل {page} بعنوان الصفحة.' })},
        }),
        f.textarea('description', ${L({ fr: 'Description', en: 'Description', ar: 'الوصف' })}, {
          help: ${L({ fr: 'Une ou deux phrases, pour les pages qui n’ont pas la leur.', en: 'One or two sentences, for the pages without their own.', ar: 'جملة أو جملتان، للصفحات التي ليس لها وصف خاص.' })},
        }),
        f.image('image', ${L({ fr: 'Image de partage', en: 'Share image', ar: 'صورة المشاركة' })}, {
          help: ${L({ fr: 'Affichée quand on partage le site, pour les pages sans image. 1200 × 630 px.', en: 'Shown when the site is shared, for the pages without an image. 1200 × 630 px.', ar: 'تظهر عند مشاركة الموقع، للصفحات بلا صورة. 1200 × 630 بكسل.' })},
        }),
      ],
      defaults: { titlePattern: ${str(`{page} | ${name}`)}, description: '', image: { src: '', alt: '' } },
    },
  ],

  // the site draws every block of @craeftware/schema's BLOCKS.md; 'basic' if it only draws the simple ones
  builder: { library: 'full' },

  // the data controller and the page builder's forms (Moroccan law 09-08)
  privacy: {
    controller: { name: ${str(name)}, address: ${str(o.privacy.address.trim())}, email: ${str(o.privacy.email.trim())} },
    rightsContact: ${str(o.privacy.email.trim())},
    hosting: { country: 'MA' },
    builderForms: {
      purpose: ${L({ fr: 'Répondre à votre demande', en: 'Answer your request', ar: 'الرد على طلبكم' })},
      legalBasis: 'consent',
      retention: { days: 365 },
      consentText: ${consent({
        fr: 'J’accepte que mes données servent à répondre à ma demande.',
        en: 'I agree that my data is used to answer my request.',
        ar: 'أوافق على استخدام بياناتي للرد على طلبي.',
      })},
    },
  },

  forms: [${forms.length ? `\n    ${forms.join(',\n    ')},\n  ` : ''}],
});
`;
}

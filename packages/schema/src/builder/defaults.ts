/*
 * Neutral defaults for the page builder. A site replaces any of them through `builder` in its
 * definition: the designer delivers the real block library, colours and templates, and every
 * back-office block must have a matching front-end component (BRIEF §3).
 */
import { f, type Field } from '../fields.js';
import { ALIGN, SECTION_BLOCKS, SECTION_CATEGORIES } from './blocks.js';
import { FORM_FIELD_TYPES } from './forms.js';
import type { BlockDef, ColorOption, LayoutDef, Option, TextStyleConfig } from './types.js';

export const DEFAULT_LAYOUTS: LayoutDef[] = [
  { key: '1', label: { en: 'One column', fr: 'Une colonne', ar: 'عمود واحد' }, cols: [12] },
  { key: '1-1', label: { en: 'Two equal columns', fr: 'Deux colonnes égales', ar: 'عمودان متساويان' }, cols: [6, 6] },
  { key: '2-1', label: { en: 'Wide + narrow', fr: 'Large + étroite', ar: 'عريض + ضيق' }, cols: [8, 4] },
  { key: '1-2', label: { en: 'Narrow + wide', fr: 'Étroite + large', ar: 'ضيق + عريض' }, cols: [4, 8] },
  { key: '1-1-1', label: { en: 'Three columns', fr: 'Trois colonnes', ar: 'ثلاثة أعمدة' }, cols: [4, 4, 4] },
  { key: '1-1-1-1', label: { en: 'Four columns', fr: 'Quatre colonnes', ar: 'أربعة أعمدة' }, cols: [3, 3, 3, 3] },
];

export const DEFAULT_SECTION_BACKGROUNDS: ColorOption[] = [
  { value: 'default', label: { en: 'Page background', fr: 'Fond de la page', ar: 'خلفية الصفحة' } },
  { value: 'muted', label: { en: 'Muted', fr: 'Atténué', ar: 'خافت' } },
  { value: 'inverse', label: { en: 'Inverse', fr: 'Inversé', ar: 'معكوس' } },
];

export const DEFAULT_SECTION_SPACING: Option[] = [
  { value: 'sm', label: { en: 'Compact', fr: 'Compact', ar: 'متقارب' } },
  { value: 'md', label: { en: 'Normal', fr: 'Normal', ar: 'عادي' } },
  { value: 'lg', label: { en: 'Airy', fr: 'Aéré', ar: 'واسع' } },
];

export const DEFAULT_HERO_STYLES: Option[] = [
  { value: 'plain', label: { en: 'Plain', fr: 'Simple', ar: 'بسيط' } },
  {
    value: 'image',
    label: { en: 'Large image or video', fr: 'Grande image ou vidéo', ar: 'صورة كبيرة أو فيديو' },
  },
  { value: 'none', label: { en: 'No header', fr: 'Pas d’en-tête', ar: 'بدون رأس' } },
];

export const DEFAULT_CATEGORIES: Option[] = [
  { value: 'text', label: { en: 'Text', fr: 'Texte', ar: 'نص' } },
  { value: 'media', label: { en: 'Media', fr: 'Médias', ar: 'وسائط' } },
  ...SECTION_CATEGORIES,
  { value: 'forms', label: { en: 'Forms', fr: 'Formulaires', ar: 'استمارات' } },
  { value: 'structure', label: { en: 'Structure', fr: 'Structure', ar: 'الهيكل' } },
];

/** Text alignment uses logical values so it mirrors in right-to-left languages (BRIEF §5). */
export const DEFAULT_TEXT_STYLE: TextStyleConfig = {
  parts: {
    text: ['font', 'size', 'weight', 'color', 'align', 'italic'],
    heading: ['font', 'weight', 'color', 'italic', 'upper'],
  },
  fonts: [
    { value: '', label: { en: 'Site font', fr: 'Police du site', ar: 'خط الموقع' }, css: '' },
    { value: 'serif', label: { en: 'Serif', fr: 'Serif', ar: 'مذيّل (Serif)' }, css: "Georgia,'Times New Roman',serif" },
    {
      value: 'mono',
      label: { en: 'Monospace', fr: 'Chasse fixe', ar: 'خط ثابت العرض' },
      css: "ui-monospace,'SF Mono',Consolas,monospace",
    },
  ],
  sizes: [
    { value: 'sm', label: { en: 'Small', fr: 'Petite', ar: 'صغير' } },
    { value: 'md', label: { en: 'Normal', fr: 'Normale', ar: 'عادي' } },
    { value: 'lg', label: { en: 'Large', fr: 'Grande', ar: 'كبير' } },
    { value: 'xl', label: { en: 'Very large', fr: 'Très grande', ar: 'كبير جدا' } },
  ],
  weights: [
    { value: '300', label: { en: 'Light', fr: 'Léger', ar: 'خفيف' } },
    { value: '', label: { en: 'Normal', fr: 'Normal', ar: 'عادي' } },
    { value: '500', label: { en: 'Medium', fr: 'Moyen', ar: 'متوسط' } },
    { value: '600', label: { en: 'Semibold', fr: 'Semi-gras', ar: 'شبه عريض' } },
    { value: '700', label: { en: 'Bold', fr: 'Gras', ar: 'عريض' } },
  ],
  aligns: [
    { value: '', label: { en: 'Start', fr: 'Début', ar: 'البداية' } },
    { value: 'center', label: { en: 'Center', fr: 'Centré', ar: 'في الوسط' } },
    { value: 'end', label: { en: 'End', fr: 'Fin', ar: 'النهاية' } },
    { value: 'justify', label: { en: 'Justify', fr: 'Justifié', ar: 'ضبط الجانبين' } },
  ],
  colors: [
    { value: '', label: { en: 'Automatic', fr: 'Automatique', ar: 'تلقائي' }, hex: '' },
    { value: 'ink', label: { en: 'Ink', fr: 'Encre', ar: 'حبري' }, hex: '#111111' },
    { value: 'muted', label: { en: 'Muted', fr: 'Gris', ar: 'رمادي' }, hex: '#6B6B6B' },
    { value: 'primary', label: { en: 'Primary', fr: 'Principale', ar: 'أساسي' }, hex: '#1F4FD1' },
  ],
};

const FORM_BLOCK_FIELDS: Field[] = [
  f.text('title', { en: 'Form title', fr: 'Titre du formulaire', ar: 'عنوان الاستمارة' }),
  f.textarea('intro', { en: 'Introduction', fr: 'Introduction', ar: 'مقدمة' }),
  f.list(
    'fields',
    { en: 'Form fields', fr: 'Champs du formulaire', ar: 'حقول الاستمارة' },
    [
      f.text('label', { en: 'Label', fr: 'Intitulé', ar: 'التسمية' }, { half: true }),
      f.select('type', { en: 'Field type', fr: 'Type de champ', ar: 'نوع الحقل' }, FORM_FIELD_TYPES, { half: true }),
      f.select(
        'width',
        { en: 'Width', fr: 'Largeur', ar: 'العرض' },
        [
          { value: 'half', label: { en: 'Half width', fr: 'Demi-largeur', ar: 'نصف العرض' } },
          { value: 'full', label: { en: 'Full width', fr: 'Pleine largeur', ar: 'العرض الكامل' } },
        ],
        { half: true },
      ),
      f.bool('required', { en: 'Required', fr: 'Obligatoire', ar: 'إلزامي' }, { half: true }),
      f.text('placeholder', {
        en: 'Placeholder (optional)',
        fr: 'Texte d’exemple (facultatif)',
        ar: 'نص توضيحي (اختياري)',
      }),
      f.textarea(
        'options',
        { en: 'Choices (one per line)', fr: 'Choix proposés (un par ligne)', ar: 'الخيارات المقترحة (واحد في كل سطر)' },
        {
          help: {
            en: 'For drop-down lists, single and multiple choices.',
            fr: 'Pour les listes et les choix.',
            ar: 'للقوائم والخيارات.',
          },
        },
      ),
      f.text('help', {
        en: 'Help under the field (optional)',
        fr: 'Aide sous le champ (facultatif)',
        ar: 'مساعدة تحت الحقل (اختياري)',
      }),
      f.text(
        'key',
        { en: 'Technical name (optional)', fr: 'Nom technique (facultatif)', ar: 'الاسم التقني (اختياري)' },
        {
          localized: false,
          help: {
            en: 'Column name in the submissions export. Default: made from the label.',
            fr: 'Nom de la colonne dans l’export des demandes. Par défaut : tiré de l’intitulé.',
            ar: 'اسم العمود عند تصدير الطلبات. افتراضيا: مأخوذ من التسمية.',
          },
        },
      ),
    ],
    { itemLabel: 'label', itemName: { en: 'field', fr: 'champ', ar: 'حقل' } },
  ),
  f.bool(
    'consent',
    { en: 'Required consent box', fr: 'Case de consentement obligatoire', ar: 'مربع موافقة إلزامي' },
    { half: true },
  ),
  f.text(
    'submitLabel',
    { en: 'Submit button text', fr: 'Texte du bouton d’envoi', ar: 'نص زر الإرسال' },
    { half: true },
  ),
  f.textarea('consentText', { en: 'Consent box text', fr: 'Texte de la case de consentement', ar: 'نص مربع الموافقة' }),
  f.link('consentLink', {
    en: 'Link after the text (e.g. privacy policy)',
    fr: 'Lien après le texte',
    ar: 'رابط بعد النص',
  }),
  f.text('successTitle', {
    en: 'Title shown after sending',
    fr: 'Titre affiché après l’envoi',
    ar: 'العنوان المعروض بعد الإرسال',
  }),
  f.textarea('successText', {
    en: 'Message shown after sending',
    fr: 'Message affiché après l’envoi',
    ar: 'الرسالة المعروضة بعد الإرسال',
  }),
  f.text(
    'name',
    { en: 'Form name in the submissions', fr: 'Nom du formulaire dans les demandes', ar: 'اسم الاستمارة في الطلبات' },
    { localized: false },
  ),
];

/** The simple blocks, those every site made with Craeftware was asked to draw from the start. */
export const BASIC_BLOCKS: BlockDef[] = [
  {
    type: 'heading',
    label: { en: 'Heading', fr: 'Titre', ar: 'العنوان' },
    description: {
      en: 'A title, with a line above and below it.',
      fr: 'Un titre, avec une ligne au-dessus et en dessous.',
      ar: 'عنوان مع سطر فوقه وسطر تحته.',
    },
    category: 'text',
    icon: 'TextHOne',
    fields: [
      f.text('eyebrow', { en: 'Eyebrow', fr: 'Surtitre', ar: 'العنوان التمهيدي' }, { half: true }),
      f.select(
        'level',
        { en: 'Size', fr: 'Taille', ar: 'الحجم' },
        [
          { value: 'h2', label: { en: 'Large', fr: 'Grand titre', ar: 'عنوان كبير' } },
          { value: 'h3', label: { en: 'Medium', fr: 'Titre moyen', ar: 'عنوان متوسط' } },
          { value: 'h4', label: { en: 'Small', fr: 'Petit titre', ar: 'عنوان صغير' } },
        ],
        { half: true },
      ),
      f.textarea('title', { en: 'Title', fr: 'Titre', ar: 'العنوان' }),
      f.textarea('subtitle', { en: 'Subtitle', fr: 'Sous-titre', ar: 'العنوان الفرعي' }),
      ALIGN,
    ],
    defaults: { eyebrow: '', level: 'h2', title: '', subtitle: '', align: 'start' },
  },
  {
    type: 'text',
    label: { en: 'Text', fr: 'Texte', ar: 'نص' },
    description: {
      en: 'Paragraphs, lists and links.',
      fr: 'Des paragraphes, des listes et des liens.',
      ar: 'فقرات وقوائم وروابط.',
    },
    category: 'text',
    icon: 'TextAlignLeft',
    fields: [f.rich('body', { en: 'Text', fr: 'Texte', ar: 'نص' })],
    defaults: { body: '', size: 'md' },
  },
  {
    type: 'buttons',
    label: { en: 'Buttons', fr: 'Boutons', ar: 'أزرار' },
    description: {
      en: 'One or more links that stand out.',
      fr: 'Un ou plusieurs liens bien visibles.',
      ar: 'رابط واحد أو أكثر بشكل بارز.',
    },
    category: 'text',
    icon: 'CursorClick',
    fields: [
      ALIGN,
      f.list(
        'items',
        { en: 'Buttons', fr: 'Boutons', ar: 'أزرار' },
        [
          f.text('label', { en: 'Button text', fr: 'Texte du bouton', ar: 'نص الزر' }, { half: true }),
          f.text(
            'href',
            { en: 'Link (/page, https://…)', fr: 'Lien (/page, https://…)', ar: 'الرابط (‎/page أو https://…)' },
            { half: true, localized: false },
          ),
        ],
        { itemLabel: 'label', itemName: { en: 'button', fr: 'bouton', ar: 'زر' } },
      ),
    ],
    defaults: { align: 'start', items: [] },
  },
  {
    type: 'image',
    label: { en: 'Image', fr: 'Image', ar: 'صورة' },
    description: {
      en: 'One picture, with a caption.',
      fr: 'Une seule image, avec une légende.',
      ar: 'صورة واحدة مع تعليق.',
    },
    category: 'media',
    icon: 'Image',
    fields: [
      f.image('image', { en: 'Image', fr: 'Image', ar: 'صورة' }),
      f.text('caption', { en: 'Caption', fr: 'Légende', ar: 'التعليق' }, { half: true }),
      f.text(
        'href',
        { en: 'Link on click (optional)', fr: 'Lien au clic (facultatif)', ar: 'رابط عند النقر (اختياري)' },
        { half: true, localized: false },
      ),
    ],
    defaults: { image: { src: '', alt: '' }, caption: '', href: '' },
  },
  {
    type: 'video',
    label: { en: 'Video', fr: 'Vidéo', ar: 'فيديو' },
    description: {
      en: 'A file, YouTube or Vimeo.',
      fr: 'Un fichier, YouTube ou Vimeo.',
      ar: 'ملف أو يوتيوب أو فيميو.',
    },
    category: 'media',
    icon: 'FilmStrip',
    fields: [
      f.video('video', { en: 'Video', fr: 'Vidéo', ar: 'فيديو' }),
      f.text('caption', { en: 'Caption', fr: 'Légende', ar: 'التعليق' }),
    ],
    defaults: { video: { src: '', poster: '' }, caption: '' },
  },
  {
    type: 'form',
    label: { en: 'Form', fr: 'Formulaire', ar: 'استمارة' },
    description: {
      en: 'Fields, checkboxes and a submit button. Answers land in the submissions.',
      fr: 'Des champs, des cases à cocher et un bouton d’envoi. Les réponses arrivent dans les demandes reçues.',
      ar: 'حقول ومربعات اختيار وزر إرسال. تصل الإجابات إلى الطلبات الواردة.',
    },
    category: 'forms',
    icon: 'ClipboardText',
    fields: FORM_BLOCK_FIELDS,
    defaults: {
      title: '',
      intro: '',
      fields: [
        { label: 'E-mail', type: 'email', width: 'half', required: true, placeholder: '', options: '', help: '' },
        { label: 'Message', type: 'textarea', width: 'full', required: true, placeholder: '', options: '', help: '' },
      ],
      consent: true,
      consentText: '',
      consentLink: { label: '', href: '' },
      submitLabel: '',
      successTitle: '',
      successText: '',
      name: '',
    },
  },
  {
    type: 'divider',
    label: { en: 'Divider', fr: 'Séparateur', ar: 'فاصل' },
    description: {
      en: 'A line or a space between two blocks.',
      fr: 'Une ligne ou un espace entre deux blocs.',
      ar: 'خط أو مساحة بين كتلتين.',
    },
    category: 'text',
    icon: 'Minus',
    fields: [
      f.select(
        'style',
        { en: 'Style', fr: 'Style', ar: 'النمط' },
        [
          { value: 'line', label: { en: 'Thin line', fr: 'Ligne fine', ar: 'خط رفيع' } },
          { value: 'space', label: { en: 'Empty space', fr: 'Espace vide', ar: 'مساحة فارغة' } },
        ],
        { half: true },
      ),
      f.select('size', { en: 'Spacing', fr: 'Espacement', ar: 'التباعد' }, DEFAULT_SECTION_SPACING, { half: true }),
    ],
    defaults: { style: 'line', size: 'md' },
  },
];

/**
 * What a site offers when it says nothing: the simple blocks. It never grows by an upgrade, because the
 * site's own front end draws the blocks: a new one would be published, and visitors would see nothing.
 */
export const DEFAULT_BLOCKS: BlockDef[] = BASIC_BLOCKS;

/** Every ready-made block (BLOCKS.md): `builder: { library: 'full' }` in the site definition. */
export const ALL_BLOCKS: BlockDef[] = [...BASIC_BLOCKS, ...SECTION_BLOCKS];

/**
 * First URL segments the engine and common front ends use: a custom page cannot live under them.
 * The routes of the site's own pages and collections are added by defineSite.
 */
export const ENGINE_RESERVED_SEGMENTS = [
  'api',
  'uploads',
  '_next',
  'admin',
  'backoffice',
  'preview',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
];

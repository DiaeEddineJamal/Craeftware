/*
 * The page builder's ready-made blocks, in four groups: hero and banner; gallery and cards;
 * questions and testimonials; figures, logos and map. Neutral: data and settings only, a site gives
 * them its look. What each one holds, with an accessible HTML example, is in BLOCKS.md.
 */
import { f, type Field, type Label } from '../fields.js';
import type { BlockDef, Option } from './types.js';

/** Titles of the parts of a long form. */
export const PARTS = {
  content: { en: 'Content', fr: 'Contenu', ar: 'المحتوى' },
  media: { en: 'Image and video', fr: 'Image et vidéo', ar: 'الصورة والفيديو' },
  look: { en: 'Appearance', fr: 'Apparence', ar: 'المظهر' },
} satisfies Record<string, Label>;

export const ALIGN_OPTIONS: Option[] = [
  { value: 'start', label: { en: 'Start', fr: 'Début', ar: 'البداية' } },
  { value: 'center', label: { en: 'Center', fr: 'Centré', ar: 'في الوسط' } },
];
export const ALIGN: Field = f.select('align', { en: 'Alignment', fr: 'Alignement', ar: 'المحاذاة' }, ALIGN_OPTIONS, {
  half: true,
});
export const HEIGHT_OPTIONS: Option[] = [
  { value: 'sm', label: { en: 'Compact', fr: 'Compacte', ar: 'منخفض' } },
  { value: 'md', label: { en: 'Normal', fr: 'Normale', ar: 'عادي' } },
  { value: 'full', label: { en: 'Whole screen', fr: 'Tout l’écran', ar: 'كامل الشاشة' } },
];
export const OVERLAY_OPTIONS: Option[] = [
  { value: 'none', label: { en: 'None', fr: 'Aucun', ar: 'بدون' } },
  { value: 'light', label: { en: 'Light', fr: 'Léger', ar: 'خفيف' } },
  { value: 'strong', label: { en: 'Strong', fr: 'Marqué', ar: 'قوي' } },
];
export const OVERLAY_HELP: Label = {
  en: 'Darkens the picture behind the text, so it stays readable.',
  fr: 'Assombrit l’image derrière le texte, pour qu’il reste lisible.',
  ar: 'يعتّم الصورة خلف النص ليبقى مقروءا.',
};

/** Buttons under a text: the first one is the main one. */
export const buttonList = (part?: Label): Field =>
  f.list(
    'buttons',
    { en: 'Buttons', fr: 'Boutons', ar: 'أزرار' },
    [
      f.text('label', { en: 'Text', fr: 'Texte', ar: 'نص' }, { half: true }),
      f.text('href', { en: 'Link', fr: 'Lien', ar: 'الرابط' }, { half: true, localized: false }),
    ],
    { itemLabel: 'label', itemName: { en: 'button', fr: 'bouton', ar: 'زر' }, ...(part ? { part } : {}) },
  );

const columns = (...values: string[]): Field =>
  f.select(
    'columns',
    { en: 'Per row', fr: 'Par ligne', ar: 'في كل صف' },
    values.map((v) => ({ value: v, label: v })),
    {
      half: true,
      help: {
        en: 'On a large screen. Fewer on a phone.',
        fr: 'Sur un grand écran. Moins sur un téléphone.',
        ar: 'على شاشة كبيرة. أقل على الهاتف.',
      },
    },
  );

const LAYOUT = { en: 'Layout', fr: 'Disposition', ar: 'التخطيط' };
const GRID: Option = { value: 'grid', label: { en: 'Grid', fr: 'Grille', ar: 'شبكة' } };
const CAROUSEL: Option = {
  value: 'carousel',
  label: { en: 'One row that scrolls', fr: 'Une ligne qui défile', ar: 'صف واحد قابل للتمرير' },
};

const noImage = () => ({ src: '', alt: '' });

export const SECTION_CATEGORIES: Option[] = [
  {
    value: 'hero',
    label: { en: 'Hero and banner', fr: 'Bandeau et appel à l’action', ar: 'الواجهة والدعوة إلى الإجراء' },
  },
  { value: 'gallery', label: { en: 'Gallery and cards', fr: 'Galerie et cartes', ar: 'معرض الصور والبطاقات' } },
  {
    value: 'faq',
    label: { en: 'Questions and testimonials', fr: 'Questions et témoignages', ar: 'الأسئلة والشهادات' },
  },
  {
    value: 'figures',
    label: { en: 'Figures, logos and map', fr: 'Chiffres, logos et carte', ar: 'الأرقام والشعارات والخريطة' },
  },
];

export const SECTION_BLOCKS: BlockDef[] = [
  /* ---------- hero and banner */
  {
    type: 'hero',
    label: { en: 'Hero', fr: 'Grand bandeau', ar: 'واجهة رئيسية' },
    description: {
      en: 'A title over a large image or a video, with buttons.',
      fr: 'Un titre sur une grande image ou une vidéo, avec des boutons.',
      ar: 'عنوان فوق صورة كبيرة أو فيديو، مع أزرار.',
    },
    category: 'hero',
    icon: 'Slideshow',
    fields: [
      f.text('eyebrow', { en: 'Eyebrow', fr: 'Surtitre', ar: 'العنوان التمهيدي' }, { part: PARTS.content }),
      f.textarea('title', { en: 'Title', fr: 'Titre', ar: 'العنوان' }, { part: PARTS.content }),
      f.textarea('lead', { en: 'Introduction', fr: 'Introduction', ar: 'مقدمة' }, { part: PARTS.content }),
      buttonList(PARTS.content),
      f.image('image', { en: 'Image', fr: 'Image', ar: 'صورة' }, { part: PARTS.media }),
      f.video(
        'video',
        { en: 'Video', fr: 'Vidéo', ar: 'فيديو' },
        {
          part: PARTS.media,
          help: {
            en: 'Shown in place of the image, which stays as its still picture.',
            fr: 'Affichée à la place de l’image, qui reste son image fixe.',
            ar: 'يظهر مكان الصورة، التي تبقى صورته الثابتة.',
          },
        },
      ),
      f.select(
        'media',
        { en: 'Place of the image or video', fr: 'Place de l’image ou de la vidéo', ar: 'موضع الصورة أو الفيديو' },
        [
          { value: 'background', label: { en: 'Behind the text', fr: 'Derrière le texte', ar: 'خلف النص' } },
          { value: 'end', label: { en: 'After the text', fr: 'Après le texte', ar: 'بعد النص' } },
          { value: 'start', label: { en: 'Before the text', fr: 'Avant le texte', ar: 'قبل النص' } },
        ],
        { part: PARTS.look },
      ),
      { ...ALIGN, part: PARTS.look },
      f.select('height', { en: 'Height', fr: 'Hauteur', ar: 'الارتفاع' }, HEIGHT_OPTIONS, {
        half: true,
        part: PARTS.look,
      }),
      f.select('overlay', { en: 'Dark veil', fr: 'Voile sombre', ar: 'طبقة داكنة' }, OVERLAY_OPTIONS, {
        part: PARTS.look,
        help: OVERLAY_HELP,
      }),
    ],
    defaults: {
      eyebrow: '',
      title: '',
      lead: '',
      buttons: [],
      image: noImage(),
      video: { src: '', poster: '', alt: '', playback: 'auto', loop: true },
      media: 'background',
      align: 'start',
      height: 'md',
      overlay: 'strong',
    },
  },
  {
    type: 'banner',
    label: { en: 'Call to action', fr: 'Appel à l’action', ar: 'دعوة إلى الإجراء' },
    description: {
      en: 'A short message and one or two buttons.',
      fr: 'Un message court et un ou deux boutons.',
      ar: 'رسالة قصيرة وزر أو زران.',
    },
    category: 'hero',
    icon: 'Megaphone',
    fields: [
      f.textarea('title', { en: 'Title', fr: 'Titre', ar: 'العنوان' }),
      f.textarea('text', { en: 'Text', fr: 'Texte', ar: 'نص' }),
      buttonList(),
      f.select(
        'tone',
        { en: 'Colour', fr: 'Couleur', ar: 'اللون' },
        [
          { value: 'accent', label: { en: 'Main colour', fr: 'Couleur principale', ar: 'اللون الأساسي' } },
          { value: 'muted', label: { en: 'Muted', fr: 'Atténuée', ar: 'خافت' } },
          { value: 'inverse', label: { en: 'Dark', fr: 'Sombre', ar: 'داكن' } },
        ],
        { half: true },
      ),
      ALIGN,
    ],
    defaults: { title: '', text: '', buttons: [], tone: 'accent', align: 'center' },
  },

  /* ---------- gallery and cards */
  {
    type: 'gallery',
    label: { en: 'Gallery', fr: 'Galerie', ar: 'معرض صور' },
    description: {
      en: 'Several pictures together, with captions.',
      fr: 'Plusieurs images ensemble, avec des légendes.',
      ar: 'عدة صور معا، مع تعليقات.',
    },
    category: 'gallery',
    icon: 'ImagesSquare',
    fields: [
      f.list(
        'items',
        { en: 'Images', fr: 'Images', ar: 'الصور' },
        [
          f.image('image', { en: 'Image', fr: 'Image', ar: 'صورة' }),
          f.text('caption', { en: 'Caption', fr: 'Légende', ar: 'التعليق' }),
        ],
        { itemLabel: 'caption', itemName: { en: 'image', fr: 'image', ar: 'صورة' } },
      ),
      f.select('layout', LAYOUT, [
        GRID,
        {
          value: 'masonry',
          label: { en: 'Free heights', fr: 'Hauteurs libres', ar: 'ارتفاعات حرة' },
        },
        CAROUSEL,
      ]),
      columns('2', '3', '4'),
      f.bool('zoom', { en: 'Enlarge on click', fr: 'Agrandir au clic', ar: 'تكبير عند النقر' }),
    ],
    defaults: { items: [], layout: 'grid', columns: '3', zoom: true },
  },
  {
    type: 'cards',
    label: { en: 'Cards', fr: 'Cartes', ar: 'بطاقات' },
    description: {
      en: 'Services, products or articles, side by side.',
      fr: 'Des services, des produits ou des articles, côte à côte.',
      ar: 'خدمات أو منتجات أو مقالات جنبا إلى جنب.',
    },
    category: 'gallery',
    icon: 'SquaresFour',
    fields: [
      f.list(
        'items',
        { en: 'Cards', fr: 'Cartes', ar: 'البطاقات' },
        [
          f.text('title', { en: 'Title', fr: 'Titre', ar: 'العنوان' }),
          f.textarea('text', { en: 'Text', fr: 'Texte', ar: 'نص' }),
          f.image('image', { en: 'Image', fr: 'Image', ar: 'صورة' }),
          f.link('link', { en: 'Link', fr: 'Lien', ar: 'الرابط' }),
        ],
        { itemLabel: 'title', itemName: { en: 'card', fr: 'carte', ar: 'بطاقة' } },
      ),
      columns('2', '3', '4'),
    ],
    defaults: { items: [], columns: '3' },
  },

  /* ---------- questions and testimonials */
  {
    type: 'faq',
    label: { en: 'Questions and answers', fr: 'Questions fréquentes', ar: 'الأسئلة الشائعة' },
    description: {
      en: 'Questions that open on their answer.',
      fr: 'Des questions qui s’ouvrent sur leur réponse.',
      ar: 'أسئلة تنفتح على أجوبتها.',
    },
    category: 'faq',
    icon: 'Question',
    fields: [
      f.list(
        'items',
        { en: 'Questions', fr: 'Questions', ar: 'الأسئلة' },
        [
          f.text('question', { en: 'Question', fr: 'Question', ar: 'السؤال' }),
          f.rich('answer', { en: 'Answer', fr: 'Réponse', ar: 'الجواب' }),
        ],
        { itemLabel: 'question', itemName: { en: 'question', fr: 'question', ar: 'سؤال' } },
      ),
      f.bool('firstOpen', {
        en: 'First answer open',
        fr: 'Première réponse ouverte',
        ar: 'الجواب الأول مفتوح',
      }),
    ],
    defaults: { items: [], firstOpen: false },
  },
  {
    type: 'testimonials',
    label: { en: 'Testimonials', fr: 'Témoignages', ar: 'شهادات' },
    description: {
      en: 'What clients say, with their name and photo.',
      fr: 'Ce que disent les clients, avec leur nom et leur photo.',
      ar: 'ما يقوله العملاء، مع أسمائهم وصورهم.',
    },
    category: 'faq',
    icon: 'Quotes',
    fields: [
      f.list(
        'items',
        { en: 'Testimonials', fr: 'Témoignages', ar: 'الشهادات' },
        [
          f.textarea('quote', { en: 'Quote', fr: 'Citation', ar: 'الاقتباس' }),
          f.text('name', { en: 'Name', fr: 'Nom', ar: 'الاسم' }, { half: true }),
          f.text('role', { en: 'Role, company', fr: 'Fonction, entreprise', ar: 'المنصب، الشركة' }, { half: true }),
          f.image('photo', { en: 'Photo', fr: 'Photo', ar: 'صورة شخصية' }),
        ],
        {
          itemLabel: 'name',
          itemName: { en: 'testimonial', fr: 'témoignage', ar: 'شهادة' },
          help: {
            en: 'A name and a photo are personal data: ask the person before publishing.',
            fr: 'Un nom et une photo sont des données personnelles : demandez l’accord de la personne avant de publier.',
            ar: 'الاسم والصورة معطيات شخصية: يرجى طلب موافقة الشخص قبل النشر.',
          },
        },
      ),
      f.select('layout', LAYOUT, [GRID, CAROUSEL], { half: true }),
      columns('1', '2', '3'),
    ],
    defaults: { items: [], layout: 'grid', columns: '3' },
  },

  /* ---------- figures, logos and map */
  {
    type: 'figures',
    label: { en: 'Key figures', fr: 'Chiffres clés', ar: 'أرقام رئيسية' },
    description: {
      en: 'Large numbers and what they count.',
      fr: 'De grands nombres et ce qu’ils comptent.',
      ar: 'أرقام كبيرة وما تعبر عنه.',
    },
    category: 'figures',
    icon: 'ChartBar',
    fields: [
      f.list(
        'items',
        { en: 'Figures', fr: 'Chiffres', ar: 'الأرقام' },
        [
          f.text(
            'value',
            { en: 'Figure', fr: 'Chiffre', ar: 'الرقم' },
            { half: true, help: { en: '1,200, 98%, +15…', fr: '1 200, 98 %, +15…', ar: '1200، ‎98%‎، ‎+15‎…' } },
          ),
          f.text('label', { en: 'What it counts', fr: 'Ce qu’il compte', ar: 'ما يعبر عنه' }, { half: true }),
          f.text('note', { en: 'Detail (optional)', fr: 'Précision (facultatif)', ar: 'توضيح (اختياري)' }),
        ],
        { itemLabel: 'label', itemName: { en: 'figure', fr: 'chiffre', ar: 'رقم' } },
      ),
      columns('2', '3', '4'),
    ],
    defaults: { items: [], columns: '4' },
  },
  {
    type: 'logos',
    label: { en: 'Partner logos', fr: 'Logos de partenaires', ar: 'شعارات الشركاء' },
    description: {
      en: 'Clients, partners or labels, in a row.',
      fr: 'Des clients, des partenaires ou des labels, en ligne.',
      ar: 'عملاء أو شركاء أو شهادات جودة، في صف واحد.',
    },
    category: 'figures',
    icon: 'Handshake',
    fields: [
      f.list(
        'items',
        { en: 'Logos', fr: 'Logos', ar: 'الشعارات' },
        [
          f.image('image', { en: 'Logo', fr: 'Logo', ar: 'الشعار' }),
          f.text('name', { en: 'Name', fr: 'Nom', ar: 'الاسم' }),
          f.text(
            'href',
            { en: 'Link (optional)', fr: 'Lien (facultatif)', ar: 'الرابط (اختياري)' },
            { localized: false },
          ),
        ],
        { itemLabel: 'name', itemName: { en: 'logo', fr: 'logo', ar: 'شعار' } },
      ),
      f.bool('grey', { en: 'In shades of grey', fr: 'En nuances de gris', ar: 'بتدرجات الرمادي' }),
    ],
    defaults: { items: [], grey: true },
  },
  {
    type: 'map',
    label: { en: 'Map and address', fr: 'Carte et adresse', ar: 'الخريطة والعنوان' },
    description: {
      en: 'The address, directions, and a map visitors open themselves.',
      fr: 'L’adresse, l’itinéraire et une carte que le visiteur ouvre lui-même.',
      ar: 'العنوان والاتجاهات وخريطة يفتحها الزائر بنفسه.',
    },
    category: 'figures',
    icon: 'MapPin',
    fields: [
      f.text('title', { en: 'Name of the place', fr: 'Nom du lieu', ar: 'اسم المكان' }),
      f.textarea('address', { en: 'Address', fr: 'Adresse', ar: 'العنوان' }),
      f.textarea('details', {
        en: 'Opening hours, access…',
        fr: 'Horaires, accès…',
        ar: 'أوقات العمل، الوصول…',
      }),
      f.url(
        'directions',
        { en: 'Link to directions', fr: 'Lien vers l’itinéraire', ar: 'رابط الاتجاهات' },
        {
          help: {
            en: 'The “Share” link of Google Maps or OpenStreetMap.',
            fr: 'Le lien « Partager » de Google Maps ou d’OpenStreetMap.',
            ar: 'رابط «مشاركة» من Google Maps أو OpenStreetMap.',
          },
        },
      ),
      f.url(
        'embed',
        { en: 'Map to show (optional)', fr: 'Carte à afficher (facultatif)', ar: 'الخريطة المعروضة (اختياري)' },
        {
          help: {
            en: 'Paste the “Embed a map” code. The map loads only when the visitor asks for it: it sends their IP address to the map’s company (law 09-08).',
            fr: 'Collez le code « Intégrer une carte ». La carte ne se charge qu’à la demande du visiteur : elle transmet son adresse IP à l’éditeur de la carte (loi 09-08).',
            ar: 'الصق رمز «تضمين خريطة». لا تُحمّل الخريطة إلا بطلب من الزائر، لأنها ترسل عنوان IP الخاص به إلى الشركة صاحبة الخريطة (القانون 09-08).',
          },
        },
      ),
      f.image(
        'image',
        { en: 'Picture of the place', fr: 'Image du lieu', ar: 'صورة المكان' },
        {
          help: {
            en: 'Shown before the map, or in place of it.',
            fr: 'Affichée avant la carte, ou à sa place.',
            ar: 'تظهر قبل الخريطة أو مكانها.',
          },
        },
      ),
    ],
    defaults: { title: '', address: '', details: '', directions: '', embed: '', image: noImage() },
  },
];

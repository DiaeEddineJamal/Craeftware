/*
 * Neutral defaults for the page builder. A site replaces any of them through `builder` in its
 * definition: the designer delivers the real block library, colours and templates, and every
 * back-office block must have a matching front-end component (BRIEF §3).
 */
import { f, type Field } from '../fields.js';
import { FORM_FIELD_TYPES } from './forms.js';
import type { BlockDef, ColorOption, LayoutDef, Option, TextStyleConfig } from './types.js';

export const DEFAULT_LAYOUTS: LayoutDef[] = [
  { key: '1', label: { en: 'One column', fr: 'Une colonne' }, cols: [12] },
  { key: '1-1', label: { en: 'Two equal columns', fr: 'Deux colonnes égales' }, cols: [6, 6] },
  { key: '2-1', label: { en: 'Wide + narrow', fr: 'Large + étroite' }, cols: [8, 4] },
  { key: '1-2', label: { en: 'Narrow + wide', fr: 'Étroite + large' }, cols: [4, 8] },
  { key: '1-1-1', label: { en: 'Three columns', fr: 'Trois colonnes' }, cols: [4, 4, 4] },
  { key: '1-1-1-1', label: { en: 'Four columns', fr: 'Quatre colonnes' }, cols: [3, 3, 3, 3] },
];

export const DEFAULT_SECTION_BACKGROUNDS: ColorOption[] = [
  { value: 'default', label: { en: 'Page background', fr: 'Fond de la page' } },
  { value: 'muted', label: { en: 'Muted', fr: 'Atténué' } },
  { value: 'inverse', label: { en: 'Inverse', fr: 'Inversé' } },
];

export const DEFAULT_SECTION_SPACING: Option[] = [
  { value: 'sm', label: { en: 'Compact', fr: 'Compact' } },
  { value: 'md', label: { en: 'Normal', fr: 'Normal' } },
  { value: 'lg', label: { en: 'Airy', fr: 'Aéré' } },
];

export const DEFAULT_HERO_STYLES: Option[] = [
  { value: 'plain', label: { en: 'Plain', fr: 'Simple' } },
  { value: 'image', label: { en: 'Large image', fr: 'Grande image' } },
  { value: 'none', label: { en: 'No header', fr: 'Pas d’en-tête' } },
];

export const DEFAULT_CATEGORIES: Option[] = [
  { value: 'text', label: { en: 'Text', fr: 'Texte' } },
  { value: 'media', label: { en: 'Media', fr: 'Médias' } },
  { value: 'forms', label: { en: 'Forms', fr: 'Formulaires' } },
  { value: 'structure', label: { en: 'Structure', fr: 'Structure' } },
];

/** Text alignment uses logical values so it mirrors in right-to-left languages (BRIEF §5). */
export const DEFAULT_TEXT_STYLE: TextStyleConfig = {
  parts: {
    text: ['font', 'size', 'weight', 'color', 'align', 'italic'],
    heading: ['font', 'weight', 'color', 'italic', 'upper'],
  },
  fonts: [
    { value: '', label: { en: 'Site font', fr: 'Police du site' }, css: '' },
    { value: 'serif', label: { en: 'Serif', fr: 'Serif' }, css: "Georgia,'Times New Roman',serif" },
    { value: 'mono', label: { en: 'Monospace', fr: 'Chasse fixe' }, css: "ui-monospace,'SF Mono',Consolas,monospace" },
  ],
  sizes: [
    { value: 'sm', label: { en: 'Small', fr: 'Petite' } },
    { value: 'md', label: { en: 'Normal', fr: 'Normale' } },
    { value: 'lg', label: { en: 'Large', fr: 'Grande' } },
    { value: 'xl', label: { en: 'Very large', fr: 'Très grande' } },
  ],
  weights: [
    { value: '300', label: { en: 'Light', fr: 'Léger' } },
    { value: '', label: { en: 'Normal', fr: 'Normal' } },
    { value: '500', label: { en: 'Medium', fr: 'Moyen' } },
    { value: '600', label: { en: 'Semibold', fr: 'Semi-gras' } },
    { value: '700', label: { en: 'Bold', fr: 'Gras' } },
  ],
  aligns: [
    { value: '', label: { en: 'Start', fr: 'Début' } },
    { value: 'center', label: { en: 'Center', fr: 'Centré' } },
    { value: 'end', label: { en: 'End', fr: 'Fin' } },
    { value: 'justify', label: { en: 'Justify', fr: 'Justifié' } },
  ],
  colors: [
    { value: '', label: { en: 'Automatic', fr: 'Automatique' }, hex: '' },
    { value: 'ink', label: { en: 'Ink', fr: 'Encre' }, hex: '#111111' },
    { value: 'muted', label: { en: 'Muted', fr: 'Gris' }, hex: '#6B6B6B' },
    { value: 'primary', label: { en: 'Primary', fr: 'Principale' }, hex: '#1F4FD1' },
  ],
};

const ALIGN = f.select(
  'align',
  { en: 'Alignment', fr: 'Alignement' },
  [
    { value: 'start', label: { en: 'Start', fr: 'Début' } },
    { value: 'center', label: { en: 'Center', fr: 'Centré' } },
  ],
  { half: true },
);

const FORM_BLOCK_FIELDS: Field[] = [
  f.text('title', { en: 'Form title', fr: 'Titre du formulaire' }),
  f.textarea('intro', { en: 'Introduction', fr: 'Introduction' }),
  f.list(
    'fields',
    { en: 'Form fields', fr: 'Champs du formulaire' },
    [
      f.text('label', { en: 'Label', fr: 'Intitulé' }, { half: true }),
      f.select('type', { en: 'Field type', fr: 'Type de champ' }, FORM_FIELD_TYPES, { half: true }),
      f.select(
        'width',
        { en: 'Width', fr: 'Largeur' },
        [
          { value: 'half', label: { en: 'Half width', fr: 'Demi-largeur' } },
          { value: 'full', label: { en: 'Full width', fr: 'Pleine largeur' } },
        ],
        { half: true },
      ),
      f.bool('required', { en: 'Required', fr: 'Obligatoire' }, { half: true }),
      f.text('placeholder', { en: 'Placeholder (optional)', fr: 'Texte d’exemple (facultatif)' }),
      f.textarea(
        'options',
        { en: 'Choices (one per line)', fr: 'Choix proposés (un par ligne)' },
        { help: { en: 'For drop-down lists, single and multiple choices.', fr: 'Pour les listes et les choix.' } },
      ),
      f.text('help', { en: 'Help under the field (optional)', fr: 'Aide sous le champ (facultatif)' }),
      f.text(
        'key',
        { en: 'Technical name (optional)', fr: 'Nom technique (facultatif)' },
        {
          localized: false,
          help: {
            en: 'Column name in the submissions export. Default: made from the label.',
            fr: 'Nom de la colonne dans l’export des demandes. Par défaut : tiré de l’intitulé.',
          },
        },
      ),
    ],
    { itemLabel: 'label', itemName: { en: 'field', fr: 'champ' } },
  ),
  f.bool('consent', { en: 'Required consent box', fr: 'Case de consentement obligatoire' }, { half: true }),
  f.text('submitLabel', { en: 'Submit button text', fr: 'Texte du bouton d’envoi' }, { half: true }),
  f.textarea('consentText', { en: 'Consent box text', fr: 'Texte de la case de consentement' }),
  f.link('consentLink', { en: 'Link after the text (e.g. privacy policy)', fr: 'Lien après le texte' }),
  f.text('successTitle', { en: 'Title shown after sending', fr: 'Titre affiché après l’envoi' }),
  f.textarea('successText', { en: 'Message shown after sending', fr: 'Message affiché après l’envoi' }),
  f.text(
    'name',
    { en: 'Form name in the submissions', fr: 'Nom du formulaire dans les demandes' },
    { localized: false },
  ),
];

/** A small, neutral block set. A real site provides its designer's block library instead. */
export const DEFAULT_BLOCKS: BlockDef[] = [
  {
    type: 'heading',
    label: { en: 'Heading', fr: 'Titre' },
    category: 'text',
    icon: 'TextHOne',
    fields: [
      f.text('eyebrow', { en: 'Eyebrow', fr: 'Surtitre' }, { half: true }),
      f.select(
        'level',
        { en: 'Size', fr: 'Taille' },
        [
          { value: 'h2', label: { en: 'Large', fr: 'Grand titre' } },
          { value: 'h3', label: { en: 'Medium', fr: 'Titre moyen' } },
          { value: 'h4', label: { en: 'Small', fr: 'Petit titre' } },
        ],
        { half: true },
      ),
      f.textarea('title', { en: 'Title', fr: 'Titre' }),
      f.textarea('subtitle', { en: 'Subtitle', fr: 'Sous-titre' }),
      ALIGN,
    ],
    defaults: { eyebrow: '', level: 'h2', title: '', subtitle: '', align: 'start' },
  },
  {
    type: 'text',
    label: { en: 'Text', fr: 'Texte' },
    category: 'text',
    icon: 'TextAlignLeft',
    fields: [f.rich('body', { en: 'Text', fr: 'Texte' })],
    defaults: { body: '', size: 'md' },
  },
  {
    type: 'buttons',
    label: { en: 'Buttons', fr: 'Boutons' },
    category: 'text',
    icon: 'CursorClick',
    fields: [
      ALIGN,
      f.list(
        'items',
        { en: 'Buttons', fr: 'Boutons' },
        [
          f.text('label', { en: 'Button text', fr: 'Texte du bouton' }, { half: true }),
          f.text(
            'href',
            { en: 'Link (/page, https://…)', fr: 'Lien (/page, https://…)' },
            { half: true, localized: false },
          ),
        ],
        { itemLabel: 'label', itemName: { en: 'button', fr: 'bouton' } },
      ),
    ],
    defaults: { align: 'start', items: [] },
  },
  {
    type: 'image',
    label: { en: 'Image', fr: 'Image' },
    category: 'media',
    icon: 'Image',
    fields: [
      f.image('image', { en: 'Image', fr: 'Image' }),
      f.text('caption', { en: 'Caption', fr: 'Légende' }, { half: true }),
      f.text(
        'href',
        { en: 'Link on click (optional)', fr: 'Lien au clic (facultatif)' },
        { half: true, localized: false },
      ),
    ],
    defaults: { image: { src: '', alt: '' }, caption: '', href: '' },
  },
  {
    type: 'video',
    label: { en: 'Video', fr: 'Vidéo' },
    category: 'media',
    icon: 'FilmStrip',
    fields: [f.video('video', { en: 'Video', fr: 'Vidéo' }), f.text('caption', { en: 'Caption', fr: 'Légende' })],
    defaults: { video: { src: '', poster: '' }, caption: '' },
  },
  {
    type: 'form',
    label: { en: 'Form', fr: 'Formulaire' },
    description: {
      en: 'Fields, checkboxes and a submit button. Answers land in the submissions.',
      fr: 'Des champs, des cases à cocher et un bouton d’envoi. Les réponses arrivent dans les demandes reçues.',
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
    label: { en: 'Divider', fr: 'Séparateur' },
    category: 'structure',
    icon: 'Minus',
    fields: [
      f.select(
        'style',
        { en: 'Style', fr: 'Style' },
        [
          { value: 'line', label: { en: 'Thin line', fr: 'Ligne fine' } },
          { value: 'space', label: { en: 'Empty space', fr: 'Espace vide' } },
        ],
        { half: true },
      ),
      f.select('size', { en: 'Spacing', fr: 'Espacement' }, DEFAULT_SECTION_SPACING, { half: true }),
    ],
    defaults: { style: 'line', size: 'md' },
  },
];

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

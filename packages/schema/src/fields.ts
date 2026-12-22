/*
 * The field model. Everything editable on a site is described as Fields: the API validates and
 * localizes content with them, the back office builds its forms from them, and the front end
 * renders typed content from them.
 *
 * Lifted from Legacy's `@legacy/cms` (types.ts). New: `localized`, and labels that can be translated.
 */

/** A UI label: one string, or one string per language of the back office (`{ fr, en }`). */
export type Label = string | Readonly<Record<string, string>>;

/** The text of a label in one language, falling back to `fallback`, then to any language it has. */
export function labelText(label: Label | undefined, locale: string, fallback = 'en'): string {
  if (label == null) return '';
  if (typeof label === 'string') return label;
  return label[locale] ?? label[fallback] ?? Object.values(label)[0] ?? '';
}

export type ImageValue = { src: string; alt?: string; position?: string };
/** A video is either an uploaded file (mp4/webm) or a YouTube / Vimeo link (`videoSource` tells which). */
export type VideoValue = {
  src: string;
  /** The picture shown before it plays, and instead of it when a visitor asks for less motion. */
  poster?: string;
  /** What the video shows, for people who can't see it. */
  alt?: string;
  /**
   * `auto`: plays by itself, without sound, unless the visitor prefers reduced motion. `click`: waits
   * for the visitor, with sound. Nothing: the site decides, `click` unless its design says otherwise.
   */
  playback?: 'auto' | 'click';
  /** Starts again at its end. */
  loop?: boolean;
};
export type LinkValue = { label: string; href: string };

export type FieldBase = {
  name: string;
  label: Label;
  help?: Label;
  /** Half-width in the back-office form grid. */
  half?: boolean;
  /**
   * Store one value per language (`{ fr, en, ar }`). When omitted, the site's `localizeByDefault`
   * decides for text, textarea and richtext fields; other types are shared across languages.
   */
  localized?: boolean;
  /**
   * The part of the form it belongs to ("Appearance"), for long forms: fields that follow each other
   * with the same part are shown under that title. Only changes the form, never the data.
   */
  part?: Label;
};

export type SelectOption = { value: string; label: Label };

export type ScalarFieldType = 'text' | 'textarea' | 'richtext' | 'url' | 'date' | 'color' | 'number' | 'boolean';

export type Field =
  | (FieldBase & { type: ScalarFieldType })
  | (FieldBase & { type: 'image' })
  | (FieldBase & { type: 'video' })
  | (FieldBase & { type: 'link' })
  | (FieldBase & { type: 'select'; options: SelectOption[] })
  | (FieldBase & { type: 'group'; fields: Field[] })
  | (FieldBase & { type: 'list'; fields: Field[]; itemLabel?: string; itemName?: Label })
  | (FieldBase & { type: 'reference'; collection: string; multiple?: boolean });

export type FieldType = Field['type'];

export const FIELD_TYPES: readonly FieldType[] = [
  'text',
  'textarea',
  'richtext',
  'url',
  'date',
  'color',
  'number',
  'boolean',
  'image',
  'video',
  'link',
  'select',
  'group',
  'list',
  'reference',
];

/** Field types the site-wide `localizeByDefault` option applies to. */
export const TEXT_FIELD_TYPES: ReadonlySet<FieldType> = new Set(['text', 'textarea', 'richtext']);

type Opts = Partial<Omit<FieldBase, 'name' | 'label'>>;

/* ---------- helpers to write schemas tersely ---------- */
export const f = {
  text: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'text', name, label, ...o }),
  textarea: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'textarea', name, label, ...o }),
  rich: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'richtext', name, label, ...o }),
  url: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'url', name, label, ...o }),
  date: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'date', name, label, ...o }),
  color: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'color', name, label, ...o }),
  number: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'number', name, label, ...o }),
  bool: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'boolean', name, label, ...o }),
  image: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'image', name, label, ...o }),
  video: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'video', name, label, ...o }),
  link: (name: string, label: Label, o: Opts = {}): Field => ({ type: 'link', name, label, ...o }),
  select: (name: string, label: Label, options: (string | SelectOption)[], o: Opts = {}): Field => ({
    type: 'select',
    name,
    label,
    ...o,
    options: options.map((x) => (typeof x === 'string' ? { value: x, label: x } : x)),
  }),
  group: (name: string, label: Label, fields: Field[], o: Opts = {}): Field => ({
    type: 'group',
    name,
    label,
    fields,
    ...o,
  }),
  list: (
    name: string,
    label: Label,
    fields: Field[],
    o: Opts & { itemLabel?: string; itemName?: Label } = {},
  ): Field => ({
    type: 'list',
    name,
    label,
    fields,
    ...o,
  }),
  ref: (name: string, label: Label, collection: string, o: Opts & { multiple?: boolean } = {}): Field => ({
    type: 'reference',
    name,
    label,
    collection,
    ...o,
  }),
};

/** Every page section gets a visibility switch in the back office, stored under this key. */
export const VISIBLE_KEY = '_hidden';

/** A field name: starts with a letter, then letters, digits or underscores. */
export const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** `{ name: label }` for a list of fields, e.g. for the activity log. */
export const fieldLabels = (fields: Field[], locale = 'en'): Record<string, string> =>
  Object.fromEntries(fields.map((x) => [x.name, labelText(x.label, locale)]));

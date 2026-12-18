/*
 * Content sanitising, lifted from Legacy's sanitize.ts: every document saved from the back office goes
 * through `cleanContent` before it is stored, because the site and the back office render rich
 * text as raw HTML.
 *
 * - A string containing markup is reduced to an allowlist of tags and attributes matching what
 *   the rich-text editor (Tiptap) produces. Scripts, event handlers, iframes, forms and
 *   javascript: links are removed.
 * - Plain strings (no `<tag`) are left untouched.
 * - Colours in a `theme` object must be hex values: they are written into a <style> tag.
 * New: `dir` is allowed on block elements, and text-align accepts start / end, for Arabic content.
 */
import sanitizeHtml from 'sanitize-html';

const CSS_LEN = /^-?[\d.]+(px|em|rem|%)?$/;
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'p',
    'br',
    'hr',
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'sup',
    'sub',
    'small',
    'span',
    'code',
    'pre',
    'mark',
    'h2',
    'h3',
    'h4',
    'h5',
    'ul',
    'ol',
    'li',
    'blockquote',
    'a',
    'img',
    'figure',
    'figcaption',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
    'caption',
    'dl',
    'dt',
    'dd',
  ],
  allowedAttributes: {
    '*': ['class', 'style', 'title', 'dir', 'lang'],
    a: ['href', 'target', 'rel'],
    img: ['src', 'alt', 'width', 'height', 'loading'],
    th: ['colspan', 'rowspan', 'scope'],
    td: ['colspan', 'rowspan'],
    ol: ['start', 'type'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['http', 'https'] },
  allowProtocolRelative: false,
  allowedStyles: {
    '*': {
      'font-size': [CSS_LEN],
      'font-style': [/^(normal|italic)$/],
      'font-weight': [/^(normal|bold|[1-9]00)$/],
      // rgb(…) is how browsers write colours typed in the live editor
      color: [
        /^(#[0-9a-f]{3,8}|var\(--[\w-]+\)|[a-z]+|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[\d.]+\s*)?\))$/i,
      ],
      'text-align': [/^(left|right|center|justify|start|end)$/],
      'text-decoration': [/^(none|underline|line-through)$/],
    },
  },
  transformTags: {
    // links opening a new tab must not get a handle on the opener
    a: (tagName, attribs) =>
      attribs.target === '_blank'
        ? { tagName, attribs: { ...attribs, rel: 'noopener noreferrer' } }
        : { tagName, attribs },
  },
};

const HAS_MARKUP = /<[a-z!/?]/i;

export const cleanHtml = (html: string) => (HAS_MARKUP.test(html) ? sanitizeHtml(html, OPTIONS) : html);

/** Sanitise every string of a JSON document (objects and arrays, any depth). */
export function cleanContent<T>(value: T): T {
  if (typeof value === 'string') return cleanHtml(value) as T;
  if (Array.isArray(value)) return value.map(cleanContent) as T;
  if (value && typeof value === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(value)) out[k] = cleanContent(v);
    return out;
  }
  return value;
}

const HEX = /^#[0-9a-f]{3,8}$/i;

/** Drop `theme` colours that are not hex values (the site falls back to its design colour). */
export function cleanTheme<T>(data: T): T {
  const d: any = data;
  if (!d || typeof d !== 'object' || !d.theme || typeof d.theme !== 'object') return data;
  const theme = Object.fromEntries(
    Object.entries(d.theme)
      .filter(([, v]) => typeof v === 'string' && HEX.test(v.trim()))
      .map(([k, v]) => [k, (v as string).trim()]),
  );
  return { ...d, theme };
}

/** Clean a settings document. Any settings document may carry a `theme` of colours. */
export const cleanSettings = (data: any) => cleanContent(cleanTheme(data));

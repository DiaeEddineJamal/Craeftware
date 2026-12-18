import type { Field } from './fields.js';

const stripTags = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

/**
 * The readable text of content, for search and the activity log: the values of its text,
 * textarea and rich-text fields (recursively, through groups and lists), tags removed.
 * Pass content already resolved to one language.
 *
 * Legacy walked every string and skipped a hard-coded list of keys (`src`, `href`, `variant`…);
 * walking the field schema needs no list.
 */
export function plainText(fields: readonly Field[], data: any): string {
  const out: string[] = [];
  const walk = (fs: readonly Field[], d: any) => {
    if (!d || typeof d !== 'object') return;
    for (const field of fs) {
      const v = d[field.name];
      if (field.type === 'text' || field.type === 'textarea' || field.type === 'richtext') {
        if (typeof v === 'string') out.push(stripTags(v));
      } else if (field.type === 'link') {
        if (typeof v?.label === 'string') out.push(v.label);
      } else if (field.type === 'group') walk(field.fields, v);
      else if (field.type === 'list' && Array.isArray(v)) v.forEach((item) => walk(field.fields, item));
    }
  };
  walk(fields, data);
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/** Lower-case, accents removed, for accent-insensitive search ('Événement' matches 'evenement'). */
export const searchNorm = (s: string) =>
  String(s ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/\u0640/g, '')
    .toLowerCase();

/*
 * What is translated: a document read in two languages, and the texts one of them lacks.
 *
 * A missing translation never shows an empty block on the site (locales.ts falls back to the
 * default language), so nobody would notice it there: the back office says it instead.
 */
import { VISIBLE_KEY, type Field } from './fields.js';
import { isEmptyValue, isLocalizedField, type LocaleContext } from './locales.js';

type Ctx = Pick<LocaleContext, 'localizeByDefault'>;
const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The translated texts of a document read in one language (`fieldsForLocale`), by where they are:
 * `hero.title`, `slides.0.text`. A section hidden from the site is left out with all it holds.
 */
export function translatedTexts(fields: readonly Field[], data: any, ctx: Ctx, at = ''): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (!isObject(data) || data[VISIBLE_KEY]) return out;
  for (const field of fields) {
    const v = data[field.name];
    const path = `${at}${field.name}`;
    const add = (inner: Map<string, unknown>) => inner.forEach((x, k) => out.set(k, x));
    if (field.type === 'group') add(translatedTexts(field.fields, v, ctx, `${path}.`));
    else if (field.type === 'list') {
      if (Array.isArray(v)) v.forEach((item, i) => add(translatedTexts(field.fields, item, ctx, `${path}.${i}.`)));
    } else if (isLocalizedField(field, ctx)) {
      const text = field.type === 'link' ? (isObject(v) ? v.label : undefined) : v;
      if (!isEmptyValue(text)) out.set(path, text);
    }
  }
  return out;
}

/** Where `source` (the default language) has a text and `target` has none, in the order of the form. */
export function untranslated(fields: readonly Field[], source: any, target: any, ctx: Ctx): string[] {
  const has = translatedTexts(fields, target, ctx);
  return [...translatedTexts(fields, source, ctx).keys()].filter((path) => !has.has(path));
}

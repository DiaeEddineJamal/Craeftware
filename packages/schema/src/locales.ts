/*
 * Languages (BRIEF §5).
 *
 * A localized field stores one value per language inline: `{ fr: '…', en: '…', ar: '…' }`
 * (DECISIONS.md D5). A plain value where a localized one is expected is read as the default
 * language, so switching a field to `localized` later needs no data migration.
 *
 * Public reads resolve to one language. A missing translation falls back to the default language,
 * then to any language that has a value, so a half-translated site never shows an empty block.
 */
import { TEXT_FIELD_TYPES, type Field } from './fields.js';

export type Direction = 'ltr' | 'rtl';
export type Locale = { code: string; label: string; dir: Direction };

/** `fr`, `en`, `ar`, `pt-BR`… */
export const LOCALE_CODE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

/** What the resolve and normalize functions need to know about a site's languages. */
export type LocaleContext = {
  /** Codes in the site's order; the first is not necessarily the default. */
  locales: readonly string[];
  defaultLocale: string;
  /** Site-wide default for text, textarea and richtext fields. */
  localizeByDefault: boolean;
};

/**
 * Whether a field's value is stored per language. For a link field this means its label (the
 * text of the link): the address is shared, like an image's.
 */
export function isLocalizedField(field: Field, ctx: Pick<LocaleContext, 'localizeByDefault'>): boolean {
  if (field.type === 'group' || field.type === 'list') return false; // their own fields decide
  if (field.type === 'link') return field.localized ?? ctx.localizeByDefault;
  return field.localized ?? (ctx.localizeByDefault && TEXT_FIELD_TYPES.has(field.type));
}

/** Stands for the label of a link field when it is read or stored per language. */
const LINK_LABEL: Field = { type: 'text', name: 'label', label: 'label' };

const isPlainObject = (v: unknown): v is Record<string, any> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/** Whether a stored value is a per-language map (every key is a language of the site). */
export function isLocaleMap(value: unknown, locales: readonly string[]): value is Record<string, any> {
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((k) => locales.includes(k));
}

/**
 * The per-language map of a stored value. A plain value counts as the default language.
 * For text fields any object is a map (a text value is never an object); unknown languages in it are ignored.
 */
export function localeMap(value: unknown, ctx: LocaleContext, field?: Field): Record<string, any> {
  if (isLocaleMap(value, ctx.locales)) return value;
  if (field && TEXT_FIELD_TYPES.has(field.type) && isPlainObject(value)) return value;
  return value === undefined ? {} : { [ctx.defaultLocale]: value };
}

/** Empty for display purposes: nothing, blank text, an empty rich text, an image or link with nothing in it. */
export function isEmptyValue(v: unknown): boolean {
  if (v == null) return true;
  if (typeof v === 'string')
    return (
      v
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .trim() === '' && !/<(img|video|iframe)/i.test(v)
    );
  if (Array.isArray(v)) return v.length === 0;
  if (isPlainObject(v)) {
    if ('src' in v) return !v.src;
    if ('href' in v || 'label' in v) return !v.href && !v.label;
    return Object.keys(v).length === 0;
  }
  return false;
}

/** One language of a stored value: the requested one, else the default, else the first language that has one. */
export function pickLocale(value: unknown, locale: string, ctx: LocaleContext, field?: Field): any {
  const map = localeMap(value, ctx, field);
  const order = [locale, ctx.defaultLocale, ...ctx.locales];
  for (const code of order) if (!isEmptyValue(map[code])) return map[code];
  return map[locale] ?? map[ctx.defaultLocale];
}

/**
 * Content in one language: every localized field of `data` (recursively, through groups and
 * lists) is replaced by its value in `locale`, with fallback. Other values are returned as is.
 */
export function resolveFields(fields: readonly Field[], data: any, locale: string, ctx: LocaleContext): any {
  if (!isPlainObject(data)) return data;
  const out: Record<string, any> = { ...data };
  for (const field of fields) {
    if (!(field.name in data)) continue;
    const v = data[field.name];
    if (field.type === 'group') out[field.name] = resolveFields(field.fields, v, locale, ctx);
    else if (field.type === 'list')
      out[field.name] = Array.isArray(v) ? v.map((item) => resolveFields(field.fields, item, locale, ctx)) : v;
    else if (field.type === 'link') {
      if (isLocalizedField(field, ctx) && isPlainObject(v))
        out[field.name] = { ...v, label: pickLocale(v.label, locale, ctx, LINK_LABEL) ?? '' };
    } else if (isLocalizedField(field, ctx)) out[field.name] = pickLocale(v, locale, ctx, field);
  }
  return out;
}

const onlySiteLocales = (map: Record<string, any>, ctx: LocaleContext) =>
  Object.fromEntries(ctx.locales.filter((c) => c in map).map((c) => [c, map[c]]));

/**
 * Content ready to store: every localized field becomes a per-language map limited to the site's
 * languages (a plain value goes under the default language). Other values are returned as is.
 */
export function normalizeFields(fields: readonly Field[], data: any, ctx: LocaleContext): any {
  if (!isPlainObject(data)) return data;
  const out: Record<string, any> = { ...data };
  for (const field of fields) {
    if (!(field.name in data)) continue;
    const v = data[field.name];
    if (field.type === 'group') out[field.name] = normalizeFields(field.fields, v, ctx);
    else if (field.type === 'list')
      out[field.name] = Array.isArray(v) ? v.map((item) => normalizeFields(field.fields, item, ctx)) : v;
    else if (field.type === 'link') {
      if (isLocalizedField(field, ctx) && isPlainObject(v) && v.label !== undefined)
        out[field.name] = { ...v, label: onlySiteLocales(localeMap(v.label, ctx, LINK_LABEL), ctx) };
    } else if (isLocalizedField(field, ctx)) out[field.name] = onlySiteLocales(localeMap(v, ctx, field), ctx);
  }
  return out;
}

/**
 * Content for an editor working in one language (DECISIONS.md D17): every localized field holds that
 * language's own value, with **no fallback**, so an untranslated field shows empty instead of the
 * default language's text (which would then be saved as the translation).
 */
export function fieldsForLocale(fields: readonly Field[], data: any, locale: string, ctx: LocaleContext): any {
  if (!isPlainObject(data)) return data;
  const out: Record<string, any> = { ...data };
  for (const field of fields) {
    if (!(field.name in data)) continue;
    const v = data[field.name];
    if (field.type === 'group') out[field.name] = fieldsForLocale(field.fields, v, locale, ctx);
    else if (field.type === 'list')
      out[field.name] = Array.isArray(v) ? v.map((item) => fieldsForLocale(field.fields, item, locale, ctx)) : v;
    else if (field.type === 'link') {
      if (isLocalizedField(field, ctx) && isPlainObject(v))
        out[field.name] = { ...v, label: localeMap(v.label, ctx, LINK_LABEL)[locale] ?? '' };
    } else if (isLocalizedField(field, ctx)) {
      const one = localeMap(v, ctx, field)[locale];
      out[field.name] = one ?? (TEXT_FIELD_TYPES.has(field.type) ? '' : null);
    }
  }
  return out;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Content sent by an editor working in one language, merged into the stored content (D17): a plain
 * value of a localized field goes under `locale` and the field's other languages are kept. A full
 * per-language map is taken as it is.
 *
 * List items have no identity, so each incoming item is matched to the stored item that looks the
 * same in this language (an untouched item keeps its translations when others are added, removed or
 * moved); an edited item is matched by position when the list kept its length, else it starts with
 * this language only.
 */
export function mergeLocale(
  fields: readonly Field[],
  incoming: any,
  stored: any,
  locale: string,
  ctx: LocaleContext,
): any {
  if (!isPlainObject(incoming)) return incoming;
  const before = isPlainObject(stored) ? stored : {};
  const out: Record<string, any> = { ...incoming };
  for (const field of fields) {
    if (!(field.name in incoming)) continue;
    const v = incoming[field.name];
    const old = before[field.name];
    if (field.type === 'group') out[field.name] = mergeLocale(field.fields, v, old, locale, ctx);
    else if (field.type === 'list') {
      if (!Array.isArray(v)) continue;
      const pool: any[] = Array.isArray(old) ? [...old] : [];
      const used = new Set<number>();
      const matches = v.map((item) => {
        const i = pool.findIndex(
          (s, j) => !used.has(j) && sameJson(fieldsForLocale(field.fields, s, locale, ctx), item),
        );
        if (i >= 0) used.add(i);
        return i;
      });
      const sameLength = pool.length === v.length;
      out[field.name] = v.map((item, k) => {
        let i = matches[k]!;
        if (i < 0 && sameLength && !used.has(k)) i = k;
        return mergeLocale(field.fields, item, i >= 0 ? pool[i] : undefined, locale, ctx);
      });
    } else if (field.type === 'link') {
      if (
        isLocalizedField(field, ctx) &&
        isPlainObject(v) &&
        v.label !== undefined &&
        !isLocaleMap(v.label, ctx.locales)
      )
        out[field.name] = {
          ...v,
          label: { ...localeMap(isPlainObject(old) ? old.label : undefined, ctx, LINK_LABEL), [locale]: v.label },
        };
    } else if (isLocalizedField(field, ctx) && !isLocaleMap(v, ctx.locales))
      out[field.name] = { ...localeMap(old, ctx, field), [locale]: v };
  }
  return out;
}

/**
 * The best language for a request: an explicit `?locale=` wins, then the `Accept-Language`
 * header (by quality), then the default. Region variants match their base language (`fr-MA` → `fr`).
 */
export function negotiateLocale(
  requested: string | undefined | null,
  acceptLanguage: string | undefined | null,
  ctx: Pick<LocaleContext, 'locales' | 'defaultLocale'>,
): string {
  const match = (tag: string): string | undefined => {
    const t = tag.trim().toLowerCase();
    if (!t) return undefined;
    return (
      ctx.locales.find((c) => c.toLowerCase() === t) ?? ctx.locales.find((c) => c.toLowerCase() === t.split('-')[0])
    );
  };
  if (requested) {
    const m = match(requested);
    if (m) return m;
  }
  if (acceptLanguage) {
    const tags = acceptLanguage
      .split(',')
      .map((part, i) => {
        const [tag, ...params] = part.split(';');
        const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
        return { tag: tag ?? '', q: q ? Number(q.slice(2)) || 0 : 1, i };
      })
      .filter((x) => x.q > 0)
      .sort((a, b) => b.q - a.q || a.i - b.i);
    for (const { tag } of tags) {
      const m = match(tag);
      if (m) return m;
    }
  }
  return ctx.defaultLocale;
}

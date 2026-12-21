/*
 * Reading and writing content documents (lifted from the helpers at the top of Legacy's server.ts).
 * Saved content is merged over the site definition's defaults, so new fields always have a value.
 */
import {
  cleanAddresses,
  fieldsForLocale,
  mergeLocale,
  normalizeFields,
  pickLocale,
  resolveFields,
  slugify,
  withDefaults,
  type CollectionDef,
  type Field,
  type Site,
} from '@frescokit/schema';
import type { Db } from './db.js';
import { cleanContent, cleanSettings } from './security/sanitize.js';

export type ContentStore = ReturnType<typeof contentStore>;

export function contentStore(site: Site, db: Db) {
  const ctx = site.localeContext;

  async function readSettings(key: string) {
    const def = site.settingsDef(key);
    const row = await db.one<{ data: any }>('SELECT data FROM settings WHERE key = $1', [key]);
    return def ? withDefaults(def.defaults, row?.data) : (row?.data ?? {});
  }

  async function readPage(slug: string) {
    const def = site.page(slug);
    const row = await db.one<{ data: any; seo: any; updated_at: string }>(
      'SELECT data, seo, updated_at FROM pages WHERE slug = $1',
      [slug],
    );
    return {
      data: def ? withDefaults(def.defaults, row?.data) : (row?.data ?? {}),
      seo: row?.seo ?? {},
      updatedAt: row?.updated_at ?? null,
    };
  }

  async function saveRevision(kind: string, ref: string, data: unknown, by?: string) {
    await db.q('INSERT INTO revisions (kind, ref, data, created_by) VALUES ($1, $2, $3, $4)', [
      kind,
      ref,
      JSON.stringify(data),
      by ?? null,
    ]);
    // keep the 30 most recent revisions per document
    await db.q(
      `DELETE FROM revisions WHERE kind = $1 AND ref = $2 AND id NOT IN (
         SELECT id FROM revisions WHERE kind = $1 AND ref = $2 ORDER BY created_at DESC LIMIT 30)`,
      [kind, ref],
    );
  }

  /** Content as stored: localized fields become per-language maps, rich text is sanitised. */
  const prepare = (fields: readonly Field[], data: any) => cleanContent(normalizeFields(fields, data ?? {}, ctx));
  const prepareSettings = (fields: readonly Field[], data: any) =>
    cleanSettings(normalizeFields(fields, data ?? {}, ctx));

  /** Content in one language, for the public site: an unsafe address stored before is left out. */
  const resolve = (fields: readonly Field[], data: any, locale: string) =>
    cleanAddresses(fields, resolveFields(fields, data, locale, ctx));

  /** Content for an editor working in one language, and that editor's changes merged back (D17). */
  const forLocale = (fields: readonly Field[], data: any, locale: string | undefined) =>
    locale ? fieldsForLocale(fields, data, locale, ctx) : data;
  const merge = (fields: readonly Field[], incoming: any, stored: any, locale: string | undefined) =>
    locale ? mergeLocale(fields, incoming ?? {}, stored, locale, ctx) : incoming;

  /** A collection entry as the API returns it; with `locale`, its fields in that language only. */
  const entryOut = (r: any, def?: CollectionDef, locale?: string) => ({
    ...(def ? forLocale(def.fields, r.data, locale) : r.data),
    id: r.id,
    slug: r.slug ?? r.data?.slug,
    _published: r.published,
    _sort: r.sort,
    _updatedAt: r.updated_at,
  });

  /** The title of an entry in the default language, as plain text. */
  const entryTitle = (def: CollectionDef | undefined, data: any): string => {
    const v = data?.[def?.titleField ?? 'title'];
    const s = pickLocale(v, site.defaultLocale, ctx);
    return typeof s === 'string' ? s : '';
  };

  /**
   * The slug of an entry, for collections that have a `slug` field: the one given, else one made
   * from the default-language title. Empty when nothing is left (the caller falls back to the ID).
   */
  const entrySlug = (def: CollectionDef, data: any): string | null => {
    if (!def.fields.some((x) => x.name === 'slug')) return null;
    const given = typeof data.slug === 'string' ? data.slug : '';
    return slugify(given || entryTitle(def, data)) || '';
  };

  return {
    readSettings,
    readPage,
    saveRevision,
    prepare,
    prepareSettings,
    resolve,
    forLocale,
    merge,
    entryOut,
    entryTitle,
    entrySlug,
  };
}

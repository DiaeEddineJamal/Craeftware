/*
 * Reading and writing content documents (lifted from the helpers at the top of Legacy's server.ts).
 * Saved content is merged over the site definition's defaults, so new fields always have a value.
 * `read…` gives what is online, `work…` what is being worked on (drafts.ts).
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
} from '@craeftware/schema';
import type { Db } from './db.js';
import { fingerprint, statusOf } from './drafts.js';
import { cleanContent, cleanSettings } from './security/sanitize.js';

export type ContentStore = ReturnType<typeof contentStore>;

export function contentStore(site: Site, db: Db) {
  const ctx = site.localeContext;

  /** A settings group as it is online. */
  async function readSettings(key: string) {
    const row = await db.one<{ data: any }>('SELECT data FROM settings WHERE key = $1', [key]);
    return settingsData(key, row?.data);
  }
  const settingsData = (key: string, data: any) => {
    const def = site.settingsDef(key);
    return def ? withDefaults(def.defaults, data) : (data ?? {});
  };
  /** The group being worked on: its draft, or what is online when there is none. */
  async function workSettings(key: string) {
    const row = await db.one<any>('SELECT * FROM settings WHERE key = $1', [key]);
    return { row, data: settingsData(key, row?.draft ?? row?.data) };
  }

  const pageData = (slug: string, data: any) => {
    const def = site.page(slug);
    return def ? withDefaults(def.defaults, data) : (data ?? {});
  };
  /** A page as it is online. */
  async function readPage(slug: string) {
    const row = await db.one<any>('SELECT data, seo, published_at FROM pages WHERE slug = $1', [slug]);
    return { data: pageData(slug, row?.data), seo: row?.seo ?? {}, updatedAt: row?.published_at ?? null };
  }
  /** The page being worked on: its draft, or what is online when there is none. */
  async function workPage(slug: string) {
    const row = await db.one<any>('SELECT * FROM pages WHERE slug = $1', [slug]);
    const from = row?.draft ?? row;
    return { row, data: pageData(slug, from?.data), seo: from?.seo ?? {} };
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

  /**
   * A collection entry as the back office gets it: its draft, or what is online when there is none;
   * with `locale`, its fields in that language only. `_slug` is the address online, `_base` what
   * an editor sends back to be warned of someone else's change (drafts.ts).
   */
  const entryOut = (r: any, def?: CollectionDef, locale?: string) => {
    const data = r.draft ?? r.data;
    const status = statusOf(r);
    return {
      ...(def ? forLocale(def.fields, data, locale) : data),
      id: r.id,
      slug: r.draft ? (data.slug ?? r.slug) : (r.slug ?? data?.slug),
      _published: r.published,
      _sort: r.sort,
      _updatedAt: status.updatedAt,
      _status: status,
      _slug: r.published ? (r.slug ?? r.data?.slug) : null,
      _base: fingerprint(entryView(r, def, locale)),
    };
  };
  /** What an editor sees of an entry: what its fingerprint is taken from. */
  const entryView = (r: any, def?: CollectionDef, locale?: string) =>
    def ? forLocale(def.fields, r.draft ?? r.data, locale) : (r.draft ?? r.data);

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
    settingsData,
    workSettings,
    readPage,
    pageData,
    workPage,
    prepare,
    prepareSettings,
    resolve,
    forLocale,
    merge,
    entryOut,
    entryView,
    entryTitle,
    entrySlug,
  };
}

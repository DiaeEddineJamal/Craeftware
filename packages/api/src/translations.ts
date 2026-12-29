/*
 * Where each translation stands: complete, with texts missing, or older than the default language.
 *
 * - Missing: the default language has a text there and this one has none (schema's translations.ts).
 * - Older: the default language's text changed after this one's did. It is read from the versions
 *   (drafts.ts), comparing the texts themselves, so it holds for what a Spring Boot module saved
 *   (it writes the same versions), and a new picture or a new order never makes a translation old.
 *   Thirty versions are kept: a change older than all of them no longer counts.
 * - A typing mistake corrected in the default language makes the others older too, so an editor can
 *   say a translation still fits (`translation_checks`): it is then compared from there on.
 *
 * It is read from what is being worked on, drafts included: it is for editors, not for visitors.
 */
import { translatedTexts, type CPSection, type Field, type Site } from '@craeftware/schema';
import type { ContentStore } from './content.js';
import type { Db } from './db.js';
import { canonical, same } from './drafts.js';

export type TranslationKind = 'page' | 'entry' | 'settings' | 'custom-page';
/** One language of a document: where a text is missing, and where one is older than the default language's. */
export type LanguageState = { missing: string[]; outdated: string[] };
export type TranslationItem = {
  kind: TranslationKind;
  /** A page's slug, an entry's ID, a settings key, a built page's translation group. */
  ref: string;
  collection?: string;
  title: string;
  /** A built page's versions, by language: the ID each is edited at. */
  ids?: Record<string, number>;
  /** Every language but the default one. */
  languages: Record<string, LanguageState>;
  /** The last version it was worked out from, to send back with "still fits". */
  version: number;
};

/** The path that stands for a page's added blocks, or for a whole built page. */
export const BLOCKS_PATH = '_blocks';
export const PAGE_PATH = '_page';

type Version = { id: number; data: any; seo: any };
type Doc = {
  kind: 'page' | 'entry' | 'settings';
  ref: string;
  title: string;
  collection?: string;
  data: any;
  seo?: any;
};

export function translationStore(site: Site, db: Db, store: ContentStore) {
  const ctx = site.localeContext;
  const others = site.locales.map((l) => l.code).filter((c) => c !== site.defaultLocale);
  const seoFields = site.builder.seoFields;

  /** The texts of a document in one language, its SEO under `__seo.`. */
  const texts = (fields: readonly Field[], v: { data: any; seo?: any }, locale: string) => {
    const out = translatedTexts(fields, store.forLocale(fields, v.data, locale), ctx);
    if (v.seo)
      translatedTexts(seoFields, store.forLocale(seoFields, v.seo, locale), ctx).forEach((x, k) =>
        out.set(`__seo.${k}`, x),
      );
    return out;
  };

  async function versions(kind: string, refs: string[]) {
    const out = new Map<string, Version[]>();
    if (!refs.length) return out;
    const rows = await db.q<any>(
      `SELECT ref, id, data, meta->'seo' AS seo FROM revisions WHERE kind = $1 AND ref = ANY($2) ORDER BY id`,
      [kind, refs],
    );
    for (const r of rows) {
      const list = out.get(r.ref) ?? [];
      list.push({ id: Number(r.id), data: r.data, seo: r.seo });
      out.set(r.ref, list);
    }
    return out;
  }

  /** "Still fits", by `ref:locale`: the version each was said at. */
  async function checks(kind: TranslationKind) {
    const rows = await db.q<any>('SELECT ref, locale, version FROM translation_checks WHERE kind = $1', [kind]);
    return new Map(rows.map((r) => [`${r.ref}:${r.locale}`, Number(r.version)]));
  }

  /** When each text last changed in one language, as the version that changed it. */
  function changes(fields: readonly Field[], list: Version[], locale: string) {
    const at = new Map<string, number>();
    let before: Map<string, unknown> | undefined;
    for (const v of list) {
      const now = texts(fields, v, locale);
      if (before) for (const [k, x] of now) if (canonical(before.get(k)) !== canonical(x)) at.set(k, v.id);
      before = now;
    }
    return at;
  }

  async function documents(
    kind: 'page' | 'entry' | 'settings',
    docs: Doc[],
    fieldsOf: (d: Doc) => readonly Field[],
  ): Promise<TranslationItem[]> {
    const read = docs.map((d) => {
      const fields = fieldsOf(d);
      const source = texts(fields, d, site.defaultLocale);
      const own = new Map(others.map((l) => [l, texts(fields, d, l)]));
      return { d, fields, source, own };
    });
    // only what is translated somewhere can be older: the versions of the rest stay unread
    const some = read.filter((x) => [...x.own.values()].some((m) => [...x.source.keys()].some((k) => m.has(k))));
    const [history, checked] = await Promise.all([
      versions(
        kind,
        some.map((x) => x.d.ref),
      ),
      checks(kind),
    ]);
    return read.map(({ d, fields, source, own }) => {
      const all = history.get(d.ref) ?? [];
      // a discarded draft leaves its versions behind: what follows the state in use doesn't count
      const now = { data: d.data, seo: d.seo ?? {} };
      const at = all.findLastIndex((v) => same(v.data, now.data) && same(v.seo ?? {}, now.seo));
      const list = at < 0 ? all : all.slice(0, at + 1);
      const base = list.length > 1 ? changes(fields, list, site.defaultLocale) : new Map<string, number>();
      return {
        kind,
        ref: d.ref,
        ...(d.collection ? { collection: d.collection } : {}),
        title: d.title,
        version: all.at(-1)?.id ?? 0,
        languages: Object.fromEntries(
          others.map((l) => {
            const mine = own.get(l)!;
            const changed = base.size ? changes(fields, list, l) : new Map<string, number>();
            const floor = checked.get(`${d.ref}:${l}`) ?? 0;
            const paths = [...source.keys()];
            return [
              l,
              {
                missing: paths.filter((k) => !mine.has(k)),
                outdated: paths.filter((k) => mine.has(k) && (base.get(k) ?? 0) > Math.max(changed.get(k) ?? 0, floor)),
              },
            ];
          }),
        ),
      };
    });
  }

  /**
   * The last version that changed the content of a document kept one row per language. For the ones
   * in `online`, whose content in use is what is online, what came after its publication was discarded.
   */
  async function lastChanges(kind: string, online: string[]) {
    const rows = await db.q<any>(
      `SELECT ref, min(id) AS first, max(id) AS last,
              max(id) FILTER (WHERE jsonb_array_length(coalesce(meta->'changes', '[]'::jsonb)
                - ARRAY['route', 'placements']) > 0 AND (NOT ref = ANY($2) OR id <= coalesce(live, id))) AS changed
         FROM (SELECT ref, id, meta, max(id) FILTER (WHERE meta->>'published' IS NOT NULL) OVER (PARTITION BY ref) AS live
                 FROM revisions WHERE kind = $1) v GROUP BY ref`,
      [kind, online],
    );
    return new Map(
      rows.map((r) => [r.ref, { first: Number(r.first), last: Number(r.last), changed: Number(r.changed ?? 0) }]),
    );
  }

  async function pages(ref: string | undefined, titleOf: (slug: string) => string) {
    const defs = site.pages.filter((p) => ref === undefined || p.slug === ref);
    const [rows, blockRows, checked] = await Promise.all([
      db.q<any>('SELECT slug, data, seo, draft FROM pages'),
      db.q<any>('SELECT slug, locale, coalesce(draft, sections) AS sections, draft IS NULL AS online FROM page_blocks'),
      checks('page'),
    ]);
    const blockChanges = await lastChanges(
      'page-blocks',
      blockRows.filter((r) => r.online).map((r) => `${r.slug}:${r.locale}`),
    );
    const items = await documents(
      'page',
      defs.map((p) => {
        const row = rows.find((r) => r.slug === p.slug);
        const from = row?.draft ?? row;
        return {
          kind: 'page',
          ref: p.slug,
          title: titleOf(p.slug),
          data: store.pageData(p.slug, from?.data),
          seo: from?.seo ?? {},
        };
      }),
      (d) => site.pageFields(d.ref),
    );
    const has = (slug: string, locale: string) => {
      const row = blockRows.find((r) => r.slug === slug && r.locale === locale);
      return site.builder
        .cleanSections(row?.sections)
        .some((s: CPSection) => !s.hidden && s.columns.some((c) => c.length > 0));
    };
    for (const item of items) {
      if (site.page(item.ref)?.blocks === false || !has(item.ref, site.defaultLocale)) continue;
      const base = blockChanges.get(`${item.ref}:${site.defaultLocale}`);
      item.version = Math.max(item.version, base?.last ?? 0);
      for (const l of others) {
        const mine = blockChanges.get(`${item.ref}:${l}`);
        if (!has(item.ref, l)) item.languages[l]!.missing.push(BLOCKS_PATH);
        else if ((base?.changed ?? 0) > Math.max(mine?.changed ?? 0, checked.get(`${item.ref}:${l}`) ?? 0))
          item.languages[l]!.outdated.push(BLOCKS_PATH);
      }
    }
    return items;
  }

  async function customPages(ref?: string): Promise<TranslationItem[]> {
    const [rows, checked] = await Promise.all([
      db.q<any>(
        `SELECT id, locale, translation_group, coalesce(draft->>'title', title) AS title,
                published AND draft IS NULL AS online
           FROM custom_pages ${ref === undefined ? '' : 'WHERE translation_group = $1'} ORDER BY id`,
        ref === undefined ? [] : [ref],
      ),
      checks('custom-page'),
    ]);
    const versions = await lastChanges(
      'custom-page',
      rows.filter((r) => r.online).map((r) => String(r.id)),
    );
    const groups = new Map<string, any[]>();
    for (const r of rows) groups.set(r.translation_group, [...(groups.get(r.translation_group) ?? []), r]);
    return [...groups].map(([group, list]) => {
      const source = list.find((r) => r.locale === site.defaultLocale);
      const base = source && versions.get(String(source.id));
      return {
        kind: 'custom-page' as const,
        ref: group,
        title: (source ?? list[0]).title,
        ids: Object.fromEntries(list.map((r) => [r.locale, r.id])),
        version: base?.last ?? 0,
        languages: Object.fromEntries(
          others.map((l) => {
            const row = list.find((r) => r.locale === l);
            const mine = row && versions.get(String(row.id));
            const floor = Math.max(mine?.changed ?? 0, mine?.first ?? 0, checked.get(`${group}:${l}`) ?? 0);
            return [
              l,
              {
                missing: row ? [] : [PAGE_PATH],
                outdated: row && (base?.changed ?? 0) > floor ? [PAGE_PATH] : [],
              },
            ];
          }),
        ),
      };
    });
  }

  async function entries(collection: string, ref?: string) {
    const def = site.collection(collection);
    if (!def) return [];
    const rows = await db.q<any>(
      `SELECT id, data, draft FROM entries WHERE collection = $1 ${ref === undefined ? '' : 'AND id = $2'} ORDER BY sort, id`,
      ref === undefined ? [collection] : [collection, Number(ref) || 0],
    );
    return documents(
      'entry',
      rows.map((r) => {
        const data = r.draft ?? r.data;
        return { kind: 'entry', ref: String(r.id), collection, title: store.entryTitle(def, data), data };
      }),
      () => def.fields,
    );
  }

  async function settings(keys: string[], titleOf: (key: string) => string) {
    const defs = site.settings.filter((s) => keys.includes(s.key));
    const rows = await db.q<any>('SELECT key, coalesce(draft, data) AS data FROM settings');
    return documents(
      'settings',
      defs.map((s) => ({
        kind: 'settings',
        ref: s.key,
        title: titleOf(s.key),
        data: store.settingsData(s.key, rows.find((r) => r.key === s.key)?.data),
      })),
      (d) => site.settingsDef(d.ref)?.fields ?? [],
    );
  }

  /** "This translation still fits": it is no longer older than what `version` had. */
  async function check(kind: TranslationKind, ref: string, locale: string, version: number, by?: string) {
    const top = await db.one<{ id: string | null }>('SELECT max(id) AS id FROM revisions');
    await db.q(
      `INSERT INTO translation_checks (kind, ref, locale, version, checked_by) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (kind, ref, locale) DO UPDATE SET version = greatest(translation_checks.version, EXCLUDED.version),
         checked_by = EXCLUDED.checked_by, checked_at = now()`,
      [kind, ref, locale, Math.min(version, Number(top?.id ?? 0)), by ?? null],
    );
  }

  return { others, pages, customPages, entries, settings, check };
}

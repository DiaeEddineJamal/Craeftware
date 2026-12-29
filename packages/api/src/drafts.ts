/*
 * Drafts and Publish: what every kind of content shares (pages, their added blocks, settings,
 * collection items, built pages).
 *
 * A row's own columns are what is online, as they always were, so nothing that reads the site's
 * content changes. `draft` holds the work not published yet, null when there is none. Something
 * that is off the site has nothing online to protect: its columns are the draft.
 *
 * Two people editing: an editor sends back the `base` it got with the document, a fingerprint of
 * what it was given (in the language edited, so a translator and an author don't stop each other).
 * `version` counts writes, so two saves at the same moment can't both win. The Java side
 * (CollectionService.java) does the same for a Spring Boot project's modules.
 */
import crypto from 'node:crypto';
import type { Db } from './db.js';
import { fail } from './http.js';

/** `published`: online as it is. `changed`: online, with work not published. `draft`: never online. `offline`: taken off. */
export type DocState = 'published' | 'changed' | 'draft' | 'offline';
export type DocStatus = {
  state: DocState;
  updatedAt: string | null;
  updatedBy: string | null;
  /** When what is online was published; null: never (for a page, its design content is online). */
  publishedAt: string | null;
};

export function statusOf(row: any): DocStatus {
  if (!row) return { state: 'published', updatedAt: null, updatedBy: null, publishedAt: null };
  const off = row.published === false;
  // pages and settings are always online: a row without a publication holds a draft only
  const touched = row.published === undefined ? row.published_at : row.updated_at;
  return {
    state: off ? (row.published_at ? 'offline' : 'draft') : row.draft ? 'changed' : 'published',
    updatedAt: (row.draft ? row.draft_at : touched) ?? null,
    updatedBy: (row.draft ? row.draft_by : touched && row.updated_by) || null,
    publishedAt: row.published_at ?? null,
  };
}

/** JSON with sorted keys: PostgreSQL's jsonb doesn't keep their order. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x === undefined ? null : x)).join(',')}]`;
  if (v && typeof v === 'object' && !(v instanceof Date))
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
export const fingerprint = (v: unknown) =>
  crypto.createHash('sha256').update(canonical(v)).digest('base64url').slice(0, 22);

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The keys that differ between two documents, `hero.title` with a depth of 2. */
export function changedPaths(before: unknown, after: unknown, depth = 1): string[] {
  const a = isObject(before) ? before : {};
  const b = isObject(after) ? after : {};
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => {
    if (same(a[k], b[k])) return [];
    if (depth > 1 && isObject(a[k] ?? {}) && isObject(b[k] ?? {}))
      return changedPaths(a[k], b[k], depth - 1).map((p) => `${k}.${p}`);
    return [k];
  });
}

/* ------------------------------------------------------------------ writing */

export type Run = <T = any>(text: string, params?: unknown[]) => Promise<T[]>;

/** Queries in one transaction. */
export const inTx = <T>(db: Db, fn: (q: Run) => Promise<T>): Promise<T> =>
  db.tx((c) => fn(async (text, params = []) => (await c.query(text, params as any[])).rows as any[]));

/** The versions of a document: how its history is read. */
export type VersionMeta = {
  /** What changed since the version before, as keys (`hero.title`, `__seo.title`). */
  changes?: string[];
  /** The language it was saved in. */
  locale?: string | null;
  seo?: unknown;
  /** The content before anyone saved. */
  original?: boolean;
  /** When this version went online. */
  published?: string;
};
export type Snapshot = { data: unknown; seo?: unknown };

const KEEP = 30;

async function insertVersion(q: Run, kind: string, ref: string, v: Snapshot, by: string | null, meta: VersionMeta) {
  await q('INSERT INTO revisions (kind, ref, data, created_by, meta) VALUES ($1, $2, $3, $4, $5)', [
    kind,
    ref,
    JSON.stringify(v.data),
    by,
    JSON.stringify({ ...meta, ...(v.seo === undefined ? {} : { seo: v.seo }) }),
  ]);
}
const last = async (q: Run, kind: string, ref: string) =>
  (
    await q('SELECT id, data, meta FROM revisions WHERE kind = $1 AND ref = $2 ORDER BY id DESC LIMIT 1', [kind, ref])
  )[0];
const isVersion = (row: any, v: Snapshot) => row && same(row.data, v.data) && same(row.meta?.seo ?? {}, v.seo ?? {});

/**
 * A version for a save. The state before it is kept too when the history doesn't hold it: the
 * content before anyone saved, or what a Craeftware without drafts stored last.
 */
export async function saveVersion(
  q: Run,
  kind: string,
  ref: string,
  o: { before: Snapshot | null; beforeBy?: string | null; after: Snapshot; by?: string; meta: VersionMeta },
) {
  if (o.before && same(o.before, o.after)) return;
  const prev = await last(q, kind, ref);
  if (o.before && !isVersion(prev, o.before))
    await insertVersion(q, kind, ref, o.before, o.beforeBy ?? null, {
      changes: [],
      original: !prev && !o.beforeBy,
    });
  await insertVersion(q, kind, ref, o.after, o.by ?? null, o.meta);
  await trim(q, kind, ref);
}
const trim = (q: Run, kind: string, ref: string, keep = KEEP) =>
  q(
    `DELETE FROM revisions WHERE kind = $1 AND ref = $2 AND id NOT IN (
       SELECT id FROM revisions WHERE kind = $1 AND ref = $2 ORDER BY id DESC LIMIT ${keep})`,
    [kind, ref],
  );

/** Marks the version that went online, adding it when a hook changed it or none was kept. */
export async function markPublished(q: Run, kind: string, ref: string, v: Snapshot, by?: string) {
  const published = new Date().toISOString();
  const prev = await last(q, kind, ref);
  if (isVersion(prev, v))
    await q('UPDATE revisions SET meta = meta || $2 WHERE id = $1', [prev.id, JSON.stringify({ published })]);
  else {
    await insertVersion(q, kind, ref, v, by ?? null, { changes: [], published });
    await trim(q, kind, ref);
  }
}

/** Puts something deleted in the bin (routes/bin.ts): the 100 latest of each collection are kept, and every built page. */
export async function toBin(
  q: Run,
  kind: 'deleted-entry' | 'deleted-custom-page',
  ref: string,
  data: unknown,
  by: string | undefined,
  meta: Record<string, unknown>,
) {
  await insertVersion(q, kind, ref, { data }, by ?? null, meta as VersionMeta);
  await trim(q, kind, ref, 100);
}

/* ------------------------------------------------------------------ two people editing */

/**
 * Refuses (409) when the document is no longer the one the editor was given. The answer says who
 * changed it, when and what, and carries the `base` that saving over it would need.
 */
export async function checkBase(
  db: Db,
  given: unknown,
  view: unknown,
  doc: { kind: string; ref: string; status: DocStatus },
) {
  if (typeof given !== 'string' || !given) return;
  const base = fingerprint(view);
  if (given === base) return;
  await refuseConflict(db, base, doc);
}

/** The 409 itself, also when two saves met: `rows` came back empty because `version` had moved. */
export async function refuseConflict(
  db: Db,
  base: string | undefined,
  doc: { kind: string; ref: string; status: DocStatus },
): Promise<never> {
  const v = await db.one<any>(
    'SELECT created_at, created_by, meta FROM revisions WHERE kind = $1 AND ref = $2 ORDER BY id DESC LIMIT 1',
    [doc.kind, doc.ref],
  );
  const by = v?.created_by ?? doc.status.updatedBy ?? '';
  return fail(
    409,
    by ? 'edit_conflict' : 'edit_conflict_unknown',
    { by },
    {
      code: 'edit_conflict',
      ...(base ? { base } : {}),
      by,
      at: v?.created_at ?? doc.status.updatedAt,
      changes: v?.meta?.changes ?? [],
    },
  );
}

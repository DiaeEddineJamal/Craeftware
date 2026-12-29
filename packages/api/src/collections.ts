/*
 * What the collection contract does (`/api/admin/collections/<name>`), as functions of the request:
 * the engine's Express routes call them, and so does a project on another Node stack (a Nest
 * module's generated service, DECISIONS.md D59), so both behave the same. Permissions are checked
 * by the caller (listing is open to every signed-in user, everything else needs
 * `collection:<name>`).
 */
import type { Request } from 'express';
import { addressProblems, fieldLabels, type CollectionDef } from '@craeftware/schema';
import type { ContentStore } from './content.js';
import {
  changedPaths,
  checkBase,
  fingerprint,
  inTx,
  markPublished,
  refuseConflict,
  same,
  saveVersion,
  statusOf,
  toBin,
} from './drafts.js';
import { body, fail, label, runBefore, type Ctx } from './http.js';
import { t } from './messages.js';
import { refuse } from './security/addresses.js';
import { changedKeys, plain } from './security/audit.js';
import { can } from './security/rbac.js';

export type CollectionActions = ReturnType<typeof collectionActions>;

export function collectionActions(ctx: Ctx, store: ContentStore) {
  const { db, site, audit } = ctx;
  const by = (req: Request) => req.admin?.email;
  const fieldsLabels = (fields: Parameters<typeof fieldLabels>[0]) => fieldLabels(fields, site.defaultLocale);
  const collectionDef = (name: string) => site.collection(name) ?? fail(404, 'collection_unknown');
  const editLocale = (req: Request): string | undefined => {
    const v = req.query.locale;
    if (v === undefined) return undefined;
    if (typeof v !== 'string' || !site.locale(v)) fail(400, 'locale_unknown', {}, { field: 'locale' });
    return v as string;
  };

  /** Log an action on an entry, labelled with its title. */
  const logEntry = (req: Request, action: string, row: any, details: Record<string, unknown> = {}) => {
    const def = site.collection(row.collection);
    audit(req, req.admin, {
      action,
      section: `collection:${row.collection}`,
      targetId: row.id,
      targetLabel: plain(store.entryTitle(def, row.draft ?? row.data)) || `#${row.id}`,
      details: { collection: label(site, def?.label) || row.collection, ...details },
    });
  };

  const withSlug = (def: CollectionDef, data: any, id: number | null) => {
    const slug = store.entrySlug(def, data);
    // nothing left of the title: the entry's ID (DECISIONS.md D6), known once it is stored
    if (slug !== null) data.slug = slug || (id === null ? '' : String(id));
    return data;
  };
  const slugOf = (def: CollectionDef, data: any): string | null =>
    def.fields.some((x) => x.name === 'slug') ? data.slug : null;

  const find = async (def: CollectionDef, id: number) =>
    (await db.one<any>('SELECT * FROM entries WHERE collection = $1 AND id = $2', [def.name, id])) ??
    fail(404, 'not_found');
  const doc = (row: any) => ({ kind: 'entry', ref: String(row.id), status: statusOf(row) });

  /**
   * The entry to store: the request merged over the draft, checked, then the client's hooks
   * (`entry.beforeSave`, with whether it goes online now, and `entry.beforePublish` when it
   * was not online).
   */
  const clean = async (req: Request, def: CollectionDef, prev: any, incoming: any, live: boolean) => {
    const id: number | null = prev?.id ?? null;
    const from = prev?.draft ?? prev?.data;
    const merged = incoming
      ? store.prepare(def.fields, store.merge(def.fields, incoming, from, editLocale(req)))
      : structuredClone(from);
    refuse(site, req, addressProblems(def.fields, merged));
    withSlug(def, merged, id);
    const user = req.admin ?? null;
    const target = {
      section: `collection:${def.name}`,
      targetId: id,
      targetLabel: plain(store.entryTitle(def, merged)),
    };
    const hooked = await runBefore(
      ctx,
      req,
      'entry.beforeSave',
      { collection: def.name, id, data: merged, published: live, user },
      target,
    );
    let data = merged;
    if (hooked && hooked !== merged) {
      data = withSlug(def, store.prepare(def.fields, hooked), id);
      refuse(site, req, addressProblems(def.fields, data));
    }
    if (live && !prev?.published)
      await runBefore(ctx, req, 'entry.beforePublish', { collection: def.name, id, data, user }, target);
    return data;
  };

  /**
   * Stores an entry. `go`: 'live' puts it online, 'offline' takes it off, nothing keeps it where it
   * is: a change to an entry online is then a draft. `incoming` null: the draft as it is.
   */
  const write = async (
    req: Request,
    def: CollectionDef,
    prev: any,
    incoming: any,
    go?: 'live' | 'offline',
  ): Promise<any> => {
    const locale = editLocale(req);
    if (prev) await checkBase(db, body(req)._base, store.entryView(prev, def, locale), doc(prev));
    const live = go === 'live';
    // taking something off the site is always possible: its draft was checked when it was saved
    const asIs = go === 'offline' && prev && !incoming;
    const data = asIs ? structuredClone(prev.draft ?? prev.data) : await clean(req, def, prev, incoming, live);
    const before = prev ? (prev.draft ?? prev.data) : null;
    const asDraft = !!prev?.published && !go;
    const user = by(req);

    const row = await inTx(db, async (q) => {
      let r: any;
      if (!prev) {
        const [max] = await q('SELECT coalesce(max(sort), 0)::int AS m FROM entries WHERE collection = $1', [def.name]);
        [r] = await q(
          `INSERT INTO entries (collection, slug, data, sort, published, published_at, updated_by)
           VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 THEN now() END, $6) RETURNING *`,
          [def.name, slugOf(def, data), JSON.stringify(data), max.m + 1, live, user],
        );
        if (r.slug === '') {
          data.slug = String(r.id);
          [r] = await q('UPDATE entries SET slug = $1, data = $2 WHERE id = $3 RETURNING *', [
            data.slug,
            JSON.stringify(data),
            r.id,
          ]);
        }
      } else if (asDraft) {
        const draft = same(data, prev.data) ? null : JSON.stringify(data);
        [r] = await q(
          `UPDATE entries SET draft = $1, draft_at = CASE WHEN $1::jsonb IS NOT NULL THEN now() END,
             draft_by = CASE WHEN $1::jsonb IS NOT NULL THEN $2 END, version = version + 1
            WHERE id = $3 AND version = $4 RETURNING *`,
          [draft, user, prev.id, prev.version],
        );
      } else {
        [r] = await q(
          `UPDATE entries SET data = $1, slug = $2, published = $3, draft = NULL, draft_at = NULL, draft_by = NULL,
             published_at = CASE WHEN $3 THEN now() ELSE published_at END,
             updated_at = now(), updated_by = $4, version = version + 1
            WHERE id = $5 AND version = $6 RETURNING *`,
          [JSON.stringify(data), slugOf(def, data), live, user, prev.id, prev.version],
        );
      }
      if (!r) return null;
      const ref = String(r.id);
      await saveVersion(q, 'entry', ref, {
        before: before && { data: before },
        beforeBy: prev && (prev.draft ? prev.draft_by : prev.updated_by),
        after: { data },
        by: user,
        meta: { changes: before ? changedPaths(before, data) : [], locale },
      });
      if (live) await markPublished(q, 'entry', ref, { data }, user);
      return r;
    });
    if (!row) {
      const now = await find(def, prev.id);
      return refuseConflict(db, fingerprint(store.entryView(now, def, locale)), doc(now));
    }

    const changes = changedKeys(before ?? {}, data, fieldsLabels(def.fields));
    if (!prev) logEntry(req, 'entry.create', row, { published: live });
    else if (changes.length) logEntry(req, 'entry.update', row, { changes });
    if (prev && live) logEntry(req, 'entry.publish', row);
    if (prev?.published && go === 'offline') logEntry(req, 'entry.unpublish', row);
    // a draft of something online changes nothing the site shows: a hook that follows it isn't told
    if (!asDraft)
      ctx.hooks.after('entry.afterSave', {
        collection: row.collection,
        id: row.id,
        data: row.data,
        published: row.published,
        created: !prev,
        user: req.admin ?? null,
      });
    return row;
  };

  /** The fields sent, and where `_published` asks for the entry to go, for callers that send it. */
  const sent = (req: Request) => {
    const { id: _id, _published, _sort, _updatedAt, _status, _slug, _base, ...fields } = body(req);
    return {
      fields,
      go: _published === true ? ('live' as const) : _published === false ? ('offline' as const) : undefined,
    };
  };

  return {
    /**
     * The collection's entries, in order (`?locale=` for one language). Without the collection's
     * permission, what a reference picker shows: the ID, slug and title of the published ones.
     */
    async list(req: Request, name: string) {
      const def = collectionDef(name);
      const rows = await db.q('SELECT * FROM entries WHERE collection = $1 ORDER BY sort ASC, id ASC', [def.name]);
      const locale = editLocale(req);
      if (can(req.admin, `collection:${def.name}`)) return rows.map((row) => store.entryOut(row, def, locale));
      return rows
        .filter((row) => row.published)
        .map((row) => {
          const e: Record<string, unknown> = store.entryOut({ ...row, draft: null }, def, locale);
          return { id: e.id, slug: e.slug, [def.titleField]: e[def.titleField] };
        });
    },
    async get(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      return store.entryOut(await find(def, id), def, editLocale(req));
    },
    /** A new entry, off the site until it is published (`_published: true` publishes it at once). */
    async create(req: Request, name: string) {
      const def = collectionDef(name);
      const { fields, go } = sent(req);
      return store.entryOut(await write(req, def, null, fields, go), def, editLocale(req));
    },
    /** `{ ids }` in their new order, which the site follows at once: an order has no draft. */
    async reorder(req: Request, name: string) {
      const def = collectionDef(name);
      const ids: unknown[] = Array.isArray(body(req).ids) ? body(req).ids : [];
      await Promise.all(
        ids.map((id, i) =>
          db.q('UPDATE entries SET sort = $1 WHERE id = $2 AND collection = $3', [i + 1, Number(id) || 0, def.name]),
        ),
      );
      audit(req, req.admin, {
        action: 'entry.reorder',
        section: `collection:${def.name}`,
        targetLabel: label(site, def.label),
        details: { count: ids.length },
      });
      return { ok: true };
    },
    /**
     * The entry saved whole (in one language with `?locale=`). A change to one online is kept as a
     * draft; `_published` true or false publishes it, or takes it off, at once.
     */
    async update(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      const { fields, go } = sent(req);
      return store.entryOut(await write(req, def, await find(def, id), fields, go), def, editLocale(req));
    },
    /** Puts the entry online, with its draft. */
    async publish(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      return store.entryOut(await write(req, def, await find(def, id), null, 'live'), def, editLocale(req));
    },
    /** Takes the entry off the site. Its draft is kept. */
    async unpublish(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      return store.entryOut(await write(req, def, await find(def, id), null, 'offline'), def, editLocale(req));
    },
    /** Drops the draft: back to what is online. It stays in the history. */
    async discard(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      const locale = editLocale(req);
      const prev = await find(def, id);
      if (!prev.draft) return store.entryOut(prev, def, locale);
      await checkBase(db, body(req)._base, store.entryView(prev, def, locale), doc(prev));
      const row =
        (await db.one<any>(
          `UPDATE entries SET draft = NULL, draft_at = NULL, draft_by = NULL, version = version + 1
            WHERE id = $1 AND version = $2 RETURNING *`,
          [id, prev.version],
        )) ?? (await refuseConflict(db, undefined, doc(prev)));
      logEntry(req, 'entry.discard', row);
      return store.entryOut(row, def, locale);
    },
    /** An unpublished copy, "(copy)" added to its title in each of its languages. */
    async duplicate(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      const src = await find(def, id);
      const from = src.draft ?? src.data;
      const title = from?.[def.titleField];
      const suffix = (locale: string) => ` (${t('copy_suffix', locale)})`;
      const copyTitle =
        title && typeof title === 'object'
          ? Object.fromEntries(Object.entries(title).map(([l, v]) => [l, `${v ?? ''}${suffix(l)}`]))
          : `${title ?? ''}${suffix(site.defaultLocale)}`;
      const data = { ...from, [def.titleField]: copyTitle };
      if (data.slug) data.slug = `${data.slug}-${Date.now().toString(36).slice(-4)}`;
      const row = await db.one(
        'INSERT INTO entries (collection, slug, data, sort, published, updated_by) VALUES ($1, $2, $3, $4, false, $5) RETURNING *',
        [def.name, data.slug ?? null, JSON.stringify(data), src.sort + 1, by(req)],
      );
      logEntry(req, 'entry.duplicate', row, { from: plain(store.entryTitle(def, from)) });
      return store.entryOut(row);
    },
    /** To the bin (routes/bin.ts). */
    async remove(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      const prev = await db.one<any>('SELECT * FROM entries WHERE id = $1 AND collection = $2', [id, def.name]);
      if (prev) {
        await inTx(db, async (q) => {
          await toBin(q, 'deleted-entry', def.name, prev.draft ?? prev.data, by(req), {
            id: prev.id,
            sort: prev.sort,
            published_at: prev.published_at,
          });
          await q('DELETE FROM entries WHERE id = $1 AND collection = $2', [prev.id, def.name]);
        });
        logEntry(req, 'entry.delete', prev);
        ctx.hooks.after('entry.afterDelete', {
          collection: def.name,
          id: prev.id,
          data: prev.data,
          user: req.admin ?? null,
        });
      }
      return { ok: true };
    },
  };
}

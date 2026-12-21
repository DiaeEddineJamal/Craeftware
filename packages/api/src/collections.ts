/*
 * What the collection contract does (`/api/admin/collections/<name>`), as functions of the request:
 * the engine's Express routes call them, and so does a project on another Node stack (a Nest
 * module's generated service, DECISIONS.md D59), so both behave the same. Permissions are checked
 * by the caller (listing is open to every signed-in user, everything else needs
 * `collection:<name>`).
 */
import type { Request } from 'express';
import { addressProblems, fieldLabels } from '@frescokit/schema';
import type { ContentStore } from './content.js';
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
      targetLabel: plain(store.entryTitle(def, row.data)) || `#${row.id}`,
      details: { collection: label(site, def?.label) || row.collection, ...details },
    });
  };

  /** Fill in an empty slug with the entry's ID (DECISIONS.md D6). */
  const fillSlug = async (row: any) => {
    if (row.slug !== '') return row;
    return db.one('UPDATE entries SET slug = $1, data = data || $2 WHERE id = $3 RETURNING *', [
      String(row.id),
      JSON.stringify({ slug: String(row.id) }),
      row.id,
    ]);
  };

  const withSlug = (def: NonNullable<ReturnType<typeof site.collection>>, data: any) => {
    const slug = store.entrySlug(def, data);
    if (slug !== null) data.slug = slug;
    return { data, slug };
  };
  /**
   * The entry to store: the request merged over what is stored, then the client's hooks
   * (`entry.beforeSave`, and `entry.beforePublish` when it goes online).
   */
  const cleanEntry = async (
    req: Request,
    name: string,
    id: number | null,
    stored?: { data: any; published: boolean },
  ) => {
    const def = collectionDef(name);
    const { id: _id, _published, _sort, _updatedAt, ...raw } = body(req);
    const published = _published !== false;
    const merged = store.prepare(def.fields, store.merge(def.fields, raw, stored?.data, editLocale(req)));
    refuse(site, req, addressProblems(def.fields, merged));
    withSlug(def, merged);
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
      { collection: def.name, id, data: merged, published, user },
      target,
    );
    const { data, slug } =
      hooked === merged || !hooked ? withSlug(def, merged) : withSlug(def, store.prepare(def.fields, hooked));
    if (data !== merged) refuse(site, req, addressProblems(def.fields, data));
    if (published && !stored?.published)
      await runBefore(ctx, req, 'entry.beforePublish', { collection: def.name, id, data, user }, target);
    return { def, data, slug, published };
  };
  const afterEntry = (req: Request, row: any, created: boolean) =>
    ctx.hooks.after('entry.afterSave', {
      collection: row.collection,
      id: row.id,
      data: row.data,
      published: row.published,
      created,
      user: req.admin ?? null,
    });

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
          const e: Record<string, unknown> = store.entryOut(row, def, locale);
          return { id: e.id, slug: e.slug, [def.titleField]: e[def.titleField] };
        });
    },
    async get(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      const row =
        (await db.one('SELECT * FROM entries WHERE collection = $1 AND id = $2', [def.name, id])) ??
        fail(404, 'not_found');
      return store.entryOut(row, def, editLocale(req));
    },
    async create(req: Request, name: string) {
      const { def, data, slug, published } = await cleanEntry(req, name, null);
      const max = await db.one<{ m: number }>(
        'SELECT coalesce(max(sort), 0)::int AS m FROM entries WHERE collection = $1',
        [def.name],
      );
      const row = await fillSlug(
        await db.one(
          'INSERT INTO entries (collection, slug, data, sort, published, updated_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
          [def.name, slug, JSON.stringify(data), (max?.m ?? 0) + 1, published, by(req)],
        ),
      );
      logEntry(req, 'entry.create', row, { published });
      afterEntry(req, row, true);
      return store.entryOut(row, def, editLocale(req));
    },
    /** `{ ids }` in their new order. */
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
    /** The entry saved whole (in one language with `?locale=`). */
    async update(req: Request, name: string, id: number) {
      const prev =
        (await db.one<any>('SELECT data, published FROM entries WHERE id = $1 AND collection = $2', [
          id,
          collectionDef(name).name,
        ])) ?? fail(404, 'not_found');
      const { def, data, slug, published } = await cleanEntry(req, name, id, prev);
      await store.saveRevision('entry', String(id), prev.data, by(req));
      const row = await fillSlug(
        await db.one(
          'UPDATE entries SET data = $1, slug = $2, published = $3, updated_at = now(), updated_by = $4 WHERE id = $5 RETURNING *',
          [JSON.stringify(data), slug, published, by(req), id],
        ),
      );
      const changes = changedKeys(prev.data, row.data, fieldsLabels(def.fields));
      if (published !== prev.published) logEntry(req, published ? 'entry.publish' : 'entry.unpublish', row);
      if (changes.length) logEntry(req, 'entry.update', row, { changes });
      afterEntry(req, row, false);
      return store.entryOut(row, def, editLocale(req));
    },
    /** An unpublished copy, "(copy)" added to its title in each of its languages. */
    async duplicate(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      const src =
        (await db.one<any>('SELECT * FROM entries WHERE id = $1 AND collection = $2', [id, def.name])) ??
        fail(404, 'not_found');
      const title = src.data?.[def.titleField];
      const suffix = (locale: string) => ` (${t('copy_suffix', locale)})`;
      const copyTitle =
        title && typeof title === 'object'
          ? Object.fromEntries(Object.entries(title).map(([l, v]) => [l, `${v ?? ''}${suffix(l)}`]))
          : `${title ?? ''}${suffix(site.defaultLocale)}`;
      const data = { ...src.data, [def.titleField]: copyTitle };
      if (data.slug) data.slug = `${data.slug}-${Date.now().toString(36).slice(-4)}`;
      const row = await db.one(
        'INSERT INTO entries (collection, slug, data, sort, published, updated_by) VALUES ($1, $2, $3, $4, false, $5) RETURNING *',
        [def.name, data.slug ?? null, JSON.stringify(data), src.sort + 1, by(req)],
      );
      logEntry(req, 'entry.duplicate', row, { from: plain(store.entryTitle(def, src.data)) });
      return store.entryOut(row);
    },
    async remove(req: Request, name: string, id: number) {
      const def = collectionDef(name);
      const prev = await db.one<any>('SELECT * FROM entries WHERE id = $1 AND collection = $2', [id, def.name]);
      if (prev) {
        await store.saveRevision('deleted-entry', def.name, { ...prev.data }, by(req));
        await db.q('DELETE FROM entries WHERE id = $1 AND collection = $2', [prev.id, def.name]);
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

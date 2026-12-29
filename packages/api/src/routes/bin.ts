/*
 * The bin: collection items and built pages someone deleted, given back on request. The 100 latest
 * of each collection are kept (drafts.ts). A restored one keeps its ID, its address when nobody
 * took it since, and its history, and comes back off the site: Publish puts it online.
 *
 * One bin for every stack: a Nest or Spring Boot project's modules put their items in the same table.
 */
import { Router, type Request } from 'express';
import { labelText } from '@craeftware/schema';
import type { ContentStore } from '../content.js';
import { inTx } from '../drafts.js';
import { fail, label, messageLocale, param, type Ctx } from '../http.js';
import { plain } from '../security/audit.js';
import { can } from '../security/rbac.js';

export function binRoutes(ctx: Ctx, store: ContentStore): Router {
  const r = Router();
  const { db, site, audit } = ctx;
  const by = (req: Request) => req.admin?.email;
  const permOf = (row: any) => (row.kind === 'deleted-entry' ? `collection:${row.ref}` : 'pages');
  /** What the person may see: not a collection the site no longer has. */
  const allowed = (req: Request, row: any) =>
    can(req.admin, permOf(row)) && (row.kind !== 'deleted-entry' || !!site.collection(row.ref));

  r.get('/bin', async (req, res) => {
    const l = messageLocale(site, req);
    const rows = await db.q<any>(
      "SELECT * FROM revisions WHERE kind IN ('deleted-entry', 'deleted-custom-page') ORDER BY id DESC",
    );
    res.json(
      rows
        .filter((row) => allowed(req, row))
        .map((row) => {
          const def = row.kind === 'deleted-entry' ? site.collection(row.ref) : undefined;
          return {
            id: row.id,
            kind: def ? 'entry' : 'custom-page',
            title: def ? plain(store.entryTitle(def, row.data)) : row.data.title,
            ...(def
              ? { collection: def.name, collectionLabel: labelText(def.label, l) }
              : { route: row.data.route, locale: row.data.locale }),
            deletedAt: row.created_at,
            deletedBy: row.created_by,
          };
        }),
    );
  });

  r.post('/bin/:id/restore', async (req, res) => {
    const found = await db.one<any>(
      "SELECT * FROM revisions WHERE id = $1 AND kind IN ('deleted-entry', 'deleted-custom-page')",
      [Number(param(req, 'id')) || 0],
    );
    const row = found && allowed(req, found) ? found : fail(404, 'not_found');
    const entry = row.kind === 'deleted-entry';
    const out = await inTx(db, async (q) => {
      // two people restoring at once: the first takes it
      const [taken] = await q('DELETE FROM revisions WHERE id = $1 RETURNING id', [row.id]);
      if (!taken) return null;
      const table = entry ? 'entries' : 'custom_pages';
      // an item deleted before the bin kept IDs gets a new one
      const old = Number(row.meta.id ?? (entry ? 0 : row.ref)) || 0;
      const free = old && !(await q(`SELECT 1 FROM ${table} WHERE id = $1`, [old])).length;
      const id = free ? old : (await q<{ id: number }>(`SELECT nextval('${table}_id_seq')::int AS id`))[0]!.id;
      const since = row.meta.published_at ?? null;
      if (entry) {
        const data = row.data;
        let slug: string | null = typeof data.slug === 'string' ? data.slug : null;
        if (slug && (await q('SELECT 1 FROM entries WHERE collection = $1 AND slug = $2', [row.ref, slug])).length)
          slug = data.slug = `${slug}-${id}`;
        const [{ m }] = (await q('SELECT coalesce(max(sort), 0)::int + 1 AS m FROM entries WHERE collection = $1', [
          row.ref,
        ])) as [{ m: number }];
        await q(
          `INSERT INTO entries (id, collection, slug, data, sort, published, published_at, updated_by)
           VALUES ($1, $2, $3, $4, $5, false, $6, $7)`,
          [id, row.ref, slug, JSON.stringify(data), row.meta.sort ?? m, since, by(req)],
        );
        return { kind: 'entry' as const, collection: row.ref as string, id, title: data };
      }
      const p = row.data;
      const used = async (route: string) =>
        (await q("SELECT 1 FROM custom_pages WHERE route = $1 OR draft->>'route' = $1", [route])).length > 0;
      let route = p.route;
      for (let i = 2; await used(route); i++) route = `${p.route}-${i}`;
      const group = (
        await q('SELECT 1 FROM custom_pages WHERE translation_group = $1 AND locale = $2', [
          p.translationGroup,
          p.locale,
        ])
      ).length;
      await q(
        `INSERT INTO custom_pages (id, locale, translation_group, route, title, published, published_at, doc, placements, updated_by)
         VALUES ($1, $2, CASE WHEN $9 THEN gen_random_uuid()::text ELSE $3 END, $4, $5, false, $6, $7, $8, $10)`,
        [
          id,
          p.locale,
          p.translationGroup,
          route,
          p.title,
          since,
          JSON.stringify(p.doc),
          JSON.stringify(p.placements ?? []),
          group > 0,
          by(req),
        ],
      );
      return { kind: 'custom-page' as const, id, title: p.title };
    });
    if (!out) return fail(404, 'not_found');
    if (out.kind === 'entry') {
      const def = site.collection(out.collection)!;
      audit(req, req.admin, {
        action: 'entry.restore',
        section: `collection:${def.name}`,
        targetId: out.id,
        targetLabel: plain(store.entryTitle(def, out.title)) || `#${out.id}`,
        details: { collection: label(site, def.label) },
      });
    } else
      audit(req, req.admin, { action: 'cpage.restore', section: 'pages', targetId: out.id, targetLabel: out.title });
    const { title: _title, ...answer } = out;
    res.json(answer);
  });

  return r;
}

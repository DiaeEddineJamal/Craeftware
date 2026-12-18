/*
 * Admin API for content: the site schema, dashboard figures, settings, pages (with live preview
 * drafts and reset to the design content), revision history and collections.
 * Lifted from Legacy's server.ts.
 */
import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import type { ContentStore } from '../content.js';
import { body, fail, label, messageLocale, need, param, type Ctx } from '../http.js';
import { t } from '../messages.js';
import { changedKeys, plain } from '../security/audit.js';
import { can } from '../security/rbac.js';
import { fieldLabels, labelText } from '@frescokit/schema';

export function contentRoutes(ctx: Ctx, store: ContentStore): Router {
  const r = Router();
  const { db, site, audit } = ctx;
  const by = (req: Request) => req.admin?.email;
  const fieldsLabels = (fields: Parameters<typeof fieldLabels>[0]) => fieldLabels(fields, site.defaultLocale);

  /** The site definition, for the back office to build its forms and menus. */
  r.get('/schema', (_req, res) => {
    res.json({
      name: site.name,
      locales: site.locales,
      defaultLocale: site.defaultLocale,
      localizeByDefault: site.localizeByDefault,
      pages: site.pages,
      collections: site.collections,
      settings: site.settings,
      forms: site.forms,
      brand: site.brand,
      permissions: ctx.permissions,
      builder: {
        blocks: site.builder.blocks,
        categories: site.builder.categories,
        layouts: site.builder.layouts,
        sectionBackgrounds: site.builder.sectionBackgrounds,
        sectionSpacing: site.builder.sectionSpacing,
        heroStyles: site.builder.heroStyles,
        textStyle: site.builder.textStyle,
        templates: site.builder.templates.map(({ key, label: l, description }) => ({ key, label: l, description })),
        heroFields: site.builder.heroFields,
        seoFields: site.builder.seoFields,
      },
    });
  });

  /** Dashboard figures, limited to what the user may see. */
  r.get('/stats', async (req, res) => {
    const u = req.admin!;
    const canSubs = can(u, 'submissions');
    const canPages = can(u, 'pages');
    const [entries, subs, media, pages, recent] = await Promise.all([
      db.q('SELECT collection, count(*)::int AS n FROM entries GROUP BY collection'),
      canSubs
        ? db.q(
            "SELECT type, count(*)::int AS n, count(*) FILTER (WHERE status = 'new')::int AS unread FROM submissions GROUP BY type",
          )
        : [],
      db.one('SELECT count(*)::int AS n, coalesce(sum(size),0)::bigint AS size FROM media'),
      canPages ? db.q('SELECT slug, updated_at, updated_by FROM pages ORDER BY updated_at DESC LIMIT 8') : [],
      canSubs
        ? db.q('SELECT id, type, data, status, created_at FROM submissions ORDER BY created_at DESC LIMIT 6')
        : [],
    ]);
    res.json({
      entries: entries.filter((e: any) => can(u, `collection:${e.collection}`)),
      submissions: subs,
      media,
      recentPages: pages,
      recentSubmissions: recent,
    });
  });

  /* ---------- settings */
  const settingPerm = (req: Request) => `settings:${param(req, 'key')}`;
  r.get('/settings/:key', need(ctx, settingPerm), async (req, res) => {
    if (!site.settingsDef(param(req, 'key'))) fail(404, 'settings_unknown');
    res.json({ data: await store.readSettings(param(req, 'key')) });
  });
  r.put('/settings/:key', need(ctx, settingPerm), async (req, res) => {
    const def = site.settingsDef(param(req, 'key')) ?? fail(404, 'settings_unknown');
    const before = await store.readSettings(def.key);
    const prev = await db.one<any>('SELECT data FROM settings WHERE key = $1', [def.key]);
    if (prev) await store.saveRevision('settings', def.key, prev.data, by(req));
    await db.q(
      `INSERT INTO settings (key, data, updated_at, updated_by) VALUES ($1, $2, now(), $3)
       ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [def.key, JSON.stringify(store.prepareSettings(def.fields, body(req).data)), by(req)],
    );
    const after = await store.readSettings(def.key);
    const changes = changedKeys(before, after, fieldsLabels(def.fields));
    if (changes.length)
      audit(req, req.admin, {
        action: 'settings.update',
        section: `settings:${def.key}`,
        targetId: def.key,
        targetLabel: label(site, def.label),
        details: { changes },
      });
    res.json({ ok: true, data: after });
  });

  /* ---------- pages */
  r.use('/pages', need(ctx, 'pages'));
  r.get('/pages', async (req, res) => {
    const l = messageLocale(site, req);
    const rows = await db.q<any>('SELECT slug, updated_at, updated_by FROM pages');
    res.json(
      site.pages.map((p) => {
        const row = rows.find((x) => x.slug === p.slug);
        return {
          slug: p.slug,
          label: labelText(p.label, l),
          route: p.route,
          group: p.group ? labelText(p.group, l) : undefined,
          sections: p.sections.length,
          blocks: p.blocks !== false,
          ...(row ? { updatedAt: row.updated_at, updatedBy: row.updated_by } : {}),
        };
      }),
    );
  });
  r.get('/pages/:slug', async (req, res) => {
    if (!site.page(param(req, 'slug'))) fail(404, 'page_unknown');
    res.json(await store.readPage(param(req, 'slug')));
  });
  r.put('/pages/:slug', async (req, res) => {
    const def = site.page(param(req, 'slug')) ?? fail(404, 'page_unknown');
    const before = await store.readPage(def.slug);
    const prev = await db.one<any>('SELECT data FROM pages WHERE slug = $1', [def.slug]);
    if (prev) await store.saveRevision('page', def.slug, prev.data, by(req));
    const b = body(req);
    await db.q(
      `INSERT INTO pages (slug, data, seo, updated_at, updated_by) VALUES ($1, $2, $3, now(), $4)
       ON CONFLICT (slug) DO UPDATE SET data = EXCLUDED.data, seo = EXCLUDED.seo, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [
        def.slug,
        JSON.stringify(store.prepare(site.pageFields(def.slug), b.data)),
        JSON.stringify(store.prepare(site.builder.seoFields, b.seo)),
        by(req),
      ],
    );
    const after = await store.readPage(def.slug);
    const changes = changedKeys(
      before.data,
      after.data,
      Object.fromEntries(def.sections.map((s) => [s.key, label(site, s.label)])),
    );
    if (JSON.stringify(before.seo) !== JSON.stringify(after.seo)) changes.push('SEO');
    if (changes.length)
      audit(req, req.admin, {
        action: 'page.update',
        section: 'pages',
        targetId: def.slug,
        targetLabel: label(site, def.label),
        details: { changes },
      });
    res.json({ ok: true, ...after });
  });
  // Live preview of unsaved edits: stored for two hours under a token, never in the page itself.
  r.post('/pages/:slug/draft', async (req, res) => {
    const def = site.page(param(req, 'slug')) ?? fail(404, 'page_unknown');
    const b = body(req);
    const data = JSON.stringify({
      kind: 'page',
      slug: def.slug,
      data: store.prepare(site.pageFields(def.slug), b.data),
    });
    const old = typeof b.token === 'string' ? b.token.slice(0, 80) : '';
    if (old) {
      const row = await db.one<any>(
        `UPDATE custom_page_previews SET data = $2, expires_at = now() + interval '2 hours'
          WHERE token = $1 AND expires_at > now() AND data->>'kind' = 'page' AND data->>'slug' = $3 RETURNING token`,
        [old, data, def.slug],
      );
      if (row) return res.json({ token: old });
    }
    const token = crypto.randomBytes(18).toString('base64url');
    await db.q('DELETE FROM custom_page_previews WHERE expires_at < now()');
    await db.q(
      "INSERT INTO custom_page_previews (token, data, expires_at) VALUES ($1, $2, now() + interval '2 hours')",
      [token, data],
    );
    res.json({ token });
  });
  r.post('/pages/:slug/reset', async (req, res) => {
    const def = site.page(param(req, 'slug')) ?? fail(404, 'page_unknown');
    const prev = await db.one<any>('SELECT data FROM pages WHERE slug = $1', [def.slug]);
    if (prev) await store.saveRevision('page', def.slug, prev.data, by(req));
    await db.q('DELETE FROM pages WHERE slug = $1', [def.slug]);
    audit(req, req.admin, {
      action: 'page.reset',
      section: 'pages',
      targetId: def.slug,
      targetLabel: label(site, def.label),
    });
    res.json({ ok: true, ...(await store.readPage(def.slug)) });
  });

  /* ---------- revisions (history / restore) */
  /** Permission needed to read the history of a document. */
  async function revisionPerm(kind: string, ref: string) {
    if (['page', 'custom-page', 'deleted-custom-page', 'page-blocks'].includes(kind)) return 'pages';
    if (kind === 'settings') return `settings:${ref}`;
    if (kind === 'deleted-entry') return `collection:${ref}`;
    if (kind === 'entry') {
      const e = await db.one<{ collection: string }>('SELECT collection FROM entries WHERE id = $1', [
        Number(ref) || 0,
      ]);
      return e ? `collection:${e.collection}` : '';
    }
    return '';
  }
  r.get('/revisions/:kind/:ref', async (req, res) => {
    if (!can(req.admin, await revisionPerm(param(req, 'kind'), param(req, 'ref')))) fail(403, 'forbidden');
    res.json(
      await db.q(
        'SELECT id, created_at, created_by FROM revisions WHERE kind = $1 AND ref = $2 ORDER BY created_at DESC, id DESC',
        [param(req, 'kind'), param(req, 'ref')],
      ),
    );
  });
  r.get('/revision/:id', async (req, res) => {
    const rev =
      (await db.one<any>('SELECT * FROM revisions WHERE id = $1', [Number(param(req, 'id')) || 0])) ??
      fail(404, 'not_found');
    if (!can(req.admin, await revisionPerm(rev.kind, rev.ref))) fail(403, 'forbidden');
    res.json(rev);
  });

  /* ---------- collections
     Listing a collection is open to every signed-in user: reference fields in other forms (a page
     picking articles) need it. Everything else needs the collection's permission. */
  const collectionDef = (req: Request) => site.collection(param(req, 'name')) ?? fail(404, 'collection_unknown');
  const collPerm = need(ctx, (req) => `collection:${param(req, 'name')}`);
  const entryId = (req: Request) => Number(param(req, 'id')) || 0;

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

  const cleanEntry = (req: Request) => {
    const def = collectionDef(req);
    const { id: _id, _published, _sort, _updatedAt, ...raw } = body(req);
    const data = store.prepare(def.fields, raw);
    const slug = store.entrySlug(def, data);
    if (slug !== null) data.slug = slug;
    return { def, data, slug, published: _published !== false };
  };

  r.get('/collections/:name', async (req, res) => {
    const def = collectionDef(req);
    const rows = await db.q('SELECT * FROM entries WHERE collection = $1 ORDER BY sort ASC, id ASC', [def.name]);
    res.json(rows.map(store.entryOut));
  });
  r.get('/collections/:name/:id', collPerm, async (req, res) => {
    const def = collectionDef(req);
    const row =
      (await db.one('SELECT * FROM entries WHERE collection = $1 AND id = $2', [def.name, entryId(req)])) ??
      fail(404, 'not_found');
    res.json(store.entryOut(row));
  });
  r.post('/collections/:name', collPerm, async (req, res) => {
    const { def, data, slug, published } = cleanEntry(req);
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
    res.json(store.entryOut(row));
  });
  r.post('/collections/:name/reorder', collPerm, async (req, res) => {
    const def = collectionDef(req);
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
    res.json({ ok: true });
  });
  r.put('/collections/:name/:id', collPerm, async (req, res) => {
    const { def, data, slug, published } = cleanEntry(req);
    const prev =
      (await db.one<any>('SELECT data, published FROM entries WHERE id = $1 AND collection = $2', [
        entryId(req),
        def.name,
      ])) ?? fail(404, 'not_found');
    await store.saveRevision('entry', String(entryId(req)), prev.data, by(req));
    const row = await fillSlug(
      await db.one(
        'UPDATE entries SET data = $1, slug = $2, published = $3, updated_at = now(), updated_by = $4 WHERE id = $5 RETURNING *',
        [JSON.stringify(data), slug, published, by(req), entryId(req)],
      ),
    );
    const changes = changedKeys(prev.data, row.data, fieldsLabels(def.fields));
    if (published !== prev.published) logEntry(req, published ? 'entry.publish' : 'entry.unpublish', row);
    if (changes.length) logEntry(req, 'entry.update', row, { changes });
    res.json(store.entryOut(row));
  });
  r.post('/collections/:name/:id/duplicate', collPerm, async (req, res) => {
    const def = collectionDef(req);
    const src =
      (await db.one<any>('SELECT * FROM entries WHERE id = $1 AND collection = $2', [entryId(req), def.name])) ??
      fail(404, 'not_found');
    // "(copy)" is added to the title in each of its languages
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
    res.json(store.entryOut(row));
  });
  r.delete('/collections/:name/:id', collPerm, async (req, res) => {
    const def = collectionDef(req);
    const prev = await db.one<any>('SELECT * FROM entries WHERE id = $1 AND collection = $2', [entryId(req), def.name]);
    if (prev) {
      await store.saveRevision('deleted-entry', def.name, { ...prev.data }, by(req));
      await db.q('DELETE FROM entries WHERE id = $1 AND collection = $2', [prev.id, def.name]);
      logEntry(req, 'entry.delete', prev);
    }
    res.json({ ok: true });
  });

  return r;
}

/*
 * Admin API for content: the site schema, dashboard figures, settings, pages (with live preview
 * drafts and reset to the design content), revision history and collections.
 * Lifted from Legacy's server.ts.
 */
import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import type { ContentStore } from '../content.js';
import { body, fail, label, messageLocale, need, param, runBefore, type Ctx } from '../http.js';
import { t } from '../messages.js';
import { changedKeys, plain } from '../security/audit.js';
import { can } from '../security/rbac.js';
import { fieldLabels, labelText, type Field } from '@frescokit/schema';

export function contentRoutes(ctx: Ctx, store: ContentStore): Router {
  const r = Router();
  const { db, site, audit } = ctx;
  const by = (req: Request) => req.admin?.email;
  const fieldsLabels = (fields: Parameters<typeof fieldLabels>[0]) => fieldLabels(fields, site.defaultLocale);

  /** The site definition, for the back office to build its forms and menus. */
  r.get('/schema', (_req, res) => {
    res.json({
      name: site.name,
      siteUrl: ctx.siteUrl ?? null,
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
        previewRoute: site.builder.previewRoute,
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

  /**
   * The language an editor works in (DECISIONS.md D17): with `?locale=`, reads give localized fields
   * in that language only and writes merge into it, keeping the other languages.
   */
  const editLocale = (req: Request): string | undefined => {
    const v = req.query.locale;
    if (v === undefined) return undefined;
    if (typeof v !== 'string' || !site.locale(v)) fail(400, 'locale_unknown', {}, { field: 'locale' });
    return v as string;
  };
  const pageOut = (slug: string, p: Awaited<ReturnType<typeof store.readPage>>, locale?: string) => ({
    ...p,
    data: store.forLocale(site.pageFields(slug), p.data, locale),
    seo: store.forLocale(site.builder.seoFields, p.seo, locale),
  });

  /* ---------- settings */
  const settingPerm = (req: Request) => `settings:${param(req, 'key')}`;
  r.get('/settings/:key', need(ctx, settingPerm), async (req, res) => {
    const def = site.settingsDef(param(req, 'key')) ?? fail(404, 'settings_unknown');
    res.json({ data: store.forLocale(def.fields, await store.readSettings(def.key), editLocale(req)) });
  });
  r.put('/settings/:key', need(ctx, settingPerm), async (req, res) => {
    const def = site.settingsDef(param(req, 'key')) ?? fail(404, 'settings_unknown');
    const locale = editLocale(req);
    const before = await store.readSettings(def.key);
    const merged = store.prepareSettings(def.fields, store.merge(def.fields, body(req).data, before, locale));
    const hooked = await runBefore(
      ctx,
      req,
      'settings.beforeSave',
      { key: def.key, data: merged, user: req.admin ?? null },
      { section: `settings:${def.key}`, targetId: def.key, targetLabel: label(site, def.label) },
    );
    const data = hooked === merged || !hooked ? merged : store.prepareSettings(def.fields, hooked);
    const prev = await db.one<any>('SELECT data FROM settings WHERE key = $1', [def.key]);
    if (prev) await store.saveRevision('settings', def.key, prev.data, by(req));
    await db.q(
      `INSERT INTO settings (key, data, updated_at, updated_by) VALUES ($1, $2, now(), $3)
       ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [def.key, JSON.stringify(data), by(req)],
    );
    const after = await store.readSettings(def.key);
    ctx.hooks.after('settings.afterSave', { key: def.key, data: after, user: req.admin ?? null });
    const changes = changedKeys(before, after, fieldsLabels(def.fields));
    if (changes.length)
      audit(req, req.admin, {
        action: 'settings.update',
        section: `settings:${def.key}`,
        targetId: def.key,
        targetLabel: label(site, def.label),
        details: { changes },
      });
    res.json({ ok: true, data: store.forLocale(def.fields, after, locale) });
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
    const def = site.page(param(req, 'slug')) ?? fail(404, 'page_unknown');
    res.json(pageOut(def.slug, await store.readPage(def.slug), editLocale(req)));
  });
  r.put('/pages/:slug', async (req, res) => {
    const def = site.page(param(req, 'slug')) ?? fail(404, 'page_unknown');
    const locale = editLocale(req);
    const before = await store.readPage(def.slug);
    const b = body(req);
    const fields = site.pageFields(def.slug);
    const merged = store.prepare(fields, store.merge(fields, b.data, before.data, locale));
    const seo = store.prepare(site.builder.seoFields, store.merge(site.builder.seoFields, b.seo, before.seo, locale));
    const hooked = await runBefore(
      ctx,
      req,
      'page.beforeSave',
      { page: def.slug, data: merged, seo, user: req.admin ?? null },
      { section: 'pages', targetId: def.slug, targetLabel: label(site, def.label) },
    );
    const data = hooked === merged || !hooked ? merged : store.prepare(fields, hooked);
    const prev = await db.one<any>('SELECT data FROM pages WHERE slug = $1', [def.slug]);
    if (prev) await store.saveRevision('page', def.slug, prev.data, by(req));
    await db.q(
      `INSERT INTO pages (slug, data, seo, updated_at, updated_by) VALUES ($1, $2, $3, now(), $4)
       ON CONFLICT (slug) DO UPDATE SET data = EXCLUDED.data, seo = EXCLUDED.seo, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [def.slug, JSON.stringify(data), JSON.stringify(seo), by(req)],
    );
    const after = await store.readPage(def.slug);
    ctx.hooks.after('page.afterSave', { page: def.slug, data: after.data, seo: after.seo, user: req.admin ?? null });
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
    res.json({ ok: true, ...pageOut(def.slug, after, locale) });
  });
  // Live preview of unsaved edits: stored for two hours under a token, never in the page itself.
  r.post('/pages/:slug/draft', async (req, res) => {
    const def = site.page(param(req, 'slug')) ?? fail(404, 'page_unknown');
    const b = body(req);
    const data = JSON.stringify({
      kind: 'page',
      slug: def.slug,
      data: store.prepare(
        site.pageFields(def.slug),
        store.merge(site.pageFields(def.slug), b.data, (await store.readPage(def.slug)).data, editLocale(req)),
      ),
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
    res.json({ ok: true, ...pageOut(def.slug, await store.readPage(def.slug), editLocale(req)) });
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
  /** The fields of a revision's document, to show it in one language. Custom pages and blocks are one language already. */
  async function revisionFields(rev: { kind: string; ref: string }): Promise<readonly Field[]> {
    if (rev.kind === 'page') return site.pageFields(rev.ref);
    if (rev.kind === 'settings') return site.settingsDef(rev.ref)?.fields ?? [];
    if (rev.kind === 'deleted-entry') return site.collection(rev.ref)?.fields ?? [];
    if (rev.kind === 'entry') {
      const e = await db.one<{ collection: string }>('SELECT collection FROM entries WHERE id = $1', [
        Number(rev.ref) || 0,
      ]);
      return (e && site.collection(e.collection)?.fields) || [];
    }
    return [];
  }
  r.get('/revisions/:kind/:ref', async (req, res) => {
    const kind = param(req, 'kind');
    let ref = param(req, 'ref');
    // page blocks are kept per language (D12): `<slug>?locale=xx` is the same as `<slug>:xx`
    if (kind === 'page-blocks' && !ref.includes(':')) ref = `${ref}:${editLocale(req) ?? site.defaultLocale}`;
    if (!can(req.admin, await revisionPerm(kind, ref))) fail(403, 'forbidden');
    res.json(
      await db.q(
        'SELECT id, created_at, created_by FROM revisions WHERE kind = $1 AND ref = $2 ORDER BY created_at DESC, id DESC',
        [kind, ref],
      ),
    );
  });
  r.get('/revision/:id', async (req, res) => {
    const rev =
      (await db.one<any>('SELECT * FROM revisions WHERE id = $1', [Number(param(req, 'id')) || 0])) ??
      fail(404, 'not_found');
    if (!can(req.admin, await revisionPerm(rev.kind, rev.ref))) fail(403, 'forbidden');
    const locale = editLocale(req);
    res.json(locale ? { ...rev, data: store.forLocale(await revisionFields(rev), rev.data, locale) } : rev);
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

  const withSlug = (def: NonNullable<ReturnType<typeof site.collection>>, data: any) => {
    const slug = store.entrySlug(def, data);
    if (slug !== null) data.slug = slug;
    return { data, slug };
  };
  /**
   * The entry to store: the request merged over what is stored, then the client's hooks
   * (`entry.beforeSave`, and `entry.beforePublish` when it goes online).
   */
  const cleanEntry = async (req: Request, id: number | null, stored?: { data: any; published: boolean }) => {
    const def = collectionDef(req);
    const { id: _id, _published, _sort, _updatedAt, ...raw } = body(req);
    const published = _published !== false;
    const merged = store.prepare(def.fields, store.merge(def.fields, raw, stored?.data, editLocale(req)));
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

  r.get('/collections/:name', async (req, res) => {
    const def = collectionDef(req);
    const rows = await db.q('SELECT * FROM entries WHERE collection = $1 ORDER BY sort ASC, id ASC', [def.name]);
    const locale = editLocale(req);
    res.json(rows.map((row) => store.entryOut(row, def, locale)));
  });
  r.get('/collections/:name/:id', collPerm, async (req, res) => {
    const def = collectionDef(req);
    const row =
      (await db.one('SELECT * FROM entries WHERE collection = $1 AND id = $2', [def.name, entryId(req)])) ??
      fail(404, 'not_found');
    res.json(store.entryOut(row, def, editLocale(req)));
  });
  r.post('/collections/:name', collPerm, async (req, res) => {
    const { def, data, slug, published } = await cleanEntry(req, null);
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
    res.json(store.entryOut(row, def, editLocale(req)));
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
    const prev =
      (await db.one<any>('SELECT data, published FROM entries WHERE id = $1 AND collection = $2', [
        entryId(req),
        collectionDef(req).name,
      ])) ?? fail(404, 'not_found');
    const { def, data, slug, published } = await cleanEntry(req, entryId(req), prev);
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
    afterEntry(req, row, false);
    res.json(store.entryOut(row, def, editLocale(req)));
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
      ctx.hooks.after('entry.afterDelete', {
        collection: def.name,
        id: prev.id,
        data: prev.data,
        user: req.admin ?? null,
      });
    }
    res.json({ ok: true });
  });

  return r;
}

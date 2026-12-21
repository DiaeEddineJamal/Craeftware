/*
 * Admin API for content: the site schema, dashboard figures, settings, pages (with live preview
 * drafts and reset to the design content), revision history and collections.
 * Lifted from Legacy's server.ts.
 */
import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import { collectionActions } from '../collections.js';
import { forwarder, type Upstream } from '../forward.js';
import type { ContentStore } from '../content.js';
import { body, fail, label, messageLocale, need, param, runBefore, type Ctx } from '../http.js';
import { refuse } from '../security/addresses.js';
import { changedKeys } from '../security/audit.js';
import { can } from '../security/rbac.js';
import { addressProblems, fieldLabels, labelText, type Field } from '@frescokit/schema';

export function contentRoutes(
  ctx: Ctx,
  store: ContentStore,
  externalCollections: readonly string[] = [],
  upstream?: Upstream,
): Router {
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
    refuse(site, req, addressProblems(def.fields, merged));
    const hooked = await runBefore(
      ctx,
      req,
      'settings.beforeSave',
      { key: def.key, data: merged, user: req.admin ?? null },
      { section: `settings:${def.key}`, targetId: def.key, targetLabel: label(site, def.label) },
    );
    const data = hooked === merged || !hooked ? merged : store.prepareSettings(def.fields, hooked);
    if (data !== merged) refuse(site, req, addressProblems(def.fields, data));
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
    const seoProblems = addressProblems(site.builder.seoFields, seo).map((p) => ({
      ...p,
      labels: ['SEO', ...p.labels],
    }));
    refuse(site, req, [...addressProblems(fields, merged), ...seoProblems]);
    const hooked = await runBefore(
      ctx,
      req,
      'page.beforeSave',
      { page: def.slug, data: merged, seo, user: req.admin ?? null },
      { section: 'pages', targetId: def.slug, targetLabel: label(site, def.label) },
    );
    const data = hooked === merged || !hooked ? merged : store.prepare(fields, hooked);
    if (data !== merged) refuse(site, req, addressProblems(fields, data));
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

  /* ---------- collections (collections.ts)
     Listing a collection is open to every signed-in user, published titles only without its
     permission: reference fields in other forms (a page picking articles) need it. Everything else needs the collection's permission. A collection
     another layer serves (a Nest project's modules, D59) passes on to it, or is forwarded to the
     process that serves it (a Spring Boot project's modules, D72). */
  const actions = collectionActions(ctx, store);
  const collPerm = need(ctx, (req) => `collection:${param(req, 'name')}`);
  const name = (req: Request) => param(req, 'name');
  const id = (req: Request) => Number(param(req, 'id')) || 0;
  const external = new Set(externalCollections);
  const forward = upstream && forwarder(ctx, upstream);
  r.use('/collections/:name', (req, res, next) => {
    if (!external.has(param(req, 'name'))) return next();
    if (forward) return void forward(req, res).catch(next);
    next('router');
  });

  r.get('/collections/:name', async (req, res) => void res.json(await actions.list(req, name(req))));
  r.get(
    '/collections/:name/:id',
    collPerm,
    async (req, res) => void res.json(await actions.get(req, name(req), id(req))),
  );
  r.post('/collections/:name', collPerm, async (req, res) => void res.json(await actions.create(req, name(req))));
  r.post(
    '/collections/:name/reorder',
    collPerm,
    async (req, res) => void res.json(await actions.reorder(req, name(req))),
  );
  r.put(
    '/collections/:name/:id',
    collPerm,
    async (req, res) => void res.json(await actions.update(req, name(req), id(req))),
  );
  r.post(
    '/collections/:name/:id/duplicate',
    collPerm,
    async (req, res) => void res.json(await actions.duplicate(req, name(req), id(req))),
  );
  r.delete(
    '/collections/:name/:id',
    collPerm,
    async (req, res) => void res.json(await actions.remove(req, name(req), id(req))),
  );

  return r;
}

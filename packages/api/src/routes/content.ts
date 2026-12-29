/*
 * Admin API for content: the site schema, dashboard figures, settings, pages (with reset to the
 * design content), revision history and collections. Saving keeps a draft, `/publish` puts it
 * online and `/discard` drops it (drafts.ts). Lifted from Legacy's server.ts.
 */
import { Router, type Request } from 'express';
import { collectionActions } from '../collections.js';
import { forwarder, type Upstream } from '../forward.js';
import { publicBrand } from '../brand.js';
import type { ContentStore } from '../content.js';
import {
  canonical,
  changedPaths,
  checkBase,
  fingerprint,
  inTx,
  markPublished,
  refuseConflict,
  same,
  saveVersion,
  statusOf,
  type DocStatus,
} from '../drafts.js';
import { builderWarnings } from '../privacy.js';
import { body, fail, label, messageLocale, need, param, runBefore, type Ctx } from '../http.js';
import { refuse, sectionProblems } from '../security/addresses.js';
import { changedKeys } from '../security/audit.js';
import { can } from '../security/rbac.js';
import { addressProblems, fieldLabels, labelText, menuLabel, type Field, type Label } from '@craeftware/schema';
import type { BlockStore } from './custom-pages.js';

export function contentRoutes(
  ctx: Ctx,
  store: ContentStore,
  blocks: BlockStore,
  externalCollections: readonly string[] = [],
  upstream?: Upstream,
): Router {
  const r = Router();
  const { db, site, audit } = ctx;
  const by = (req: Request) => req.admin?.email;
  const fieldsLabels = (fields: Parameters<typeof fieldLabels>[0]) => fieldLabels(fields, site.defaultLocale);

  /** The pages to start from, each with the blocks it is made of, for the back office to draw it. */
  const templates = site.builder.templates.map(({ key, label: l, description, build }) => {
    const doc = site.builder.cleanDoc(build('', site.builder, site.defaultLocale));
    return {
      key,
      label: l,
      description,
      header: doc.hero.style !== 'none',
      outline: doc.sections.map((s) => s.columns.map((c) => c.map((x) => x.type))),
    };
  });

  /** A collection or a settings group under the name the client's brand gives it, in the languages it does. */
  const named = <T extends { label: Label }>(key: string, def: T): T => ({
    ...def,
    label: menuLabel(site.brand.menu, key, def.label),
  });

  /** The site definition, for the back office to build its forms and menus. */
  r.get('/schema', (_req, res) => {
    res.json({
      name: site.name,
      siteUrl: ctx.siteUrl ?? null,
      locales: site.locales,
      defaultLocale: site.defaultLocale,
      localizeByDefault: site.localizeByDefault,
      pages: site.pages,
      collections: site.collections.map((c) => named(`collection:${c.name}`, c)),
      settings: site.settings.map((s) => named(`settings:${s.key}`, s)),
      forms: site.forms,
      brand: publicBrand(site.brand),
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
        templates,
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
      canPages
        ? db.q(
            `SELECT slug, coalesce(draft_at, updated_at) AS updated_at, coalesce(draft_by, updated_by) AS updated_by
               FROM pages ORDER BY 2 DESC LIMIT 8`,
          )
        : [],
      canSubs
        ? db.q('SELECT id, type, data, status, created_at FROM submissions ORDER BY created_at DESC LIMIT 6')
        : [],
    ]);
    res.json({
      entries: entries.filter((e: any) => can(u, `collection:${e.collection}`)),
      submissions: subs,
      media: { ...media, max: ctx.maxStorage ?? null },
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

  /* ---------- settings */
  const settingPerm = (req: Request) => `settings:${param(req, 'key')}`;
  const settingsOut = async (key: string, locale?: string) => {
    const def = site.settingsDef(key) ?? fail(404, 'settings_unknown');
    const { row, data } = await store.workSettings(def.key);
    const view = store.forLocale(def.fields, data, locale);
    return {
      def,
      row,
      data,
      view,
      doc: { kind: 'settings', ref: def.key, status: statusOf(row) },
      out: { data: view, status: statusOf(row), base: fingerprint(view) },
    };
  };
  const settingsTarget = (def: { key: string; label: any }) => ({
    section: `settings:${def.key}`,
    targetId: def.key,
    targetLabel: label(site, def.label),
  });
  r.get('/settings/:key', need(ctx, settingPerm), async (req, res) => {
    res.json((await settingsOut(param(req, 'key'), editLocale(req))).out);
  });

  /** A settings group checked and passed to its hook: what a draft holds, or what goes online. */
  async function cleanSettingsGroup(
    req: Request,
    def: { key: string; label: any; fields: Field[] },
    data: any,
    live: boolean,
  ) {
    refuse(site, req, addressProblems(def.fields, data));
    const hooked = await runBefore(
      ctx,
      req,
      'settings.beforeSave',
      { key: def.key, data, published: live, user: req.admin ?? null },
      settingsTarget(def),
    );
    if (!hooked || hooked === data) return data;
    const next = store.prepareSettings(def.fields, hooked);
    refuse(site, req, addressProblems(def.fields, next));
    return next;
  }

  r.put('/settings/:key', need(ctx, settingPerm), async (req, res) => {
    const locale = editLocale(req);
    const w = await settingsOut(param(req, 'key'), locale);
    const { def, row: prev } = w;
    const b = body(req);
    await checkBase(db, b.base, w.view, w.doc);
    const merged = store.prepareSettings(def.fields, store.merge(def.fields, b.data, w.data, locale));
    const data = await cleanSettingsGroup(req, def, merged, false);
    const draft = same(store.settingsData(def.key, data), store.settingsData(def.key, prev?.data))
      ? null
      : JSON.stringify(data);
    const row = await inTx(db, async (q) => {
      const [saved] = await q(
        `INSERT INTO settings (key, draft, draft_at, draft_by) VALUES ($1, $2, now(), $3)
         ON CONFLICT (key) DO UPDATE SET draft = EXCLUDED.draft, draft_at = EXCLUDED.draft_at,
           draft_by = EXCLUDED.draft_by, version = settings.version + 1
          WHERE settings.version = $4 RETURNING *`,
        [def.key, draft, by(req), prev?.version ?? 0],
      );
      if (saved)
        await saveVersion(q, 'settings', def.key, {
          before: { data: w.data },
          beforeBy: w.doc.status.updatedBy,
          after: { data: store.settingsData(def.key, data) },
          by: by(req),
          meta: { changes: changedPaths(w.data, store.settingsData(def.key, data)), locale },
        });
      return saved;
    });
    const now = await settingsOut(def.key, locale);
    if (!row) return refuseConflict(db, now.out.base, now.doc);
    const changes = changedKeys(w.data, now.data, fieldsLabels(def.fields));
    if (changes.length)
      audit(req, req.admin, { action: 'settings.update', ...settingsTarget(def), details: { changes } });
    res.json({ ok: true, ...now.out });
  });

  r.post('/settings/:key/publish', need(ctx, settingPerm), async (req, res) => {
    const locale = editLocale(req);
    const w = await settingsOut(param(req, 'key'), locale);
    const { def, row: prev } = w;
    await checkBase(db, body(req).base, w.view, w.doc);
    if (!prev?.draft) return res.json({ ok: true, ...w.out });
    const data = await cleanSettingsGroup(req, def, prev.draft, true);
    const row = await inTx(db, async (q) => {
      const [saved] = await q(
        `UPDATE settings SET data = $2, draft = NULL, draft_at = NULL, draft_by = NULL, published_at = now(),
           updated_at = now(), updated_by = $3, version = version + 1 WHERE key = $1 AND version = $4 RETURNING *`,
        [def.key, JSON.stringify(data), by(req), prev.version],
      );
      if (saved) await markPublished(q, 'settings', def.key, { data: store.settingsData(def.key, data) }, by(req));
      return saved;
    });
    const now = await settingsOut(def.key, locale);
    if (!row) return refuseConflict(db, now.out.base, now.doc);
    ctx.hooks.after('settings.afterSave', { key: def.key, data: now.data, user: req.admin ?? null });
    audit(req, req.admin, { action: 'settings.publish', ...settingsTarget(def) });
    res.json({ ok: true, ...now.out });
  });

  r.post('/settings/:key/discard', need(ctx, settingPerm), async (req, res) => {
    const locale = editLocale(req);
    const w = await settingsOut(param(req, 'key'), locale);
    await checkBase(db, body(req).base, w.view, w.doc);
    if (w.row?.draft) {
      const done = await db.one(
        `UPDATE settings SET draft = NULL, draft_at = NULL, draft_by = NULL, version = version + 1
          WHERE key = $1 AND version = $2 RETURNING key`,
        [w.def.key, w.row.version],
      );
      if (!done) return refuseConflict(db, undefined, w.doc);
      audit(req, req.admin, { action: 'settings.discard', ...settingsTarget(w.def) });
    }
    res.json({ ok: true, ...(await settingsOut(w.def.key, locale)).out });
  });

  /* ---------- pages: the texts, the SEO and the added blocks (custom-pages.ts) are one draft, published together */
  const seoFields = site.builder.seoFields;
  /** Where the page is: changed when its texts or its blocks, in any language, are. */
  const pageStatus = (row: any, blockRows: any[]): DocStatus => {
    const all = [statusOf(row), ...blockRows.map(statusOf)];
    const latest = all.reduce((a, x) => (x.updatedAt && (!a.updatedAt || x.updatedAt > a.updatedAt) ? x : a));
    const published = all.map((x) => x.publishedAt).filter((x): x is string => !!x);
    return {
      state: all.some((x) => x.state === 'changed') ? 'changed' : 'published',
      updatedAt: latest.updatedAt,
      updatedBy: latest.updatedBy,
      publishedAt: published.length ? published.reduce((a, x) => (x > a ? x : a)) : null,
    };
  };
  const pageState = async (slug: string, locale?: string) => {
    const def = site.page(slug) ?? fail(404, 'page_unknown');
    const [w, blockRows] = await Promise.all([store.workPage(slug), blocks.rows(slug)]);
    const view = {
      data: store.forLocale(site.pageFields(slug), w.data, locale),
      seo: store.forLocale(seoFields, w.seo, locale),
    };
    const status = pageStatus(w.row, blockRows);
    const inLocale = blockRows.find((x) => x.locale === (locale ?? site.defaultLocale));
    return {
      def,
      ...w,
      view,
      blockRows,
      doc: { kind: 'page', ref: slug, status: statusOf(w.row) },
      out: { ...view, status, base: fingerprint(view), blocks: blocks.count(inLocale?.draft ?? inLocale?.sections) },
    };
  };
  /** A page as the editor reads it, with what to check in its added blocks. */
  const pageOut = (req: Request, p: Awaited<ReturnType<typeof pageState>>, locale?: string) => {
    const row = p.blockRows.find((x) => x.locale === (locale ?? site.defaultLocale));
    const sections = site.builder.cleanSections(row?.draft ?? row?.sections ?? []);
    return { ...p.out, warnings: builderWarnings(site, sections, messageLocale(site, req)) };
  };
  const pageTarget = (def: { slug: string; label: any }) => ({
    section: 'pages',
    targetId: def.slug,
    targetLabel: label(site, def.label),
  });

  r.use('/pages', need(ctx, 'pages'));
  r.get('/pages', async (req, res) => {
    const l = messageLocale(site, req);
    const [rows, blockRows] = await Promise.all([
      db.q<any>('SELECT slug, draft IS NOT NULL AS draft, draft_at, draft_by, updated_by, published_at FROM pages'),
      db.q<any>(
        'SELECT slug, locale, draft IS NOT NULL AS draft, draft_at, draft_by, updated_by, published_at FROM page_blocks',
      ),
    ]);
    res.json(
      site.pages.map((p) => {
        const status = pageStatus(
          rows.find((x) => x.slug === p.slug),
          blockRows.filter((x) => x.slug === p.slug),
        );
        return {
          slug: p.slug,
          label: labelText(p.label, l),
          route: p.route,
          group: p.group ? labelText(p.group, l) : undefined,
          sections: p.sections.length,
          blocks: p.blocks !== false,
          ...status,
        };
      }),
    );
  });
  r.get('/pages/:slug', async (req, res) => {
    const locale = editLocale(req);
    res.json(pageOut(req, await pageState(param(req, 'slug'), locale), locale));
  });

  const pageProblems = (fields: readonly Field[], data: any, seo: any) => [
    ...addressProblems(fields, data),
    ...addressProblems(seoFields, seo).map((p) => ({ ...p, labels: ['SEO', ...p.labels] })),
  ];
  /** A page's texts and SEO checked and passed to its hook: what a draft holds, or what goes online. */
  async function cleanPage(req: Request, def: { slug: string; label: any }, data: any, seo: any, live: boolean) {
    const fields = site.pageFields(def.slug);
    refuse(site, req, pageProblems(fields, data, seo));
    const hooked = await runBefore(
      ctx,
      req,
      'page.beforeSave',
      { page: def.slug, data, seo, published: live, user: req.admin ?? null },
      pageTarget(def),
    );
    if (!hooked || hooked === data) return data;
    const next = store.prepare(fields, hooked);
    refuse(site, req, addressProblems(fields, next));
    return next;
  }
  type PageState = Awaited<ReturnType<typeof pageState>>;
  /** Stores a page's draft (none when it is what is online), with a version. */
  async function savePageDraft(req: Request, w: PageState, draft: { data: any; seo: any }, locale?: string) {
    const { slug } = w.def;
    const full = { data: store.pageData(slug, draft.data), seo: draft.seo };
    const unchanged = same(full, { data: store.pageData(slug, w.row?.data), seo: w.row?.seo ?? {} });
    const before = { data: w.data, seo: w.seo };
    const paths = [
      ...changedPaths(before.data, full.data, 2),
      ...changedPaths(before.seo, full.seo).map((p) => `__seo.${p}`),
    ];
    return inTx(db, async (q) => {
      const [saved] = await q(
        `INSERT INTO pages (slug, draft, draft_at, draft_by) VALUES ($1, $2, now(), $3)
         ON CONFLICT (slug) DO UPDATE SET draft = EXCLUDED.draft, draft_at = EXCLUDED.draft_at,
           draft_by = EXCLUDED.draft_by, version = pages.version + 1
          WHERE pages.version = $4 RETURNING slug`,
        [slug, unchanged ? null : JSON.stringify(draft), by(req), w.row?.version ?? 0],
      );
      if (saved)
        await saveVersion(q, 'page', slug, {
          before,
          beforeBy: w.doc.status.updatedBy,
          after: full,
          by: by(req),
          meta: { changes: paths, locale },
        });
      return !!saved;
    });
  }

  r.put('/pages/:slug', async (req, res) => {
    const locale = editLocale(req);
    const w = await pageState(param(req, 'slug'), locale);
    const { def } = w;
    const b = body(req);
    await checkBase(db, b.base, w.view, w.doc);
    const fields = site.pageFields(def.slug);
    // what isn't sent stays as it is
    const merged = b.data === undefined ? w.data : store.prepare(fields, store.merge(fields, b.data, w.data, locale));
    const seo = b.seo === undefined ? w.seo : store.prepare(seoFields, store.merge(seoFields, b.seo, w.seo, locale));
    const data = await cleanPage(req, def, merged, seo, false);
    const saved = await savePageDraft(req, w, { data, seo }, locale);
    const now = await pageState(def.slug, locale);
    if (!saved) return refuseConflict(db, now.out.base, now.doc);
    const changes = changedKeys(
      w.data,
      now.data,
      Object.fromEntries(def.sections.map((s) => [s.key, label(site, s.label)])),
    );
    if (!same(w.seo, now.seo)) changes.push('SEO');
    if (changes.length) audit(req, req.admin, { action: 'page.update', ...pageTarget(def), details: { changes } });
    res.json({ ok: true, ...pageOut(req, now, locale) });
  });

  r.post('/pages/:slug/publish', async (req, res) => {
    const locale = editLocale(req);
    const w = await pageState(param(req, 'slug'), locale);
    const { def, row: prev } = w;
    await checkBase(db, body(req).base, w.view, w.doc);
    const pending = w.blockRows.filter((x) => x.draft);
    await blocks.checkBlocksBase(body(req).blocksBase, w.blockRows, def.slug, locale ?? site.defaultLocale);
    if (!prev?.draft && !pending.length) return res.json({ ok: true, ...pageOut(req, w, locale) });
    for (const x of pending) refuse(site, req, sectionProblems(site.builder, site.builder.cleanSections(x.draft)));
    const seo = w.seo;
    // a hook may change the data it is given instead of returning another
    const before = structuredClone(w.data);
    const checked = await cleanPage(req, def, w.data, seo, true);
    // the draft goes online as it was stored, so one that says "the design content" still follows the design
    const data = same(checked, before) ? prev?.draft?.data : checked;
    const saved = await inTx(db, async (q) => {
      if (data !== undefined) {
        const [row] = await q(
          `INSERT INTO pages (slug, data, seo, published_at, updated_by) VALUES ($1, $2, $3, now(), $4)
           ON CONFLICT (slug) DO UPDATE SET data = EXCLUDED.data, seo = EXCLUDED.seo, draft = NULL, draft_at = NULL,
             draft_by = NULL, published_at = now(), updated_at = now(), updated_by = EXCLUDED.updated_by,
             version = pages.version + 1
            WHERE pages.version = $5 RETURNING slug`,
          [def.slug, JSON.stringify(data), JSON.stringify(seo), by(req), prev?.version ?? 0],
        );
        if (!row) return false;
        await markPublished(q, 'page', def.slug, { data: store.pageData(def.slug, data), seo }, by(req));
      }
      return blocks.publishBlocks(q, def.slug, pending, by(req));
    }).catch((e) => {
      if (e === blocks.MOVED) return false;
      throw e;
    });
    const now = await pageState(def.slug, locale);
    if (!saved) return refuseConflict(db, now.out.base, now.doc);
    ctx.hooks.after('page.afterSave', { page: def.slug, data: now.data, seo: now.seo, user: req.admin ?? null });
    audit(req, req.admin, {
      action: 'page.publish',
      ...pageTarget(def),
      details: pending.length ? { blocks: pending.map((x) => x.locale) } : {},
    });
    res.json({ ok: true, ...pageOut(req, now, locale) });
  });

  r.post('/pages/:slug/discard', async (req, res) => {
    const locale = editLocale(req);
    const w = await pageState(param(req, 'slug'), locale);
    await checkBase(db, body(req).base, w.view, w.doc);
    await blocks.checkBlocksBase(body(req).blocksBase, w.blockRows, w.def.slug, locale ?? site.defaultLocale);
    if (w.out.status.state === 'changed') {
      await inTx(db, async (q) => {
        for (const table of ['pages', 'page_blocks'])
          await q(
            `UPDATE ${table} SET draft = NULL, draft_at = NULL, draft_by = NULL, version = version + 1
              WHERE slug = $1 AND draft IS NOT NULL`,
            [w.def.slug],
          );
      });
      audit(req, req.admin, { action: 'page.discard', ...pageTarget(w.def) });
    }
    res.json({ ok: true, ...pageOut(req, await pageState(w.def.slug, locale), locale) });
  });

  /** The design content as the page's draft: it goes online on Publish, like any other change. */
  r.post('/pages/:slug/reset', async (req, res) => {
    const locale = editLocale(req);
    const w = await pageState(param(req, 'slug'), locale);
    await checkBase(db, body(req).base, w.view, w.doc);
    const saved = await savePageDraft(req, w, { data: {}, seo: {} });
    const now = await pageState(w.def.slug, locale);
    if (!saved) return refuseConflict(db, now.out.base, now.doc);
    audit(req, req.admin, { action: 'page.reset', ...pageTarget(w.def) });
    res.json({ ok: true, ...now.out });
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
  /** A document as it is being worked on, in the shape of its versions. */
  async function workingDoc(kind: string, ref: string) {
    const doc = async () => {
      if (kind === 'settings') return (await store.workSettings(ref)).data;
      if (kind === 'page-blocks') {
        const row = (await blocks.rows(ref.split(':')[0]!)).find((x) => x.locale === ref.split(':')[1]);
        return { sections: site.builder.cleanSections(row?.draft ?? row?.sections) };
      }
      const table = kind === 'entry' ? 'entries' : kind === 'custom-page' ? 'custom_pages' : null;
      const row = table && (await db.one<any>(`SELECT * FROM ${table} WHERE id = $1`, [Number(ref) || 0]));
      if (!row) return null;
      return kind === 'entry' ? (row.draft ?? row.data) : blocks.pageDoc(row);
    };
    if (kind !== 'page') return { data: await doc(), seo: {} };
    const { data, seo } = await store.workPage(ref);
    return { data, seo };
  }
  r.get('/revisions/:kind/:ref', async (req, res) => {
    const kind = param(req, 'kind');
    let ref = param(req, 'ref');
    // page blocks are kept per language (D12): `<slug>?locale=xx` is the same as `<slug>:xx`
    if (kind === 'page-blocks' && !ref.includes(':')) ref = `${ref}:${editLocale(req) ?? site.defaultLocale}`;
    if (!can(req.admin, await revisionPerm(kind, ref))) fail(403, 'forbidden');
    const rows = await db.q(
      'SELECT id, created_at, created_by, data, meta FROM revisions WHERE kind = $1 AND ref = $2 ORDER BY id DESC',
      [kind, ref],
    );
    const now = canonical(await workingDoc(kind, ref));
    const shown = rows.findIndex((v) => canonical({ data: v.data, seo: v.meta.seo ?? {} }) === now);
    res.json(
      rows.map((v, i) => ({
        id: v.id,
        created_at: v.created_at,
        created_by: v.created_by,
        // null: kept by a Craeftware that didn't note it
        changes: v.meta.changes ?? null,
        locale: v.meta.locale ?? null,
        original: !!v.meta.original,
        published: v.meta.published ?? null,
        // the one the editor shows
        current: i === shown,
      })),
    );
  });
  r.get('/revision/:id', async (req, res) => {
    const rev =
      (await db.one<any>('SELECT * FROM revisions WHERE id = $1', [Number(param(req, 'id')) || 0])) ??
      fail(404, 'not_found');
    if (!can(req.admin, await revisionPerm(rev.kind, rev.ref))) fail(403, 'forbidden');
    const locale = editLocale(req);
    const { meta, ...out } = rev;
    const seo =
      rev.kind === 'page' && meta.seo !== undefined ? store.forLocale(seoFields, meta.seo, locale) : undefined;
    res.json({
      ...out,
      data: locale ? store.forLocale(await revisionFields(rev), rev.data, locale) : rev.data,
      ...(seo === undefined ? {} : { seo }),
    });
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
  for (const action of ['publish', 'unpublish', 'discard'] as const)
    r.post(
      `/collections/:name/:id/${action}`,
      collPerm,
      async (req, res) => void res.json(await actions[action](req, name(req), id(req))),
    );
  r.delete(
    '/collections/:name/:id',
    collPerm,
    async (req, res) => void res.json(await actions.remove(req, name(req), id(req))),
  );

  return r;
}

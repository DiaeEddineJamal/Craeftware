/*
 * Pages built in the back office from blocks, and blocks added to the site's own pages.
 * Lifted from Legacy's custom-pages.ts and page-blocks.ts.
 *
 * - Custom pages: one row per language version, each with its own route; the versions of one page
 *   share a `translation_group` (DECISIONS.md D7). The site gets the other versions with the page,
 *   for its language switcher.
 * - Links to a page (main menu, footer column, "see also" band on another page) are not written
 *   into the header / footer settings: they are merged in when the site reads them
 *   (`applyPlacements`), so the page keeps ownership of its links, and deleting or unpublishing
 *   the page removes them everywhere. Changing menu links also needs `settings:header`, footer
 *   links `settings:footer`.
 * - Page blocks: sections added to a site page, per page and language (DECISIONS.md D12). They
 *   travel with the page content as `_blocks`.
 * - Previews: the editor posts its unsaved document and gets a token valid two hours.
 */
import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import {
  cleanPlacements,
  labelText,
  uid,
  type CPDoc,
  type CPPlacement,
  type CPSection,
  type CustomPage,
} from '@frescokit/schema';
import type { ContentStore } from '../content.js';
import { body, fail, label, messageLocale, need, param, sendError, type Ctx, runBefore } from '../http.js';
import { builderFormWarnings } from '../privacy.js';
import { t } from '../messages.js';
import {
  cleanDocAddresses,
  cleanSectionAddresses,
  docProblems,
  refuse,
  sectionProblems,
} from '../security/addresses.js';
import { can } from '../security/rbac.js';
import { cleanContent } from '../security/sanitize.js';

const trimSlash = (r: string) => (r.length > 1 ? r.replace(/\/+$/, '') : r);
const cover = (doc: CPDoc) => (doc.seo?.image?.src ? doc.seo.image : doc.hero?.image?.src ? doc.hero.image : null);
const blockCount = (l: CPSection[]) => l.reduce((n, s) => n + s.columns.reduce((m, c) => m + c.length, 0), 0);

export type BlockStore = ReturnType<typeof blockStore>;

export function blockStore(ctx: Ctx) {
  const { db, site } = ctx;
  const b = site.builder;

  const out = (r: any): CustomPage => ({
    id: r.id,
    locale: r.locale,
    translationGroup: r.translation_group,
    route: r.route,
    title: r.title,
    published: r.published,
    doc: b.cleanDoc(r.doc),
    placements: cleanPlacements(r.placements),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by,
  });

  /** What the public gets: an unsafe address stored before is left out. */
  const publicOut = (r: any): CustomPage => {
    const p = out(r);
    return { ...p, doc: cleanDocAddresses(b, p.doc) };
  };

  /** Published custom pages (of one language), for the site's links and search. */
  const publishedPages = async (locale?: string) =>
    (
      await db.q(
        locale
          ? 'SELECT * FROM custom_pages WHERE published = true AND locale = $1 ORDER BY id'
          : 'SELECT * FROM custom_pages WHERE published = true ORDER BY id',
        locale ? [locale] : [],
      )
    ).map(publicOut);

  const publishedPage = async (route: string) => {
    const r = await db.one('SELECT * FROM custom_pages WHERE route = $1 AND published = true', [route]);
    return r ? publicOut(r) : null;
  };

  /** Sections added to a site page in one language ([] when none, or when the page cannot have any). */
  const pageBlocks = async (slug: string, locale: string): Promise<CPSection[]> => {
    const def = site.page(slug);
    if (!def || def.blocks === false) return [];
    const r = await db.one<{ sections: any }>('SELECT sections FROM page_blocks WHERE slug = $1 AND locale = $2', [
      slug,
      locale,
    ]);
    return cleanSectionAddresses(b, b.cleanSections(r?.sections));
  };

  /** Text of the visible added blocks of every page in one language, by slug, for the site search. */
  const pageBlocksText = async (locale: string): Promise<Record<string, string>> => {
    const rows = await db.q<{ slug: string; sections: any }>(
      'SELECT slug, sections FROM page_blocks WHERE locale = $1',
      [locale],
    );
    return Object.fromEntries(
      rows.map((r) => [r.slug, b.docText({ ...b.emptyDoc(), sections: b.cleanSections(r.sections) })]),
    );
  };

  /**
   * Merge the links of published pages into the header menu (`header.nav`) and the footer
   * (`footer.columns`, `footer.legal`), and list the in-page link bands.
   * TODO(frescokit): these setting shapes are Legacy's; make them configurable when a second client
   * needs a different header or footer.
   */
  function applyPlacements(header: any, footer: any, pages: CustomPage[]) {
    const h = structuredClone(header ?? {});
    const ft = structuredClone(footer ?? {});
    const nav: any[] = Array.isArray(h.nav) ? h.nav : (h.nav = []);
    const cols: any[] = Array.isArray(ft.columns) ? ft.columns : (ft.columns = []);
    const legal: any[] = Array.isArray(ft.legal) ? ft.legal : (ft.legal = []);
    const pageLinks: { route: string; href: string; label: string; text: string; image: unknown }[] = [];
    const put = (list: any[], item: any, pos: string) => (pos === 'start' ? list.unshift(item) : list.push(item));

    for (const p of pages) {
      for (const pl of p.placements) {
        const text = pl.label.trim() || p.title;
        if (pl.kind === 'header') {
          const g = pl.group
            ? nav.find((x) => x.href === pl.group) ||
              (pl.groupLabel ? nav.find((x) => x.label === pl.groupLabel) : null)
            : null;
          if (g) {
            g.items = Array.isArray(g.items) ? g.items : [];
            put(
              g.items,
              { label: text, href: p.route, small: pl.small || '', image: cover(p.doc) ?? { src: '', alt: '' } },
              pl.position,
            );
          } else {
            put(
              nav,
              {
                label: text,
                href: p.route,
                key: `cp-${p.id}`,
                mega: false,
                items: [],
                allLink: { label: '', href: '' },
              },
              pl.position,
            );
          }
        } else if (pl.kind === 'footer') {
          if (pl.column === '__legal') put(legal, { label: text, href: p.route }, pl.position);
          else {
            let c = cols.find((x) => x.title === pl.column) ?? cols[cols.length - 1];
            if (!c) cols.push((c = { title: '', links: [] }));
            c.links = Array.isArray(c.links) ? c.links : [];
            put(c.links, { label: text, href: p.route }, pl.position);
          }
        } else {
          pageLinks.push({
            route: trimSlash(pl.route),
            href: p.route,
            label: text,
            text: pl.text || p.doc.hero.lead || p.doc.seo.description || '',
            image: cover(p.doc),
          });
        }
      }
    }
    return { header: h, footer: ft, pageLinks };
  }

  return { out, publishedPages, publishedPage, pageBlocks, pageBlocksText, applyPlacements };
}

/* ------------------------------------------------------------------ admin routes */
export function customPageRoutes(ctx: Ctx, store: ContentStore, blocks: BlockStore): Router {
  const r = Router();
  const { db, site, audit } = ctx;
  const b = site.builder;
  const { out } = blocks;
  r.use(['/custom-pages', '/page-blocks'], need(ctx, 'pages'));
  const by = (req: Request) => req.admin?.email;
  const pageId = (req: Request) => Number(param(req, 'id')) || 0;
  const localeOf = (v: unknown) => (typeof v === 'string' && site.locale(v) ? v : site.defaultLocale);

  /** Why a route cannot be used (in the request's language), null when it can. */
  async function routeError(req: Request, route: string, id: number): Promise<string | null> {
    const l = messageLocale(site, req);
    const problem = b.routeProblem(route, l);
    if (problem) return problem;
    const dup = await db.one<{ title: string }>('SELECT title FROM custom_pages WHERE route = $1 AND id <> $2', [
      route,
      id,
    ]);
    return dup ? t('cpage_route_used', l, { route, title: dup.title }) : null;
  }
  const routeFail = (msg: string) => fail(400, 'bad_request', {}, { error: msg, field: 'route' });

  r.get('/custom-pages', async (req, res) => {
    const locale = typeof req.query.locale === 'string' ? req.query.locale : '';
    const rows = await db.q(
      locale
        ? 'SELECT * FROM custom_pages WHERE locale = $1 ORDER BY updated_at DESC, id DESC'
        : 'SELECT * FROM custom_pages ORDER BY updated_at DESC, id DESC',
      locale ? [locale] : [],
    );
    res.json(
      rows.map((row) => {
        const p = out(row);
        return {
          ...p,
          doc: undefined,
          sections: p.doc.sections.length,
          blocks: blockCount(p.doc.sections),
          heroStyle: p.doc.hero.style,
          image: cover(p.doc),
        };
      }),
    );
  });

  /** Where links can go, in one language: menu groups, footer columns, site pages. */
  r.get('/custom-pages/targets', async (req, res) => {
    const locale = localeOf(req.query.locale);
    const read = async (key: string) =>
      site.settingsDef(key) ? store.resolve(site.settingsDef(key)!.fields, await store.readSettings(key), locale) : {};
    const [header, footer, pages] = await Promise.all([
      read('header'),
      read('footer'),
      db.q<any>('SELECT id, route, title, published FROM custom_pages WHERE locale = $1 ORDER BY title', [locale]),
    ]);
    res.json({
      nav: (header.nav ?? []).map((g: any) => ({
        label: g.label,
        href: g.href,
        key: g.key,
        mega: !!g.mega,
        items: (g.items ?? []).map((i: any) => i.label),
      })),
      footer: {
        columns: (footer.columns ?? []).map((c: any) => ({
          title: c.title,
          links: (c.links ?? []).map((l: any) => l.label),
        })),
        legal: (footer.legal ?? []).map((l: any) => l.label),
      },
      pages: [
        // pages that are a shared layout (an article, an event) or a flow have no fixed address to link to
        ...site.pages
          .filter((p) => p.blocks !== false)
          .map((p) => ({
            route: p.route.split('?')[0],
            label: labelText(p.label, locale),
            group: p.group ? labelText(p.group, locale) : undefined,
          })),
        ...pages.map((p) => ({
          route: p.route,
          label: p.title,
          group: t('targets_new_pages', messageLocale(site, req)),
          id: p.id,
          published: p.published,
        })),
      ],
      can: { header: can(req.admin, 'settings:header'), footer: can(req.admin, 'settings:footer') },
    });
  });

  /** Live check of an address while the editor types it. */
  r.get('/custom-pages/check-route', async (req, res) => {
    const route = b.normalizeRoute(String(req.query.route ?? ''));
    res.json({ route, problem: await routeError(req, route, Number(req.query.id) || 0) });
  });

  r.post('/custom-pages/preview', async (req, res) => {
    const x = body(req);
    const token = crypto.randomBytes(18).toString('base64url');
    await db.q('DELETE FROM custom_page_previews WHERE expires_at < now()');
    await db.q(
      "INSERT INTO custom_page_previews (token, data, expires_at) VALUES ($1, $2, now() + interval '2 hours')",
      [
        token,
        JSON.stringify({
          kind: 'cpage',
          title: String(x.title ?? '').slice(0, 200),
          route: b.normalizeRoute(x.route ?? ''),
          locale: localeOf(x.locale),
          doc: cleanContent(b.cleanDoc(x.doc)),
        }),
      ],
    );
    res.json({ token });
  });

  /**
   * Create a page: `{ title, route?, locale?, template? }`, or a translation of an existing page:
   * `{ title, route?, locale, translationOf: id }` (starts from a copy of that page's content).
   */
  r.post('/custom-pages', async (req, res) => {
    const x = body(req);
    const title = String(x.title ?? '')
      .trim()
      .slice(0, 200);
    if (!title) fail(400, 'cpage_title_required', {}, { field: 'title' });
    const locale = localeOf(x.locale);
    if (x.locale !== undefined && locale !== x.locale) fail(400, 'cpage_locale_unknown', {}, { field: 'locale' });

    let group: string = crypto.randomUUID();
    let doc: CPDoc;
    let template: string | undefined;
    if (x.translationOf !== undefined) {
      const src =
        (await db.one<any>('SELECT * FROM custom_pages WHERE id = $1', [Number(x.translationOf) || 0])) ??
        fail(404, 'cpage_gone');
      if (
        await db.one('SELECT id FROM custom_pages WHERE translation_group = $1 AND locale = $2', [
          src.translation_group,
          locale,
        ])
      )
        fail(400, 'cpage_translation_exists', {}, { field: 'locale' });
      group = src.translation_group;
      doc = withFreshIds(b.cleanDoc(src.doc));
      doc.hero.title = title;
    } else {
      const tpl = b.templates.find((tp) => tp.key === x.template) ?? b.templates[0]!;
      doc = b.cleanDoc(tpl.build(title, b));
      template = label(site, tpl.label);
    }
    const route = b.normalizeRoute(x.route || title);
    const problem = await routeError(req, route, 0);
    if (problem) routeFail(problem);
    const row = await db.one<any>(
      `INSERT INTO custom_pages (locale, translation_group, route, title, published, doc, placements, created_by, updated_by)
       VALUES ($1, $2, $3, $4, false, $5, '[]'::jsonb, $6, $6) RETURNING *`,
      [locale, group, route, title, JSON.stringify(cleanContent(doc)), by(req)],
    );
    audit(req, req.admin, {
      action: x.translationOf !== undefined ? 'cpage.translate' : 'cpage.create',
      section: 'pages',
      targetId: row.id,
      targetLabel: title,
      details: { route, locale, ...(template ? { template } : {}) },
    });
    res.json(out(row));
  });

  r.get('/custom-pages/:id', async (req, res) => {
    const row = (await db.one('SELECT * FROM custom_pages WHERE id = $1', [pageId(req)])) ?? fail(404, 'cpage_gone');
    const translations = await db.q(
      'SELECT id, locale, route, title, published FROM custom_pages WHERE translation_group = $1 ORDER BY locale',
      [row.translation_group],
    );
    res.json({ ...out(row), translations });
  });

  r.put('/custom-pages/:id', async (req, res) => {
    const id = pageId(req);
    const prev = out((await db.one<any>('SELECT * FROM custom_pages WHERE id = $1', [id])) ?? fail(404, 'cpage_gone'));
    const x = body(req);
    const title = String(x.title ?? prev.title)
      .trim()
      .slice(0, 200);
    if (!title) fail(400, 'cpage_title_required', {}, { field: 'title' });
    const route = b.normalizeRoute(x.route ?? prev.route);
    const problem = await routeError(req, route, id);
    if (problem) routeFail(problem);
    const doc = cleanContent(b.cleanDoc(x.doc ?? prev.doc));
    refuse(site, req, docProblems(b, doc));
    const placements = cleanContent(cleanPlacements(x.placements ?? prev.placements));
    const published = typeof x.published === 'boolean' ? x.published : prev.published;
    if (published && !prev.published)
      await runBefore(
        ctx,
        req,
        'customPage.beforePublish',
        { id, title, route, locale: prev.locale, doc, user: req.admin ?? null },
        { section: 'pages', targetId: id, targetLabel: title },
      );

    // links in the menu or the footer change the site's appearance: they need those permissions too
    for (const [kind, key] of [
      ['header', 'header'],
      ['footer', 'footer'],
    ] as const) {
      if (!samePlacements(prev.placements, placements, kind) && !can(req.admin, `settings:${key}`))
        fail(
          403,
          'cpage_placement_perm',
          { label: label(site, site.settingsDef(key)?.label) || key },
          { field: 'placements' },
        );
    }

    await store.saveRevision(
      'custom-page',
      String(id),
      { title: prev.title, route: prev.route, published: prev.published, doc: prev.doc, placements: prev.placements },
      by(req),
    );
    let row: any;
    try {
      row = await db.one(
        `UPDATE custom_pages SET title = $1, route = $2, published = $3, doc = $4, placements = $5, updated_at = now(), updated_by = $6
         WHERE id = $7 RETURNING *`,
        [title, route, published, JSON.stringify(doc), JSON.stringify(placements), by(req), id],
      );
    } catch (e: any) {
      // another page took the address between the check and the update
      if (String(e?.code) === '23505') routeFail((await routeError(req, route, id)) ?? route);
      throw e;
    }

    const changes: string[] = [];
    if (prev.title !== title) changes.push('title');
    if (prev.route !== route) changes.push('route');
    if (JSON.stringify(prev.doc.hero) !== JSON.stringify(doc.hero)) changes.push('hero');
    if (JSON.stringify(prev.doc.sections) !== JSON.stringify(doc.sections)) changes.push('content');
    if (JSON.stringify(prev.doc.seo) !== JSON.stringify(doc.seo)) changes.push('seo');
    if (JSON.stringify(prev.placements) !== JSON.stringify(placements)) changes.push('placements');
    const target = { section: 'pages', targetId: id, targetLabel: title };
    if (published !== prev.published)
      audit(req, req.admin, { action: published ? 'cpage.publish' : 'cpage.unpublish', ...target, details: { route } });
    if (changes.length)
      audit(req, req.admin, { action: 'cpage.update', ...target, details: { changes, route, from: prev.route } });
    res.json({ ...out(row), warnings: builderFormWarnings(site, doc.sections, messageLocale(site, req)) });
  });

  r.post('/custom-pages/:id/duplicate', async (req, res) => {
    const src = out(
      (await db.one<any>('SELECT * FROM custom_pages WHERE id = $1', [pageId(req)])) ?? fail(404, 'cpage_gone'),
    );
    const suffix = t('copy_suffix', src.locale);
    const base = `${src.route}-${b.normalizeRoute(suffix).slice(1) || 'copy'}`;
    let route = base;
    for (let i = 2; await routeError(req, route, 0); i++) route = `${base}-${i}`;
    const row = await db.one<any>(
      `INSERT INTO custom_pages (locale, translation_group, route, title, published, doc, placements, created_by, updated_by)
       VALUES ($1, $2, $3, $4, false, $5, '[]'::jsonb, $6, $6) RETURNING *`,
      [
        src.locale,
        crypto.randomUUID(),
        route,
        `${src.title} (${suffix})`,
        JSON.stringify(withFreshIds(src.doc)),
        by(req),
      ],
    );
    audit(req, req.admin, {
      action: 'cpage.duplicate',
      section: 'pages',
      targetId: row.id,
      targetLabel: row.title,
      details: { from: src.title, route },
    });
    res.json(out(row));
  });

  r.delete('/custom-pages/:id', async (req, res) => {
    const prev = await db.one<any>('SELECT * FROM custom_pages WHERE id = $1', [pageId(req)]);
    if (prev) {
      await store.saveRevision('deleted-custom-page', String(prev.id), out(prev), by(req));
      await db.q('DELETE FROM custom_pages WHERE id = $1', [prev.id]);
      audit(req, req.admin, {
        action: 'cpage.delete',
        section: 'pages',
        targetId: prev.id,
        targetLabel: prev.title,
        details: { route: prev.route, locale: prev.locale },
      });
      ctx.hooks.after('customPage.afterDelete', {
        id: prev.id,
        title: prev.title,
        route: prev.route,
        locale: prev.locale,
        user: req.admin ?? null,
      });
    }
    res.json({ ok: true });
  });

  /* ---------- blocks added to the site's pages, per language */
  const blockTarget = (req: Request) => {
    const def = site.page(param(req, 'slug'));
    if (!def || def.blocks === false) fail(404, 'blocks_not_allowed');
    return { def: def!, locale: localeOf(req.query.locale) };
  };
  const blocksOut = (def: NonNullable<ReturnType<typeof site.page>>, locale: string, row: any) => ({
    slug: def.slug,
    locale,
    label: labelText(def.label, locale),
    route: def.route.split('?')[0],
    sections: b.cleanSections(row?.sections),
    updatedAt: row?.updated_at ?? null,
    updatedBy: row?.updated_by ?? null,
  });
  const readBlocks = (slug: string, locale: string) =>
    db.one('SELECT * FROM page_blocks WHERE slug = $1 AND locale = $2', [slug, locale]);

  r.get('/page-blocks/:slug', async (req, res) => {
    const { def, locale } = blockTarget(req);
    res.json(blocksOut(def, locale, await readBlocks(def.slug, locale)));
  });
  r.put('/page-blocks/:slug', async (req, res) => {
    const { def, locale } = blockTarget(req);
    const sections = cleanContent(b.cleanSections(body(req).sections));
    refuse(site, req, sectionProblems(b, sections));
    const prev = await readBlocks(def.slug, locale);
    const before = b.cleanSections(prev?.sections);
    if (JSON.stringify(before) === JSON.stringify(sections)) return res.json(blocksOut(def, locale, prev));
    if (prev) await store.saveRevision('page-blocks', `${def.slug}:${locale}`, { sections: before }, by(req));
    const row = await db.one(
      `INSERT INTO page_blocks (slug, locale, sections, updated_at, updated_by) VALUES ($1, $2, $3, now(), $4)
       ON CONFLICT (slug, locale) DO UPDATE SET sections = EXCLUDED.sections, updated_at = now(), updated_by = EXCLUDED.updated_by
       RETURNING *`,
      [def.slug, locale, JSON.stringify(sections), by(req)],
    );
    audit(req, req.admin, {
      action: 'page.blocks',
      section: 'pages',
      targetId: def.slug,
      targetLabel: label(site, def.label),
      details: { locale, sections: sections.length, blocks: blockCount(sections), before: before.length },
    });
    res.json({
      ...blocksOut(def, locale, row),
      warnings: builderFormWarnings(site, sections, messageLocale(site, req)),
    });
  });

  return r;
}

/* ------------------------------------------------------------------ public routes */
export function publicCustomPageRoutes(ctx: Ctx, blocks: BlockStore): Router {
  const r = Router();
  const { db, site } = ctx;
  const b = site.builder;

  r.get('/custom-pages/resolve', async (req, res) => {
    const route = trimSlash(b.normalizeRoute(String(req.query.path ?? '')));
    const page = (route && (await blocks.publishedPage(route))) || fail(404, 'not_found');
    // the other published language versions, for the site's language switcher
    const translations = await db.q(
      'SELECT locale, route, title FROM custom_pages WHERE translation_group = $1 AND published = true AND id <> $2 ORDER BY locale',
      [page.translationGroup, page.id],
    );
    res.setHeader('Content-Language', page.locale);
    // the public gets the page, not who edited it or where its blocks are placed in the back office
    const { updatedBy: _by, createdAt: _at, placements: _pl, ...pub } = page;
    res.json({ ...pub, dir: site.locale(page.locale)?.dir ?? 'ltr', translations });
  });

  r.get('/custom-pages/preview/:token', async (req, res) => {
    const row = await db.one<any>('SELECT data FROM custom_page_previews WHERE token = $1 AND expires_at > now()', [
      param(req, 'token').slice(0, 80),
    ]);
    if (row?.data?.kind !== 'cpage') return sendError(ctx, req, res, 404, 'preview_expired');
    res.json({
      ...row.data,
      doc: cleanDocAddresses(b, b.cleanDoc(row.data.doc)),
      placements: [],
      dir: site.locale(row.data.locale)?.dir ?? 'ltr',
    });
  });

  return r;
}

/** Fresh section and block ids, so a copy never shares ids with the original. */
function withFreshIds(doc: CPDoc): CPDoc {
  return {
    ...doc,
    sections: doc.sections.map((s) => ({
      ...s,
      id: uid('s'),
      columns: s.columns.map((c) => c.map((x) => ({ ...x, id: uid('b') }))),
    })),
  };
}

function samePlacements(a: CPPlacement[], b: CPPlacement[], kind: string) {
  const strip = (l: CPPlacement[]) =>
    JSON.stringify(l.filter((p) => p.kind === kind).map(({ id: _id, ...rest }) => rest));
  return strip(a) === strip(b);
}

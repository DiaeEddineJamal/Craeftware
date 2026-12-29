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
 * - Drafts (drafts.ts): what is saved goes online on Publish. A built page's title, address, content
 *   and links are one draft; page blocks are published with their page (content.ts).
 * - Previews: preview.ts.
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
  type Field,
} from '@craeftware/schema';
import type { ContentStore } from '../content.js';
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
  type Run,
} from '../drafts.js';
import type { PreviewStore } from './preview.js';
import { body, fail, label, messageLocale, need, param, sendError, type Ctx, runBefore } from '../http.js';
import { builderWarnings } from '../privacy.js';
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

  /** A built page's document: its title, address, content and links, from its draft when it has one. */
  const pageDoc = (r: any) => {
    const d = r.draft ?? r;
    return {
      title: d.title as string,
      route: d.route as string,
      doc: b.cleanDoc(d.doc),
      placements: cleanPlacements(d.placements),
    };
  };

  /** What the back office gets: the draft, where it is, and what an editor sends back (`base`). */
  const adminOut = (r: any) => {
    const d = pageDoc(r);
    const status = statusOf(r);
    return {
      ...out(r),
      ...d,
      updatedAt: status.updatedAt,
      updatedBy: status.updatedBy,
      status,
      base: fingerprint(d),
      /** The address online, while the draft may have another. */
      liveRoute: r.published ? (r.route as string) : null,
    };
  };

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

  /* ---------- blocks of the site's pages, as drafts */
  /** Every language's row of a page's added blocks. */
  const rows = (slug: string) => db.q<any>('SELECT * FROM page_blocks WHERE slug = $1', [slug]);
  const count = (sections: unknown) => blockCount(b.cleanSections(sections));
  const blocksDoc = (row: any) => ({ sections: b.cleanSections(row?.draft ?? row?.sections) });
  const blocksRef = (slug: string, locale: string, row: any) => ({
    kind: 'page-blocks',
    ref: `${slug}:${locale}`,
    status: statusOf(row),
  });
  /** The blocks an editor has on screen are still the ones stored, in the language edited. */
  const checkBlocksBase = (given: unknown, all: any[], slug: string, locale: string) => {
    const row = all.find((x) => x.locale === locale);
    return checkBase(db, given, blocksDoc(row).sections, blocksRef(slug, locale, row));
  };
  /** Thrown to undo a publication when someone saved in the meantime. */
  const MOVED = new Error('changed since it was read');
  const publishBlocks = async (q: Run, slug: string, pending: any[], by?: string) => {
    for (const x of pending) {
      const sections = b.cleanSections(x.draft);
      const [done] = await q(
        `UPDATE page_blocks SET sections = $1, draft = NULL, draft_at = NULL, draft_by = NULL, published_at = now(),
           updated_at = now(), updated_by = $2, version = version + 1
          WHERE slug = $3 AND locale = $4 AND version = $5 RETURNING slug`,
        [JSON.stringify(sections), by ?? null, slug, x.locale, x.version],
      );
      if (!done) throw MOVED;
      await markPublished(q, 'page-blocks', `${slug}:${x.locale}`, { data: { sections } }, by);
    }
    return true;
  };

  /**
   * Where a site's menu and footer hold links, read from its own settings: a project made by the
   * wizard has a flat list of footer links, another has columns and legal links. A menu whose items
   * have no list of their own takes links at its top level only.
   */
  const shape = (() => {
    const lists = (key: string) =>
      (site.settingsDef(key)?.fields ?? []).filter((x): x is Extract<Field, { type: 'list' }> => x.type === 'list');
    const has = (l: { fields: Field[] }, name: string) => l.fields.some((x) => x.name === name);
    const links = (l: { fields: Field[] }) => has(l, 'href') && has(l, 'label');
    const nav = lists('header').find((l) => l.name === 'nav');
    return {
      nav: !!nav && links(nav),
      groups: !!nav && has(nav, 'items'),
      columns: lists('footer').some((l) => l.name === 'columns'),
      /** The footer's flat lists of links: `links`, `legal`… */
      flat: lists('footer').filter(links),
    };
  })();

  /**
   * Merge the links of published pages into the header menu (`header.nav`) and the footer (its
   * columns or its lists of links, as the site declares them), and list the in-page link bands. A
   * footer link's `column` is a column's title, or `__<list>` for a flat list.
   */
  function applyPlacements(header: any, footer: any, pages: CustomPage[]) {
    const h = structuredClone(header ?? {});
    const ft = structuredClone(footer ?? {});
    const nav: any[] = Array.isArray(h.nav) ? h.nav : (h.nav = []);
    const list = (key: string): any[] => (Array.isArray(ft[key]) ? ft[key] : (ft[key] = []));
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
          const named = shape.flat.find((l) => `__${l.name}` === pl.column);
          // a place this footer doesn't have: its columns, else its first list of links
          const flat = named ?? (shape.columns ? undefined : shape.flat[0]);
          if (flat) put(list(flat.name), { label: text, href: p.route }, pl.position);
          else if (shape.columns) {
            const cols = list('columns');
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

  return {
    out,
    publicOut,
    pageDoc,
    adminOut,
    publishedPages,
    publishedPage,
    pageBlocks,
    pageBlocksText,
    rows,
    count,
    blocksDoc,
    blocksRef,
    checkBlocksBase,
    publishBlocks,
    MOVED,
    shape,
    applyPlacements,
  };
}

/* ------------------------------------------------------------------ admin routes */
export function customPageRoutes(ctx: Ctx, store: ContentStore, blocks: BlockStore): Router {
  const r = Router();
  const { db, site, audit } = ctx;
  const b = site.builder;
  const { adminOut, pageDoc, shape } = blocks;
  r.use(['/custom-pages', '/page-blocks'], need(ctx, 'pages'));
  const by = (req: Request) => req.admin?.email;
  const pageId = (req: Request) => Number(param(req, 'id')) || 0;
  const localeOf = (v: unknown) => (typeof v === 'string' && site.locale(v) ? v : site.defaultLocale);

  /** Why a route cannot be used (in the request's language), null when it can. */
  async function routeError(req: Request, route: string, id: number): Promise<string | null> {
    const l = messageLocale(site, req);
    const problem = b.routeProblem(route, l);
    if (problem) return problem;
    // the addresses online, and the ones drafts will take
    const dup = await db.one<{ title: string }>(
      `SELECT coalesce(draft->>'title', title) AS title FROM custom_pages
        WHERE (route = $1 OR draft->>'route' = $1) AND id <> $2`,
      [route, id],
    );
    return dup ? t('cpage_route_used', l, { route, title: dup.title }) : null;
  }
  const routeFail = (msg: string) => fail(400, 'bad_request', {}, { error: msg, field: 'route' });

  r.get('/custom-pages', async (req, res) => {
    const locale = typeof req.query.locale === 'string' ? req.query.locale : '';
    const rows = await db.q(
      locale
        ? 'SELECT * FROM custom_pages WHERE locale = $1 ORDER BY coalesce(draft_at, updated_at) DESC, id DESC'
        : 'SELECT * FROM custom_pages ORDER BY coalesce(draft_at, updated_at) DESC, id DESC',
      locale ? [locale] : [],
    );
    res.json(
      rows.map((row) => {
        const p = adminOut(row);
        return {
          ...p,
          base: undefined,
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
      // the menu's groups a link can go under; none when this site's menu has one level
      nav: (shape.groups ? (header.nav ?? []) : []).map((g: any) => ({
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
        lists: shape.flat.map((l) => ({
          column: `__${l.name}`,
          label: labelText(l.label, messageLocale(site, req)),
          links: (footer[l.name] ?? []).map((x: any) => x.label),
        })),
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
      can: {
        header: shape.nav && can(req.admin, 'settings:header'),
        footer: (shape.columns || shape.flat.length > 0) && can(req.admin, 'settings:footer'),
      },
    });
  });

  /** Live check of an address while the editor types it. */
  r.get('/custom-pages/check-route', async (req, res) => {
    const route = b.normalizeRoute(String(req.query.route ?? ''));
    res.json({ route, problem: await routeError(req, route, Number(req.query.id) || 0) });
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
      doc = withFreshIds(pageDoc(src).doc);
      doc.hero.title = title;
    } else {
      const tpl = b.templates.find((tp) => tp.key === x.template) ?? b.templates[0]!;
      doc = b.cleanDoc(tpl.build(title, b, locale));
      template = label(site, tpl.label);
    }
    const route = b.normalizeRoute(x.route || title);
    const problem = await routeError(req, route, 0);
    if (problem) routeFail(problem);
    const row = await inTx(db, async (q) => {
      const [saved] = await q(
        `INSERT INTO custom_pages (locale, translation_group, route, title, published, doc, placements, created_by, updated_by)
         VALUES ($1, $2, $3, $4, false, $5, '[]'::jsonb, $6, $6) RETURNING *`,
        [locale, group, route, title, JSON.stringify(cleanContent(doc)), by(req)],
      );
      await saveVersion(q, 'custom-page', String(saved.id), {
        before: null,
        after: { data: pageDoc(saved) },
        by: by(req),
        meta: { changes: [], locale },
      });
      return saved;
    });
    audit(req, req.admin, {
      action: x.translationOf !== undefined ? 'cpage.translate' : 'cpage.create',
      section: 'pages',
      targetId: row.id,
      targetLabel: title,
      details: { route, locale, ...(template ? { template } : {}) },
    });
    res.json(adminOut(row));
  });

  r.get('/custom-pages/:id', async (req, res) => {
    const row = (await db.one('SELECT * FROM custom_pages WHERE id = $1', [pageId(req)])) ?? fail(404, 'cpage_gone');
    const translations = await db.q(
      `SELECT id, locale, coalesce(draft->>'route', route) AS route, coalesce(draft->>'title', title) AS title, published
         FROM custom_pages WHERE translation_group = $1 ORDER BY locale`,
      [row.translation_group],
    );
    const out = adminOut(row);
    const warnings = builderWarnings(site, out.doc.sections, messageLocale(site, req), out.doc.hero);
    res.json({ ...out, translations, warnings });
  });

  const findPage = async (id: number) =>
    (await db.one<any>('SELECT * FROM custom_pages WHERE id = $1', [id])) ?? fail(404, 'cpage_gone');
  const pageRef = (row: any) => ({ kind: 'custom-page', ref: String(row.id), status: statusOf(row) });

  /** Links in the menu or the footer change the site's appearance: they need those permissions too. */
  const checkPlacements = (req: Request, before: CPPlacement[], after: CPPlacement[]) => {
    for (const key of ['header', 'footer'] as const)
      if (!samePlacements(before, after, key) && !can(req.admin, `settings:${key}`))
        fail(
          403,
          'cpage_placement_perm',
          { label: label(site, site.settingsDef(key)?.label) || key },
          { field: 'placements' },
        );
  };

  /**
   * Stores a built page. `go`: 'live' puts it online, 'offline' takes it off, nothing keeps it
   * where it is: a change to a page online is then a draft.
   */
  async function writePage(req: Request, x: Record<string, any>, go?: 'live' | 'offline') {
    const id = pageId(req);
    const prev = await findPage(id);
    const before = pageDoc(prev);
    await checkBase(db, body(req).base, before, pageRef(prev));
    // taking a page off the site is always possible, whatever became wrong in it since it was saved
    const asIs = go === 'offline' && ['title', 'route', 'doc', 'placements'].every((k) => x[k] === undefined);
    const title = String(x.title ?? before.title)
      .trim()
      .slice(0, 200);
    if (!title) fail(400, 'cpage_title_required', {}, { field: 'title' });
    let route = b.normalizeRoute(x.route ?? before.route);
    const problem = await routeError(req, route, id);
    // an address drafted here and taken by another page since: this one keeps the address it had
    if (problem && asIs) route = prev.route;
    else if (problem) routeFail(problem);
    const doc = cleanContent(b.cleanDoc(x.doc ?? before.doc));
    if (!asIs) refuse(site, req, docProblems(b, doc));
    const placements = cleanContent(cleanPlacements(x.placements ?? before.placements));
    checkPlacements(req, before.placements, placements);
    const live = go === 'live';
    // publishing puts links someone else drafted in the menu: it needs the same permissions
    if (live) checkPlacements(req, prev.published ? cleanPlacements(prev.placements) : [], placements);
    const target = { section: 'pages', targetId: id, targetLabel: title };
    if (live && !prev.published)
      await runBefore(
        ctx,
        req,
        'customPage.beforePublish',
        { id, title, route, locale: prev.locale, doc, user: req.admin ?? null },
        target,
      );

    const after = { title, route, doc, placements };
    const online = { ...pageDoc({ ...prev, draft: null }) };
    const asDraft = prev.published && !go;
    let row: any;
    try {
      row = await inTx(db, async (q) => {
        const [saved] = asDraft
          ? await q(
              `UPDATE custom_pages SET draft = $1, draft_at = now(), draft_by = $2, version = version + 1
                WHERE id = $3 AND version = $4 RETURNING *`,
              [same(after, online) ? null : JSON.stringify(after), by(req), id, prev.version],
            )
          : await q(
              `UPDATE custom_pages SET title = $1, route = $2, doc = $3, placements = $4, published = $5, draft = NULL,
                 draft_at = NULL, draft_by = NULL, published_at = CASE WHEN $5 THEN now() ELSE published_at END,
                 updated_at = now(), updated_by = $6, version = version + 1
                WHERE id = $7 AND version = $8 RETURNING *`,
              [title, route, JSON.stringify(doc), JSON.stringify(placements), live, by(req), id, prev.version],
            );
        if (!saved) return null;
        await saveVersion(q, 'custom-page', String(id), {
          before: { data: before },
          beforeBy: statusOf(prev).updatedBy,
          after: { data: after },
          by: by(req),
          meta: { changes: pageChanges(before, after), locale: prev.locale },
        });
        if (live) await markPublished(q, 'custom-page', String(id), { data: after }, by(req));
        return saved;
      });
    } catch (e: any) {
      // another page took the address between the check and the update
      if (String(e?.code) === '23505') routeFail((await routeError(req, route, id)) ?? route);
      throw e;
    }
    if (!row) {
      const now = await findPage(id);
      return refuseConflict(db, adminOut(now).base, pageRef(now));
    }

    const changes = pageChanges(before, after).map((p) => p.split('.')[0]!);
    if (changes.length)
      audit(req, req.admin, {
        action: 'cpage.update',
        ...target,
        details: { changes: [...new Set(changes)], route, from: before.route },
      });
    if (live) audit(req, req.admin, { action: 'cpage.publish', ...target, details: { route } });
    if (go === 'offline' && prev.published)
      audit(req, req.admin, { action: 'cpage.unpublish', ...target, details: { route } });
    return { ...adminOut(row), warnings: builderWarnings(site, doc.sections, messageLocale(site, req), doc.hero) };
  }

  /** Saves a draft; `published` true or false publishes the page, or takes it off, at once. */
  r.put('/custom-pages/:id', async (req, res) => {
    const x = body(req);
    res.json(await writePage(req, x, x.published === true ? 'live' : x.published === false ? 'offline' : undefined));
  });
  r.post('/custom-pages/:id/publish', async (req, res) => void res.json(await writePage(req, {}, 'live')));
  r.post('/custom-pages/:id/unpublish', async (req, res) => void res.json(await writePage(req, {}, 'offline')));
  r.post('/custom-pages/:id/discard', async (req, res) => {
    const prev = await findPage(pageId(req));
    await checkBase(db, body(req).base, pageDoc(prev), pageRef(prev));
    if (!prev.draft) return res.json(adminOut(prev));
    const row =
      (await db.one<any>(
        `UPDATE custom_pages SET draft = NULL, draft_at = NULL, draft_by = NULL, version = version + 1
          WHERE id = $1 AND version = $2 RETURNING *`,
        [prev.id, prev.version],
      )) ?? (await refuseConflict(db, undefined, pageRef(prev)));
    audit(req, req.admin, { action: 'cpage.discard', section: 'pages', targetId: row.id, targetLabel: row.title });
    res.json(adminOut(row));
  });

  r.post('/custom-pages/:id/duplicate', async (req, res) => {
    const src = adminOut(await findPage(pageId(req)));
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
    res.json(adminOut(row));
  });

  /** To the bin (bin.ts). */
  r.delete('/custom-pages/:id', async (req, res) => {
    const prev = await db.one<any>('SELECT * FROM custom_pages WHERE id = $1', [pageId(req)]);
    if (prev) {
      await inTx(db, async (q) => {
        await toBin(q, 'deleted-custom-page', String(prev.id), { ...blocks.out(prev), ...pageDoc(prev) }, by(req), {
          id: prev.id,
          published_at: prev.published_at,
        });
        await q('DELETE FROM custom_pages WHERE id = $1', [prev.id]);
      });
      audit(req, req.admin, {
        action: 'cpage.delete',
        section: 'pages',
        targetId: prev.id,
        targetLabel: pageDoc(prev).title,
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
  /** `status` is the page's: its texts and its blocks, in every language, go online together. */
  const blocksOut = async (def: NonNullable<ReturnType<typeof site.page>>, locale: string) => {
    const [all, page] = await Promise.all([blocks.rows(def.slug), store.workPage(def.slug)]);
    const row = all.find((x) => x.locale === locale);
    const { sections } = blocks.blocksDoc(row);
    const mine = statusOf(row);
    return {
      row,
      sections,
      base: fingerprint(sections),
      out: {
        slug: def.slug,
        locale,
        label: labelText(def.label, locale),
        route: def.route.split('?')[0],
        sections,
        base: fingerprint(sections),
        status: { ...mine, state: page.row?.draft || all.some((x) => x.draft) ? 'changed' : 'published' },
      },
    };
  };

  r.get('/page-blocks/:slug', async (req, res) => {
    const { def, locale } = blockTarget(req);
    const { out, sections } = await blocksOut(def, locale);
    res.json({ ...out, warnings: builderWarnings(site, sections, messageLocale(site, req)) });
  });
  /** Saves a draft; it goes online with its page (`POST /pages/:slug/publish`). */
  r.put('/page-blocks/:slug', async (req, res) => {
    const { def, locale } = blockTarget(req);
    const sections = cleanContent(b.cleanSections(body(req).sections));
    refuse(site, req, sectionProblems(b, sections));
    const prev = await blocksOut(def, locale);
    await checkBase(db, body(req).base, prev.sections, blocks.blocksRef(def.slug, locale, prev.row));
    const before = prev.sections;
    if (same(before, sections)) return res.json(prev.out);
    const live = b.cleanSections(prev.row?.sections);
    const saved = await inTx(db, async (q) => {
      const [row] = await q(
        `INSERT INTO page_blocks (slug, locale, draft, draft_at, draft_by) VALUES ($1, $2, $3, now(), $4)
         ON CONFLICT (slug, locale) DO UPDATE SET draft = EXCLUDED.draft, draft_at = EXCLUDED.draft_at,
           draft_by = EXCLUDED.draft_by, version = page_blocks.version + 1
          WHERE page_blocks.version = $5 RETURNING slug`,
        [def.slug, locale, same(live, sections) ? null : JSON.stringify(sections), by(req), prev.row?.version ?? 0],
      );
      if (row)
        await saveVersion(q, 'page-blocks', `${def.slug}:${locale}`, {
          before: { data: { sections: before } },
          beforeBy: statusOf(prev.row).updatedBy,
          after: { data: { sections } },
          by: by(req),
          meta: { changes: ['sections'], locale },
        });
      return !!row;
    });
    const now = await blocksOut(def, locale);
    if (!saved) return refuseConflict(db, now.base, blocks.blocksRef(def.slug, locale, now.row));
    audit(req, req.admin, {
      action: 'page.blocks',
      section: 'pages',
      targetId: def.slug,
      targetLabel: label(site, def.label),
      details: { locale, sections: sections.length, blocks: blockCount(sections), before: before.length },
    });
    res.json({ ...now.out, warnings: builderWarnings(site, sections, messageLocale(site, req)) });
  });

  return r;
}

/* ------------------------------------------------------------------ public routes */
export function publicCustomPageRoutes(ctx: Ctx, blocks: BlockStore, previews: PreviewStore): Router {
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

  /** A built page before it is saved, for the site's preview address (`builder.previewRoute`). */
  r.get('/custom-pages/preview/:token', async (req, res) => {
    const p = await previews.read(res, param(req, 'token'));
    if (p?.kind !== 'custom-page') return sendError(ctx, req, res, 404, 'preview_expired');
    res.json({
      kind: 'cpage',
      title: p.page.title,
      route: p.page.route,
      locale: p.locale,
      doc: cleanDocAddresses(b, b.cleanDoc(p.page.doc)),
      placements: [],
      dir: site.locale(p.locale)?.dir ?? 'ltr',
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

type PageDoc = { title: string; route: string; doc: CPDoc; placements: CPPlacement[] };
/** What changed in a built page, as the history says it: `title`, `hero.title`, `sections`, `__seo.title`, `placements`. */
const pageChanges = (a: PageDoc, z: PageDoc) => [
  ...(a.title === z.title ? [] : ['title']),
  ...(a.route === z.route ? [] : ['route']),
  ...changedPaths({ hero: a.doc.hero }, { hero: z.doc.hero }, 2),
  ...(same(a.doc.sections, z.doc.sections) ? [] : ['sections']),
  ...changedPaths(a.doc.seo, z.doc.seo).map((p) => `__seo.${p}`),
  ...(same(a.placements, z.placements) ? [] : ['placements']),
];

function samePlacements(a: CPPlacement[], b: CPPlacement[], kind: string) {
  const strip = (l: CPPlacement[]) =>
    JSON.stringify(l.filter((p) => p.kind === kind).map(({ id: _id, ...rest }) => rest));
  return strip(a) === strip(b);
}

/*
 * The public API the site reads (lifted from Legacy's server.ts). Everything is returned in one
 * language: `?locale=`, else the Accept-Language header, else the site's default language
 * (each value falls back to the default language when it has no translation).
 */
import {
  isSafeAddress,
  labelText,
  plainText,
  searchNorm,
  withDefaults,
  type CollectionDef,
  type Site,
} from '@frescokit/schema';
import { Router, type Request, type Response } from 'express';
import type { ContentStore } from '../content.js';
import { contentLocale, fail, param, type Ctx } from '../http.js';
import { t } from '../messages.js';
import { plain } from '../security/audit.js';
import type { BlockStore } from './custom-pages.js';

/** Resolve the request's language and say so in the response headers. */
function useLocale(site: Site, req: Request, res: Response) {
  const locale = contentLocale(site, req);
  res.setHeader('Content-Language', locale);
  res.vary('Accept-Language');
  return { locale, dir: site.locale(locale)?.dir ?? 'ltr' };
}

export function publicRoutes(ctx: Ctx, store: ContentStore, blocks: BlockStore): Router {
  const r = Router();
  const { db, site } = ctx;

  /** An entry in one language, as the site gets it. */
  const entry = (def: CollectionDef, row: any, locale: string) => ({
    ...store.resolve(def.fields, row.data, locale),
    id: row.id,
    slug: row.slug ?? row.data?.slug,
  });

  /** Public settings, the header and footer with the links of custom pages merged in, the "see also" bands. */
  r.get('/bootstrap', async (req, res) => {
    const { locale, dir } = useLocale(site, req, res);
    const publicDefs = site.settings.filter((s) => s.public);
    const [values, pages] = await Promise.all([
      Promise.all(publicDefs.map(async (s) => store.resolve(s.fields, await store.readSettings(s.key), locale))),
      blocks.publishedPages(locale),
    ]);
    const settings: Record<string, any> = Object.fromEntries(publicDefs.map((s, i) => [s.key, values[i]]));
    const { header, footer, pageLinks } = blocks.applyPlacements(settings.header, settings.footer, pages);
    if (settings.header) settings.header = header;
    if (settings.footer) settings.footer = footer;
    res.json({
      locale,
      dir,
      defaultLocale: site.defaultLocale,
      locales: site.locales,
      brand: site.brand,
      settings,
      pageLinks,
    });
  });

  /** Unsaved content sent by the back-office editor for its live preview (?draft=<token>, valid two hours). */
  async function pageDraft(slug: string, token: unknown): Promise<any | null> {
    if (typeof token !== 'string' || !token) return null;
    const row = await db.one<any>('SELECT data FROM custom_page_previews WHERE token = $1 AND expires_at > now()', [
      token.slice(0, 80),
    ]);
    return row?.data?.kind === 'page' && row.data.slug === slug ? row.data.data : null;
  }

  r.get('/pages/:slug', async (req, res) => {
    const def = site.page(param(req, 'slug')) ?? fail(404, 'page_unknown');
    const { locale, dir } = useLocale(site, req, res);
    const [page, added, draft] = await Promise.all([
      store.readPage(def.slug),
      blocks.pageBlocks(def.slug, locale),
      pageDraft(def.slug, req.query.draft),
    ]);
    const data = store.resolve(site.pageFields(def.slug), draft ?? page.data, locale);
    res.json({
      slug: def.slug,
      locale,
      dir,
      // sections added in the back office travel with the content
      data: added.length ? { ...data, _blocks: added } : data,
      seo: store.resolve(site.builder.seoFields, page.seo, locale),
      updatedAt: page.updatedAt,
    });
  });

  r.get('/collections/:name', async (req, res) => {
    const def = site.collection(param(req, 'name')) ?? fail(404, 'collection_unknown');
    const { locale } = useLocale(site, req, res);
    const rows = await db.q(
      'SELECT * FROM entries WHERE collection = $1 AND published = true ORDER BY sort ASC, id ASC',
      [def.name],
    );
    res.json(rows.map((row) => entry(def, row, locale)));
  });

  r.get('/collections/:name/:slug', async (req, res) => {
    const def = site.collection(param(req, 'name')) ?? fail(404, 'collection_unknown');
    const { locale } = useLocale(site, req, res);
    const row =
      (await db.one('SELECT * FROM entries WHERE collection = $1 AND slug = $2 AND published = true', [
        def.name,
        param(req, 'slug'),
      ])) ?? fail(404, 'not_found');
    res.json(entry(def, row, locale));
  });

  r.get('/search', async (req, res) => {
    const { locale } = useLocale(site, req, res);
    const query = searchNorm(String(req.query.q ?? '').trim());
    if (!query) return res.json([]);
    const hits: { type: string; title: string; href: string; excerpt: string }[] = [];

    const rows = await db.q<any>('SELECT * FROM entries WHERE published = true ORDER BY sort, id');
    for (const row of rows) {
      const def = site.collection(row.collection);
      if (!def) continue;
      const data = store.resolve(def.fields, row.data, locale);
      const title = plain(data[def.titleField], 300);
      if (!searchNorm(title + ' ' + plainText(def.fields, data)).includes(query)) continue;
      const slug = row.slug || data.slug || '';
      const excerpt = (def.excerptFields ?? []).map((k) => plain(data[k], 160)).find(Boolean) ?? '';
      hits.push({
        type: labelText(def.searchLabel ?? def.singular, locale),
        title,
        href: def.route
          ? def.route.replace(':slug', encodeURIComponent(slug))
          : (def.hrefField && safeHref(data[def.hrefField])) || '/',
        excerpt,
      });
    }

    const [pageRows, added] = await Promise.all([
      db.q<any>('SELECT slug, data FROM pages'),
      blocks.pageBlocksText(locale),
    ]);
    for (const def of site.pages) {
      const saved = pageRows.find((p) => p.slug === def.slug)?.data;
      const fields = site.pageFields(def.slug);
      const data = store.resolve(fields, withDefaults(def.defaults, saved), locale);
      const title = labelText(def.label, locale);
      if (searchNorm(`${title} ${plainText(fields, data)} ${added[def.slug] ?? ''}`).includes(query))
        hits.push({ type: t('search_page', locale), title, href: def.route.split('?')[0]!, excerpt: '' });
    }

    for (const p of await blocks.publishedPages(locale)) {
      if (searchNorm(p.title + ' ' + site.builder.docText(p.doc)).includes(query))
        hits.push({
          type: t('search_page', locale),
          title: p.title,
          href: p.route,
          excerpt: plain(p.doc.hero.lead || p.doc.seo.description, 160),
        });
    }

    const titleHit = (x: { title: string }) => (searchNorm(x.title).includes(query) ? 0 : 1);
    hits.sort((a, b) => titleHit(a) - titleHit(b));
    res.json(hits.slice(0, Math.min(Math.max(Number(req.query.limit) || 40, 1), 100)));
  });

  return r;
}

/** An editor-typed address for a search result: a url field or a link field, never a script URL. */
function safeHref(value: unknown): string | undefined {
  const href = typeof value === 'string' ? value : (value as { href?: unknown } | null)?.href;
  if (typeof href !== 'string') return undefined;
  const h = href.trim();
  return isSafeAddress(h) && /^(\/|#|https?:\/\/|mailto:)/i.test(h) ? h : undefined;
}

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
} from '@craeftware/schema';
import { Router, type Request, type Response } from 'express';
import { publicBrand } from '../brand.js';
import type { ContentStore } from '../content.js';
import { contentLocale, fail, param, type Ctx } from '../http.js';
import { t } from '../messages.js';
import { cleanSectionAddresses } from '../security/addresses.js';
import { plain } from '../security/audit.js';
import type { BlockStore } from './custom-pages.js';
import type { Preview, PreviewStore } from './preview.js';

/** Resolve the request's language and say so in the response headers. A preview's is the one being edited. */
function useLocale(site: Site, req: Request, res: Response, preview?: Preview | null) {
  const asked = typeof req.query.locale === 'string' ? site.locale(req.query.locale) : undefined;
  const locale = !asked && preview ? preview.locale : contentLocale(site, req);
  res.setHeader('Content-Language', locale);
  res.vary('Accept-Language');
  return { locale, dir: site.locale(locale)?.dir ?? 'ltr' };
}

export function publicRoutes(ctx: Ctx, store: ContentStore, blocks: BlockStore, previews: PreviewStore): Router {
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
    const preview = await previews.read(res, req.query.draft);
    const { locale, dir } = useLocale(site, req, res, preview);
    const publicDefs = site.settings.filter((s) => s.public);
    const value = async (key: string) =>
      preview?.kind === 'settings' && preview.key === key
        ? store.settingsData(key, preview.data)
        : store.readSettings(key);
    const [values, published] = await Promise.all([
      Promise.all(publicDefs.map(async (s) => store.resolve(s.fields, await value(s.key), locale))),
      blocks.publishedPages(locale),
    ]);
    // a built page being previewed brings its links with it
    const pages =
      preview?.kind === 'custom-page' && preview.locale === locale
        ? [
            ...published.filter((p) => p.id !== preview.id),
            blocks.publicOut({ id: preview.id, locale, ...preview.page }),
          ]
        : published;
    const settings: Record<string, any> = Object.fromEntries(publicDefs.map((s, i) => [s.key, values[i]]));
    const { header, footer, pageLinks } = blocks.applyPlacements(settings.header, settings.footer, pages);
    if (settings.header) settings.header = header;
    if (settings.footer) settings.footer = footer;
    res.json({
      locale,
      dir,
      defaultLocale: site.defaultLocale,
      locales: site.locales,
      brand: publicBrand(site.brand),
      settings,
      pageLinks,
    });
  });

  r.get('/pages/:slug', async (req, res) => {
    const def = site.page(param(req, 'slug')) ?? fail(404, 'page_unknown');
    const found = await previews.read(res, req.query.draft);
    const { locale, dir } = useLocale(site, req, res, found);
    // the preview of something else (the menu) leaves this page as it is online
    const preview = found?.kind === 'page' && found.slug === def.slug ? found : null;
    const [online, work, added] = await Promise.all([
      store.readPage(def.slug),
      preview ? store.workPage(def.slug) : null,
      preview
        ? previews.sectionsOf(preview, locale).then((s) => cleanSectionAddresses(site.builder, s))
        : blocks.pageBlocks(def.slug, locale),
    ]);
    const page = preview
      ? { data: preview.data ?? work!.data, seo: preview.seo ?? work!.seo }
      : { data: online.data, seo: online.seo };
    const data = store.resolve(site.pageFields(def.slug), page.data, locale);
    res.json({
      slug: def.slug,
      locale,
      dir,
      // sections added in the back office travel with the content
      data: added.length ? { ...data, _blocks: added } : data,
      seo: store.resolve(site.builder.seoFields, page.seo, locale),
      updatedAt: online.updatedAt,
    });
  });

  /** The item being previewed, as a row, when it belongs to this collection. */
  const previewed = (preview: Preview | null, def: CollectionDef) =>
    preview?.kind === 'entry' && preview.collection === def.name
      ? { id: preview.id, slug: preview.slug, data: preview.data }
      : null;

  r.get('/collections/:name', async (req, res) => {
    const def = site.collection(param(req, 'name')) ?? fail(404, 'collection_unknown');
    const preview = await previews.read(res, req.query.draft);
    const { locale } = useLocale(site, req, res, preview);
    const rows = await db.q(
      'SELECT * FROM entries WHERE collection = $1 AND published = true ORDER BY sort ASC, id ASC',
      [def.name],
    );
    const draft = previewed(preview, def);
    const at = draft ? rows.findIndex((row) => row.id === draft.id) : -1;
    if (draft) rows.splice(at < 0 ? rows.length : at, at < 0 ? 0 : 1, draft);
    res.json(rows.map((row) => entry(def, row, locale)));
  });

  r.get('/collections/:name/:slug', async (req, res) => {
    const def = site.collection(param(req, 'name')) ?? fail(404, 'collection_unknown');
    const preview = await previews.read(res, req.query.draft);
    const { locale } = useLocale(site, req, res, preview);
    const slug = param(req, 'slug');
    const draft = previewed(preview, def);
    const row =
      (draft?.slug === slug
        ? draft
        : await db.one('SELECT * FROM entries WHERE collection = $1 AND slug = $2 AND published = true', [
            def.name,
            slug,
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

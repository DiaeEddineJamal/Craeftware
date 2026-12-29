/*
 * Previews (docs/preview-protocol.md): what an editor has on screen, shown on the client's own site
 * before it is saved or published.
 *
 * `POST /preview` stores it for two hours under a token and answers with the address to open:
 * `<page>?fk-draft=<token>&fk-locale=<language>`. The site passes the token on to the public API
 * (`?draft=<token>`), which answers with the edited content in place of what is online. Every edit
 * gets a token of its own, so a site that keeps answers never shows an old one.
 *
 * `GET /preview/:token` says whether the site asked for it: a site that never does shows what is
 * online, and the back office says so instead of passing it off as a preview.
 */
import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { cleanPlacements, type CPDoc, type CPPlacement, type CPSection } from '@craeftware/schema';
import type { ContentStore } from '../content.js';
import { body, fail, param, type Ctx } from '../http.js';
import { can } from '../security/rbac.js';
import { cleanContent } from '../security/sanitize.js';
import type { BlockStore } from './custom-pages.js';

export type Preview = { locale: string } & (
  | { kind: 'page'; slug: string; data?: any; seo?: any; sections?: CPSection[] }
  | { kind: 'entry'; collection: string; id: number; slug: string; data: any }
  | { kind: 'settings'; key: string; data: any }
  | {
      kind: 'custom-page';
      id: number;
      page: { title: string; route: string; doc: CPDoc; placements: CPPlacement[] };
    }
);
export type PreviewStore = ReturnType<typeof previewStore>;

export function previewStore(ctx: Ctx, store: ContentStore, blocks: BlockStore) {
  const { db, site } = ctx;
  const b = site.builder;

  /** A preview the site asks for by its token; null when there is none (any more). */
  async function read(res: Response, token: unknown): Promise<Preview | null> {
    if (typeof token !== 'string' || !token) return null;
    // work in progress: no cache keeps it, no search engine lists it
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    const row = await db.one<any>(
      'SELECT token, data, seen_at FROM custom_page_previews WHERE token = $1 AND expires_at > now()',
      [token.slice(0, 80)],
    );
    if (row && !row.seen_at)
      await db.q('UPDATE custom_page_previews SET seen_at = now() WHERE token = $1', [row.token]);
    return row?.data ?? null;
  }

  /** What an editor sent, cleaned as a save would, and the page of the site that shows it. */
  async function build(req: Request): Promise<{ preview: Preview; path: string; perm: string }> {
    const x = body(req);
    const locale = typeof x.locale === 'string' && site.locale(x.locale) ? x.locale : site.defaultLocale;
    const home = site.pages.find((p) => p.route === '/')?.route ?? site.pages[0]?.route ?? '/';
    switch (x.kind) {
      case 'page': {
        const def = site.page(String(x.slug ?? '')) ?? fail(404, 'page_unknown');
        const w = await store.workPage(def.slug);
        const fields = site.pageFields(def.slug);
        const merge = (f: typeof fields, sent: unknown, stored: any) =>
          sent === undefined ? undefined : store.prepare(f, store.merge(f, sent, stored, locale));
        return {
          preview: {
            kind: 'page',
            locale,
            slug: def.slug,
            data: merge(fields, x.data, w.data),
            seo: merge(b.seoFields, x.seo, w.seo),
            sections: x.sections === undefined ? undefined : cleanContent(b.cleanSections(x.sections)),
          },
          path: def.route,
          perm: 'pages',
        };
      }
      case 'entry': {
        const def = site.collection(String(x.collection ?? '')) ?? fail(404, 'collection_unknown');
        const id = Number(x.id) || 0;
        const row = id
          ? await db.one<any>('SELECT * FROM entries WHERE id = $1 AND collection = $2', [id, def.name])
          : null;
        const from = row?.draft ?? row?.data;
        const { _base, _published, _status, ...sent } = x.data && typeof x.data === 'object' ? x.data : {};
        const data = store.prepare(def.fields, store.merge(def.fields, sent, from, locale));
        const slug = store.entrySlug(def, data) || String(id || 'preview');
        if (def.fields.some((f) => f.name === 'slug')) data.slug = slug;
        return {
          preview: { kind: 'entry', locale, collection: def.name, id, slug, data },
          // an item without a page of its own shows wherever the site lists its collection
          path: def.route ? def.route.replace(':slug', encodeURIComponent(slug)) : home,
          perm: `collection:${def.name}`,
        };
      }
      case 'settings': {
        const def = site.settingsDef(String(x.key ?? '')) ?? fail(404, 'settings_unknown');
        const w = await store.workSettings(def.key);
        return {
          preview: {
            kind: 'settings',
            locale,
            key: def.key,
            data: store.prepareSettings(def.fields, store.merge(def.fields, x.data, w.data, locale)),
          },
          path: home,
          perm: `settings:${def.key}`,
        };
      }
      case 'custom-page':
        return {
          preview: {
            kind: 'custom-page',
            locale,
            id: Number(x.id) || 0,
            page: {
              title: String(x.title ?? '').slice(0, 200),
              route: b.normalizeRoute(x.route ?? ''),
              doc: cleanContent(b.cleanDoc(x.doc)),
              placements: cleanContent(cleanPlacements(x.placements)),
            },
          },
          path: b.previewRoute ?? '/preview',
          perm: 'pages',
        };
      default:
        return fail(400, 'bad_request');
    }
  }

  async function create(req: Request) {
    const { preview, path, perm } = await build(req);
    if (!can(req.admin, perm)) fail(403, 'forbidden');
    const token = crypto.randomBytes(18).toString('base64url');
    await db.q('DELETE FROM custom_page_previews WHERE expires_at < now()');
    // the one it follows was shown already: kept a little, for a frame still loading it
    const previous = body(req).previous;
    if (typeof previous === 'string' && previous)
      await db.q(
        `UPDATE custom_page_previews SET expires_at = least(expires_at, now() + interval '10 minutes') WHERE token = $1`,
        [previous.slice(0, 80)],
      );
    await db.q(
      "INSERT INTO custom_page_previews (token, data, expires_at) VALUES ($1, $2, now() + interval '2 hours')",
      [token, JSON.stringify(preview)],
    );
    const params = `${preview.kind === 'custom-page' ? `t=${token}&` : ''}fk-draft=${token}&fk-locale=${preview.locale}`;
    const url = ctx.siteUrl
      ? `${ctx.siteUrl.replace(/\/+$/, '')}${path}${path.includes('?') ? '&' : '?'}${params}`
      : null;
    return { token, url };
  }

  const seen = async (token: string) => {
    const row = await db.one<any>('SELECT seen_at FROM custom_page_previews WHERE token = $1', [token.slice(0, 80)]);
    return { seen: !!row?.seen_at };
  };

  /** The added blocks a page's preview shows in one language: the ones on screen, else the drafts. */
  const sectionsOf = async (p: Extract<Preview, { kind: 'page' }>, locale: string) => {
    if (site.page(p.slug)?.blocks === false) return [];
    if (p.sections && p.locale === locale) return p.sections;
    return blocks.blocksDoc((await blocks.rows(p.slug)).find((r) => r.locale === locale)).sections;
  };

  return { read, create, seen, sectionsOf };
}

export function previewRoutes(_ctx: Ctx, previews: PreviewStore): Router {
  const r = Router();
  r.post('/preview', async (req, res) => void res.json(await previews.create(req)));
  r.get('/preview/:token', async (req, res) => void res.json(await previews.seen(param(req, 'token'))));
  return r;
}

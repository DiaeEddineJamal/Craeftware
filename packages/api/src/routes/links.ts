/*
 * Where a link can go, in one language: the site's pages, built pages and collection items with a
 * page of their own. The back office's link picker lists them; files come from the media library.
 * Someone who may not edit a section is offered what is online in it.
 */
import { Router } from 'express';
import { labelText } from '@craeftware/schema';
import type { ContentStore } from '../content.js';
import { fail, messageLocale, type Ctx } from '../http.js';
import { plain } from '../security/audit.js';
import { can } from '../security/rbac.js';

export type LinkTarget = {
  kind: 'page' | 'built' | 'entry';
  href: string;
  label: string;
  /** The collection's name, or the page's group. */
  group?: string;
  /** Whether the site shows it now. */
  online: boolean;
};

export function linkRoutes(ctx: Ctx, store: ContentStore): Router {
  const r = Router();
  const { db, site } = ctx;

  r.get('/links', async (req, res) => {
    const asked = req.query.locale;
    if (asked !== undefined && (typeof asked !== 'string' || !site.locale(asked)))
      fail(400, 'locale_unknown', {}, { field: 'locale' });
    const locale = (asked as string | undefined) ?? site.defaultLocale;
    const ui = messageLocale(site, req);
    const routed = site.collections.filter((c) => c.route);
    const [built, entries] = await Promise.all([
      db.q<any>('SELECT title, route, published, draft FROM custom_pages WHERE locale = $1 ORDER BY title, id', [
        locale,
      ]),
      routed.length
        ? db.q<any>(
            // the latest first: what one links to most
            'SELECT collection, id, slug, data, draft, published FROM entries WHERE collection = ANY($1) ORDER BY id DESC LIMIT 2000',
            [routed.map((c) => c.name)],
          )
        : [],
    ]);
    const editsPages = can(req.admin, 'pages');
    const targets: LinkTarget[] = [
      // a page that is a layout of many (an article) or a flow has no fixed address
      ...site.pages
        .filter((p) => p.blocks !== false)
        .map((p) => ({
          kind: 'page' as const,
          href: p.route.split('?')[0]!,
          label: labelText(p.label, ui),
          ...(p.group ? { group: labelText(p.group, ui) } : {}),
          online: true,
        })),
      ...built
        .filter((p) => p.published || editsPages)
        // online, its address is the one to link to until a new one is published
        .map((p) => ({ kind: 'built' as const, href: p.route, label: p.title, online: p.published })),
      ...routed.flatMap((def) => {
        const all = can(req.admin, `collection:${def.name}`);
        return entries
          .filter((e) => e.collection === def.name && (e.published || all))
          .map((e) => {
            const data = store.resolve(def.fields, all ? (e.draft ?? e.data) : e.data, locale);
            return {
              kind: 'entry' as const,
              href: def.route!.replace(':slug', encodeURIComponent(e.slug ?? e.data?.slug ?? e.id)),
              label: plain(data[def.titleField]) || `#${e.id}`,
              group: labelText(def.label, ui),
              online: e.published,
            };
          });
      }),
    ];
    res.json(targets);
  });

  return r;
}

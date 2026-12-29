/*
 * What waits for someone when they open the back office: work saved and not published, data requests
 * to answer in time, and what the team changed last. Only what each person may open, and nothing
 * the database doesn't know (visits are not measured, so none are shown).
 */
import { Router } from 'express';
import { labelText } from '@craeftware/schema';
import type { ContentStore } from '../content.js';
import { messageLocale, type Ctx } from '../http.js';
import { can } from '../security/rbac.js';
import { plain } from '../security/audit.js';

/** How many of each the dashboard names; `total` counts them all. */
const NAMED = 6;

type Item = {
  kind: 'page' | 'custom-page' | 'entry' | 'settings';
  /** The slug, the key or the ID its editor opens with. */
  ref: string;
  title: string;
  collection?: string;
  collectionLabel?: string;
  /** A built page's language. */
  locale?: string;
  at: string;
  by: string | null;
};

export function dashboardRoutes(ctx: Ctx, store: ContentStore): Router {
  const r = Router();
  const { db, site } = ctx;

  r.get('/dashboard', async (req, res) => {
    const u = req.admin!;
    const l = messageLocale(site, req);
    const pages = can(u, 'pages');
    const collections = site.collections.map((c) => c.name).filter((c) => can(u, `collection:${c}`));
    const settings = site.settings.map((s) => s.key).filter((k) => can(u, `settings:${k}`));

    const toItem = (x: any): Item | null => {
      const base = { ref: String(x.ref), at: x.at, by: x.by };
      if (x.kind === 'page') {
        const def = site.page(x.ref);
        return def ? { kind: 'page', title: labelText(def.label, l), ...base } : null;
      }
      if (x.kind === 'settings')
        return { kind: 'settings', title: labelText(site.settingsDef(x.ref)!.label, l), ...base };
      if (x.kind === 'custom-page')
        return { kind: 'custom-page', title: String(x.data?.title ?? ''), locale: x.data?.locale, ...base };
      const def = site.collection(x.data.collection)!;
      return {
        kind: 'entry',
        title: plain(x.data.title === null ? '' : store.entryTitle(def, { [def.titleField]: x.data.title })),
        collection: def.name,
        collectionLabel: labelText(def.label, l),
        ...base,
      };
    };
    // one list of everything this person may open, a page and its added blocks being one thing
    const all = `
      WITH touched AS (
        SELECT 'page' AS kind, slug AS ref, NULL::jsonb AS data, draft IS NOT NULL AS waiting,
               CASE WHEN draft IS NULL THEN updated_at ELSE draft_at END AS at, CASE WHEN draft IS NULL THEN updated_by ELSE draft_by END AS by
          FROM (SELECT slug, draft, draft_at, draft_by, updated_at, updated_by, published_at FROM pages
                UNION ALL
                SELECT slug, draft, draft_at, draft_by, updated_at, updated_by, published_at FROM page_blocks) p
         WHERE $1 AND slug = ANY($2) AND (draft IS NOT NULL OR published_at IS NOT NULL)
        UNION ALL
        SELECT 'settings', key, NULL, draft IS NOT NULL,
               CASE WHEN draft IS NULL THEN updated_at ELSE draft_at END, CASE WHEN draft IS NULL THEN updated_by ELSE draft_by END
          FROM settings WHERE key = ANY($3) AND (draft IS NOT NULL OR published_at IS NOT NULL)
        UNION ALL
        SELECT 'custom-page', id::text,
               jsonb_build_object('title', coalesce(draft->>'title', title), 'locale', locale),
               draft IS NOT NULL OR (NOT published AND published_at IS NULL),
               CASE WHEN draft IS NULL THEN updated_at ELSE draft_at END, CASE WHEN draft IS NULL THEN updated_by ELSE draft_by END
          FROM custom_pages WHERE $1
        UNION ALL
        SELECT 'entry', id::text,
               jsonb_build_object('collection', collection, 'title', coalesce(draft, data)->($4::jsonb->>collection)),
               draft IS NOT NULL OR (NOT published AND published_at IS NULL),
               CASE WHEN draft IS NULL THEN updated_at ELSE draft_at END, CASE WHEN draft IS NULL THEN updated_by ELSE draft_by END
          FROM entries WHERE collection = ANY($5)
      ), one AS (
        SELECT DISTINCT ON (kind, ref) kind, ref, data, bool_or(waiting) OVER (PARTITION BY kind, ref) AS waiting, at, by
          FROM touched ORDER BY kind, ref, at DESC
      )`;
    const params = [
      pages,
      site.pages.map((p) => p.slug),
      settings,
      JSON.stringify(Object.fromEntries(site.collections.map((c) => [c.name, c.titleField]))),
      collections,
    ];
    const [waiting, total, recent, requests] = await Promise.all([
      db.q(`${all} SELECT * FROM one WHERE waiting ORDER BY at DESC LIMIT ${NAMED}`, params),
      db.one<{ n: number }>(`${all} SELECT count(*)::int AS n FROM one WHERE waiting`, params),
      // what nobody signed is the content the project started with
      db.q(`${all} SELECT * FROM one WHERE by IS NOT NULL ORDER BY at DESC LIMIT ${NAMED}`, params),
      can(u, 'privacy')
        ? db.one<any>(
            `SELECT count(*)::int AS open, count(*) FILTER (WHERE due_at < now())::int AS late, min(due_at) AS due
               FROM privacy_requests WHERE status = 'open'`,
          )
        : null,
    ]);
    const items = (rows: any[]) => rows.map(toItem).filter((x) => x !== null);
    res.json({
      drafts: { total: total?.n ?? 0, items: items(waiting) },
      recent: items(recent),
      requests: requests && { open: requests.open, late: requests.late, due: requests.due },
    });
  });

  return r;
}

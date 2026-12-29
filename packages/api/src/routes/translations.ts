/*
 * What is left to translate, for the lists, the editors and the dashboard (translations.ts). Each
 * person sees the documents they may open, and nothing about the others.
 */
import { Router, type Request } from 'express';
import type { ContentStore } from '../content.js';
import { body, fail, label, messageLocale, type Ctx } from '../http.js';
import { can } from '../security/rbac.js';
import { labelText } from '@craeftware/schema';
import { translationStore, type TranslationItem, type TranslationKind } from '../translations.js';

const KINDS: TranslationKind[] = ['page', 'custom-page', 'entry', 'settings'];
/** How many documents the dashboard names for each language. */
const NAMED = 5;

export function translationRoutes(ctx: Ctx, store: ContentStore): Router {
  const r = Router();
  const { db, site } = ctx;
  const docs = translationStore(site, db, store);
  const text = (v: unknown) => (typeof v === 'string' ? v : undefined);

  const read = (req: Request, kind: TranslationKind, collection?: string, ref?: string): Promise<TranslationItem[]> => {
    const l = messageLocale(site, req);
    if (kind === 'page') return docs.pages(ref, (slug) => labelText(site.page(slug)!.label, l));
    if (kind === 'custom-page') return docs.customPages(ref);
    if (kind === 'settings')
      return docs.settings(
        site.settings.map((s) => s.key).filter((k) => ref === undefined || k === ref),
        (key) => labelText(site.settingsDef(key)!.label, l),
      );
    return docs.entries(collection ?? '', ref);
  };

  /** The permission a document needs, '' when it isn't one. */
  const permission = (kind: TranslationKind, collection: string | undefined, ref: string | undefined) =>
    kind === 'page' || kind === 'custom-page'
      ? 'pages'
      : kind === 'settings'
        ? ref && site.settingsDef(ref)
          ? `settings:${ref}`
          : ''
        : collection && site.collection(collection)
          ? `collection:${collection}`
          : '';

  /**
   * `?kind=page`, `?kind=custom-page`, `?kind=entry&collection=news`, `?kind=settings&ref=footer`:
   * how many texts of each document are missing or older, by language; with `ref`, which ones.
   */
  r.get('/translations', async (req, res) => {
    const kind = KINDS.find((k) => k === req.query.kind) ?? fail(400, 'form_invalid', {}, { field: 'kind' });
    const [collection, ref] = [text(req.query.collection), text(req.query.ref)];
    const perm = permission(kind, collection, ref);
    if (!perm) fail(404, 'not_found');
    if (!can(req.admin, perm)) fail(403, 'forbidden');
    const items = docs.others.length ? await read(req, kind, collection, ref) : [];
    res.json(
      items.map((x) => ({
        ref: x.ref,
        title: x.title,
        version: x.version,
        languages: Object.fromEntries(
          Object.entries(x.languages).map(([l, s]) => [
            l,
            ref === undefined ? { missing: s.missing.length, outdated: s.outdated.length } : s,
          ]),
        ),
      })),
    );
  });

  /** For the dashboard: by language, how many documents wait for a translator, and the first ones. */
  r.get('/translations/summary', async (req, res) => {
    if (!docs.others.length) return res.json([]);
    const l = messageLocale(site, req);
    const found = await Promise.all([
      ...(can(req.admin, 'pages') ? [read(req, 'page'), read(req, 'custom-page')] : []),
      ...site.collections.filter((c) => can(req.admin, `collection:${c.name}`)).map((c) => read(req, 'entry', c.name)),
      docs.settings(
        site.settings.map((s) => s.key).filter((k) => can(req.admin, `settings:${k}`)),
        (key) => labelText(site.settingsDef(key)!.label, l),
      ),
    ]);
    const all = found.flat();
    res.json(
      docs.others.map((code) => {
        const missing = all.filter((x) => x.languages[code]!.missing.length);
        const outdated = all.filter((x) => !x.languages[code]!.missing.length && x.languages[code]!.outdated.length);
        return {
          locale: code,
          total: all.length,
          missing: missing.length,
          outdated: outdated.length,
          items: [...missing, ...outdated].slice(0, NAMED).map((x) => ({
            kind: x.kind,
            ref: x.ref,
            ...(x.collection
              ? { collection: x.collection, collectionLabel: label(site, site.collection(x.collection)!.label) }
              : {}),
            title: x.title,
            // a language a built page doesn't have yet is made from one it has
            ...(x.ids ? { id: x.ids[code] ?? x.ids[site.defaultLocale] ?? Object.values(x.ids)[0] } : {}),
            missing: x.languages[code]!.missing.length,
            outdated: x.languages[code]!.outdated.length,
          })),
        };
      }),
    );
  });

  /** "This translation still fits": `{ kind, ref, collection?, locale, version }`. */
  r.post('/translations/checked', async (req, res) => {
    const b = body(req);
    const kind = KINDS.find((k) => k === b.kind) ?? fail(400, 'form_invalid', {}, { field: 'kind' });
    const ref = text(b.ref) ?? '';
    const locale = docs.others.find((c) => c === b.locale) ?? fail(400, 'locale_unknown', {}, { field: 'locale' });
    const perm = permission(kind, text(b.collection), ref);
    if (!perm) fail(404, 'not_found');
    if (!can(req.admin, perm)) fail(403, 'forbidden');
    if (!ref || !(await read(req, kind, text(b.collection), ref)).length) fail(404, 'not_found');
    await docs.check(kind, ref, locale, Math.max(0, Math.floor(Number(b.version)) || 0), req.admin?.email);
    res.json({ ok: true });
  });

  return r;
}

/*
 * A project's map (BRIEF §4.1, DECISIONS.md D47): only real blocks, read from its site definition.
 * - The platform modules every project has (sign-in, media, personal data, team, page builder).
 * - Each page, settings group, collection and form the site declares.
 * - Links: a reference field points at its collection; forms, and the page builder's forms, are
 *   governed by personal data (law 09-08).
 * - The client's hooks, on the blocks they apply to.
 */
import type { MessageKey } from '@/i18n/messages';

type Label = string | Record<string, string>;
export type FieldSummary = {
  name: string;
  type: string;
  label: Label;
  collection?: string;
  multiple?: boolean;
  fields?: FieldSummary[];
};
export type SiteSummary = {
  name: string;
  locales: { code: string; label: string; dir: 'ltr' | 'rtl' }[];
  defaultLocale: string;
  brand: { name: string; logo?: string; colors?: Record<string, string>; font?: string };
  pages: {
    slug: string;
    label: Label;
    route: string;
    blocks: boolean;
    sections: { key: string; label: Label; fields: FieldSummary[] }[];
  }[];
  collections: {
    name: string;
    label: Label;
    singular: Label;
    titleField: string;
    fields: FieldSummary[];
    module?: { version: string; shared?: { name: string; version: string } };
    editors?: false;
  }[];
  settings: { key: string; label: Label; fields: FieldSummary[] }[];
  forms: { type: string; label: Label; fields: { name: string; label: Label; required: boolean }[] }[];
  builder: { blocks: number; templates: number };
};

export type BlockKind = 'platform' | 'page' | 'settings' | 'collection' | 'form';
export type Block = {
  id: string;
  kind: BlockKind;
  /** A platform module's name comes from the catalogue; the others carry the site's own label. */
  title: { key: MessageKey } | { label: Label };
  lead?: { key: MessageKey; params?: Record<string, number> };
  route?: string;
  /** Fields, by section for pages. */
  fields: { group?: Label; fields: FieldSummary[] }[];
  formFields?: { name: string; label: Label; required: boolean }[];
  hooks: string[];
  /** Who provides it: the engine, the client's site definition, or one of its modules. */
  provider: 'engine' | 'site' | 'module';
  /** For a module's collection: its version, and the shared module it came from. */
  module?: { version: string; shared?: { name: string; version: string } };
};
export type Link = { id: string; source: string; target: string };

const PLATFORM: { key: string; title: MessageKey; lead: MessageKey }[] = [
  { key: 'auth', title: 'mod_auth', lead: 'mod_auth_lead' },
  { key: 'media', title: 'mod_media', lead: 'mod_media_lead' },
  { key: 'privacy', title: 'mod_privacy', lead: 'mod_privacy_lead' },
  { key: 'team', title: 'mod_team', lead: 'mod_team_lead' },
  { key: 'builder', title: 'mod_builder', lead: 'mod_builder_lead' },
];

/** Which blocks a hook applies to, by the first part of its name. */
const HOOK_KIND: Record<string, BlockKind | 'builder'> = {
  entry: 'collection',
  page: 'page',
  settings: 'settings',
  submission: 'form',
  customPage: 'builder',
};

const refs = (fields: FieldSummary[]): string[] =>
  fields.flatMap((f) => [...(f.type === 'reference' && f.collection ? [f.collection] : []), ...refs(f.fields ?? [])]);

export function buildGraph(site: SiteSummary, hooks: string[]): { blocks: Block[]; links: Link[] } {
  const hooksFor = (kind: BlockKind | 'builder') => hooks.filter((h) => HOOK_KIND[h.split('.')[0]!] === kind);
  const blocks: Block[] = [
    ...PLATFORM.map((m): Block => ({
      id: `platform:${m.key}`,
      kind: 'platform',
      title: { key: m.title },
      lead: { key: m.lead, ...(m.key === 'builder' ? { params: site.builder } : {}) },
      fields: [],
      hooks: m.key === 'builder' ? hooksFor('builder') : [],
      provider: 'engine',
    })),
    ...site.pages.map((p): Block => ({
      id: `page:${p.slug}`,
      kind: 'page',
      title: { label: p.label },
      route: p.route,
      fields: p.sections.map((s) => ({ group: s.label, fields: s.fields })),
      hooks: hooksFor('page'),
      provider: 'site',
    })),
    ...site.settings.map((s): Block => ({
      id: `settings:${s.key}`,
      kind: 'settings',
      title: { label: s.label },
      fields: [{ fields: s.fields }],
      hooks: hooksFor('settings'),
      provider: 'site',
    })),
    ...site.collections.map((c): Block => ({
      id: `collection:${c.name}`,
      kind: 'collection',
      title: { label: c.label },
      fields: [{ fields: c.fields }],
      hooks: hooksFor('collection'),
      provider: c.module ? 'module' : 'site',
      ...(c.module ? { module: c.module } : {}),
    })),
    ...site.forms.map((f): Block => ({
      id: `form:${f.type}`,
      kind: 'form',
      title: { label: f.label },
      fields: [],
      formFields: f.fields,
      hooks: hooksFor('form'),
      provider: 'site',
    })),
  ];

  const ids = new Set(blocks.map((b) => b.id));
  const links: Link[] = [];
  const link = (source: string, target: string) => {
    const id = `${source}->${target}`;
    if (ids.has(source) && ids.has(target) && source !== target && !links.some((l) => l.id === id))
      links.push({ id, source, target });
  };
  for (const b of blocks) for (const c of refs(b.fields.flatMap((g) => g.fields))) link(b.id, `collection:${c}`);
  for (const f of site.forms) link(`form:${f.type}`, 'platform:privacy');
  link('platform:builder', 'platform:privacy');
  return { blocks, links };
}

const COLUMN: Record<BlockKind, number> = { platform: 0, page: 1, settings: 2, collection: 3, form: 4 };

/** Where a block sits until someone moves it: a column per kind. */
export function defaultLayout(blocks: Block[]): Record<string, { x: number; y: number }> {
  const rows: Partial<Record<BlockKind, number>> = {};
  return Object.fromEntries(
    blocks.map((b) => {
      const row = rows[b.kind] ?? 0;
      rows[b.kind] = row + 1;
      return [b.id, { x: COLUMN[b.kind] * 232, y: row * 104 }];
    }),
  );
}

/*
 * Unsafe addresses (`javascript:`…, @craeftware/schema address.ts): refused when content is saved,
 * emptied when it is published, and listed once in the log when a project gets this check.
 */
import type { Request } from 'express';
import {
  addressLabel,
  addressProblems,
  cleanAddresses,
  HERO_FIELDS,
  type AddressProblem,
  type Builder,
  type CPDoc,
  type CPSection,
  type Site,
} from '@craeftware/schema';
import { fail, messageLocale } from '../http.js';
import type { Logger } from '../config.js';
import type { Db } from '../db.js';

/** Refuses a save when it holds such an address, naming the field and the address. */
export function refuse(site: Site, req: Request, problems: AddressProblem[]) {
  const p = problems[0];
  if (!p) return;
  fail(
    400,
    'address_refused',
    {
      label: addressLabel(p, messageLocale(site, req), site.defaultLocale),
      value: p.value.replace(/\p{C}/gu, ' ').trim().slice(0, 80),
    },
    { code: 'address_refused', field: p.path.split('.')[0] },
  );
}

const blockFields = (b: Builder, type: string) => b.getBlockDef(type)?.fields ?? [];

export const sectionProblems = (b: Builder, sections: CPSection[]): AddressProblem[] =>
  sections.flatMap((s, i) =>
    s.columns.flatMap((c) =>
      c.flatMap((x) =>
        addressProblems(blockFields(b, x.type), x.data).map((p) => ({
          ...p,
          path: `sections.${i}.${x.type}.${p.path}`,
          labels: [b.getBlockDef(x.type)?.label ?? x.type, ...p.labels],
        })),
      ),
    ),
  );
export const docProblems = (b: Builder, doc: CPDoc): AddressProblem[] => [
  ...addressProblems(HERO_FIELDS, doc.hero).map((p) => ({ ...p, path: `hero.${p.path}` })),
  ...sectionProblems(b, doc.sections),
  ...addressProblems(b.seoFields, doc.seo).map((p) => ({ ...p, path: `seo.${p.path}` })),
];

export const cleanSectionAddresses = (b: Builder, sections: CPSection[]): CPSection[] =>
  sections.map((s) => ({
    ...s,
    columns: s.columns.map((c) => c.map((x) => ({ ...x, data: cleanAddresses(blockFields(b, x.type), x.data) }))),
  }));
export const cleanDocAddresses = (b: Builder, doc: CPDoc): CPDoc => ({
  hero: cleanAddresses(HERO_FIELDS, doc.hero),
  sections: cleanSectionAddresses(b, doc.sections),
  seo: cleanAddresses(b.seoFields, doc.seo),
});

const line = (where: string, p: AddressProblem) => `  ${where}: ${p.path} ${JSON.stringify(p.value.slice(0, 80))}`;
const MESSAGE = 'Addresses that are not published (allowed: http, https, mailto, tel, paths of the site, #):';

/** The site definition's own defaults: a developer's to correct. */
export function reportDefaults(site: Site, log: Logger) {
  const found = [
    ...site.pages.flatMap((d) =>
      addressProblems(site.pageFields(d.slug), d.defaults).map((p) => line(`page ${d.slug}`, p)),
    ),
    ...site.settings.flatMap((d) => addressProblems(d.fields, d.defaults).map((p) => line(`settings ${d.key}`, p))),
    ...site.collections.flatMap((d) =>
      d.defaults.flatMap((x) => addressProblems(d.fields, x).map((p) => line(`collection ${d.name}`, p))),
    ),
  ];
  if (found.length) log.warn(`${MESSAGE} in the site definition\n${found.join('\n')}`);
}

/** What an older version stored: kept in the back office, where the next save asks to correct it. */
export async function reportStored(site: Site, db: Db, log: Logger) {
  const b = site.builder;
  const [pages, settings, entries, custom, blocks] = await Promise.all([
    db.q('SELECT slug, data, seo FROM pages'),
    db.q('SELECT key, data FROM settings'),
    db.q('SELECT id, collection, data FROM entries'),
    db.q('SELECT route, doc FROM custom_pages'),
    db.q('SELECT slug, locale, sections FROM page_blocks'),
  ]);
  const found = [
    ...pages.flatMap((r) => [
      ...addressProblems(site.page(r.slug) ? site.pageFields(r.slug) : [], r.data).map((p) =>
        line(`pages ${r.slug}`, p),
      ),
      ...addressProblems(b.seoFields, r.seo).map((p) => line(`pages ${r.slug} (seo)`, p)),
    ]),
    ...settings.flatMap((r) =>
      addressProblems(site.settingsDef(r.key)?.fields ?? [], r.data).map((p) => line(`settings ${r.key}`, p)),
    ),
    ...entries.flatMap((r) =>
      addressProblems(site.collection(r.collection)?.fields ?? [], r.data).map((p) =>
        line(`${r.collection} #${r.id}`, p),
      ),
    ),
    ...custom.flatMap((r) => docProblems(b, b.cleanDoc(r.doc)).map((p) => line(`custom_pages ${r.route}`, p))),
    ...blocks.flatMap((r) =>
      sectionProblems(b, b.cleanSections(r.sections)).map((p) => line(`page_blocks ${r.slug}:${r.locale}`, p)),
    ),
  ];
  if (found.length) log.warn(`${MESSAGE} correct them in the back office\n${found.join('\n')}`);
}

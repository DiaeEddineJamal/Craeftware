/*
 * The site definition: everything that makes one client's site different, handed to the engine.
 *
 * Legacy had global PAGES / COLLECTIONS / SETTINGS constants inside the shared package, so the engine
 * and Legacy's content could not be separated. Here a client project calls `defineSite({...})` once
 * and passes the result to `createApi(site, …)` and, later, the back office and the front end.
 */
import { FIELD_NAME, FIELD_TYPES, labelText, type Field, type Label } from './fields.js';
import { LOCALE_CODE, isLocalizedField, type Locale, type LocaleContext } from './locales.js';
import type { Brand } from './brand.js';
import { createBuilder, type Builder, type BuilderConfig } from './builder/index.js';
import {
  formPrivacyProblems,
  labelTexts,
  looksSensitive,
  PRIVACY_RESERVED_KEYS,
  sitePrivacyProblems,
  type SiteFormField,
  type FormPrivacy,
  type SitePrivacy,
} from './privacy.js';

export type Section = {
  key: string;
  label: Label;
  description?: Label;
  fields: Field[];
};

export type PageDef = {
  slug: string;
  label: Label;
  /** Public route on the website (for the "view" button, the live preview and search results). */
  route: string;
  /** Back-office menu group. */
  group?: Label;
  sections: Section[];
  defaults: Record<string, any>;
  /**
   * Whether editors may add page-builder sections to this page. Off for pages that are a shared
   * layout of many pages (an article, an event) or a flow (search, sign-up). Default: true.
   */
  blocks?: boolean;
};

export type CollectionDef = {
  name: string;
  label: Label;
  singular: Label;
  /** Field used as the row title in lists and search results. */
  titleField: string;
  /** Optional field used as thumbnail in lists. */
  imageField?: string;
  /** Optional field shown as a subtitle in lists. */
  subtitleField?: string;
  /** Fields whose text is shown as the excerpt of a search result, first non-empty wins. */
  excerptFields?: string[];
  /** Name of the item's kind in search results (e.g. "News"). Default: `singular`. */
  searchLabel?: Label;
  /** Public route for an item, `:slug` is replaced. */
  route?: string;
  /**
   * For items without a page of their own: a url or link field whose address search results point to
   * (e.g. a dated agenda item linking to the event page). Used only when there is no `route`.
   */
  hrefField?: string;
  fields: Field[];
  defaults: Record<string, any>[];
  /** Whether the editor role sees it; admins always do (DECISIONS.md D53). Default: true. */
  editors?: boolean;
  /** Set when the collection comes from a module spec (modules.ts). */
  module?: { version: string; shared?: { name: string; version: string } };
};

export type SettingsDef = {
  key: string;
  label: Label;
  description?: Label;
  fields: Field[];
  defaults: Record<string, any>;
  /** Sent to the public site with the bootstrap call (site identity, header, footer…). Default: false. */
  public?: boolean;
};

/**
 * A kind of form the public site posts to `/api/public/submissions/:type` (contact, newsletter…),
 * with its privacy settings (law 09-08). Answers keep only the declared fields.
 */
export type FormDef = FormPrivacy & {
  type: string;
  label: Label;
  /** The form's fields: anything else a request sends is dropped (art. 3, only what is needed). */
  fields: SiteFormField[];
  /** Answers with the same value in this field are recorded once (e.g. a newsletter e-mail). */
  uniqueBy?: string;
  /** Fields that must be a valid e-mail address. */
  emailFields?: string[];
  /**
   * Fields that name the sender in the activity log, joined with a space (e.g. `['firstName', 'lastName']`).
   * Default: `name`, else `firstName lastName`, else `company`, else `email`.
   */
  senderFields?: string[];
};

export type SiteInput = {
  name: string;
  locales: Locale[];
  /** Default: the first locale. */
  defaultLocale?: string;
  /** Localize every text, textarea and rich-text field unless it says `localized: false`. Default: true. */
  localizeByDefault?: boolean;
  pages?: PageDef[];
  collections?: CollectionDef[];
  settings?: SettingsDef[];
  forms?: FormDef[];
  builder?: BuilderConfig;
  /** What the client's site.ts says of its identity; custom/brand.json goes over it, field by field (brand.ts). */
  brand?: Brand;
  /** The data controller and privacy settings. Required as soon as the site has a form. */
  privacy?: SitePrivacy;
};

export type Site = Readonly<{
  /** What the site was defined from (withModules re-defines it with more collections). */
  input: SiteInput;
  name: string;
  locales: readonly Locale[];
  defaultLocale: string;
  localizeByDefault: boolean;
  pages: readonly PageDef[];
  collections: readonly CollectionDef[];
  settings: readonly SettingsDef[];
  forms: readonly FormDef[];
  builder: Builder;
  brand: Brand;
  privacy: SitePrivacy | undefined;
  /** What `resolveFields` and `normalizeFields` need. */
  localeContext: LocaleContext;
  page(slug: string): PageDef | undefined;
  collection(name: string): CollectionDef | undefined;
  settingsDef(key: string): SettingsDef | undefined;
  form(type: string): FormDef | undefined;
  locale(code: string): Locale | undefined;
  isLocalized(field: Field): boolean;
  /** The fields of a page's content: one group per section, since page content is stored by section key. */
  pageFields(slug: string): Field[];
}>;

export class SiteDefinitionError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid site definition:\n  - ${problems.join('\n  - ')}`);
    this.name = 'SiteDefinitionError';
  }
}

const KEY = /^[a-z0-9][a-z0-9_-]{0,59}$/i;

/**
 * Checks a site definition and returns the object the engine works with.
 * Throws a SiteDefinitionError listing every problem, so a broken definition fails at start-up.
 */
export function defineSite(input: SiteInput): Site {
  const problems: string[] = [];
  const pages = input.pages ?? [];
  const collections = input.collections ?? [];
  const settings = input.settings ?? [];
  const forms = input.forms ?? [];
  const locales = input.locales ?? [];

  if (!input.name?.trim()) problems.push('name is required');

  if (!locales.length) problems.push('at least one locale is required');
  for (const l of locales) {
    if (!LOCALE_CODE.test(l.code)) problems.push(`locale "${l.code}": invalid code`);
    if (l.dir !== 'ltr' && l.dir !== 'rtl') problems.push(`locale "${l.code}": dir must be "ltr" or "rtl"`);
  }
  dupes(
    locales.map((l) => l.code),
    'locale',
    problems,
  );
  const defaultLocale = input.defaultLocale ?? locales[0]?.code ?? '';
  if (locales.length && !locales.some((l) => l.code === defaultLocale))
    problems.push(`defaultLocale "${defaultLocale}" is not one of the locales`);

  const collectionNames = new Set(collections.map((c) => c.name));
  const checkFields = (where: string, fields: Field[]) => checkFieldList(where, fields, collectionNames, problems);

  dupes(
    pages.map((p) => p.slug),
    'page',
    problems,
  );
  for (const p of pages) {
    if (!KEY.test(p.slug)) problems.push(`page "${p.slug}": invalid slug`);
    if (!p.route?.startsWith('/')) problems.push(`page "${p.slug}": route must start with "/"`);
    dupes(
      p.sections.map((s) => s.key),
      `page "${p.slug}" section`,
      problems,
    );
    for (const s of p.sections) checkFields(`page "${p.slug}" section "${s.key}"`, s.fields);
  }

  dupes(
    collections.map((c) => c.name),
    'collection',
    problems,
  );
  for (const c of collections) {
    const where = `collection "${c.name}"`;
    if (!KEY.test(c.name)) problems.push(`${where}: invalid name`);
    checkFields(where, c.fields);
    const names = new Set(c.fields.map((x) => x.name));
    for (const key of ['titleField', 'imageField', 'subtitleField', 'hrefField'] as const) {
      const v = c[key];
      if (v && !names.has(v)) problems.push(`${where}: ${key} "${v}" is not one of its fields`);
    }
    for (const v of c.excerptFields ?? [])
      if (!names.has(v)) problems.push(`${where}: excerpt field "${v}" is not one of its fields`);
    if (c.route && !c.route.includes(':slug')) problems.push(`${where}: route must contain ":slug"`);
  }

  dupes(
    settings.map((s) => s.key),
    'settings',
    problems,
  );
  for (const s of settings) {
    if (!KEY.test(s.key)) problems.push(`settings "${s.key}": invalid key`);
    checkFields(`settings "${s.key}"`, s.fields);
  }

  dupes(
    forms.map((x) => x.type),
    'form',
    problems,
  );
  for (const x of forms) {
    const where = `form "${x.type}"`;
    if (!KEY.test(x.type)) problems.push(`${where}: invalid type`);
    if (x.type === 'form') problems.push(`${where}: "form" is the type of page builder forms`);
    const fieldList = Array.isArray(x.fields) ? x.fields : [];
    if (!fieldList.length) problems.push(`${where}: fields are required`);
    dupes(
      fieldList.map((ff) => ff.name),
      `${where} field`,
      problems,
    );
    for (const ff of fieldList) {
      if (!FIELD_NAME.test(ff.name ?? '')) problems.push(`${where}: invalid field name "${ff.name}"`);
      if ((PRIVACY_RESERVED_KEYS as readonly string[]).includes(ff.name))
        problems.push(`${where}: "${ff.name}" is reserved by the engine`);
    }
    const names = new Set(fieldList.map((ff) => ff.name));
    for (const k of [...(x.uniqueBy ? [x.uniqueBy] : []), ...(x.emailFields ?? []), ...(x.senderFields ?? [])])
      if (!names.has(k)) problems.push(`${where}: "${k}" is not one of its fields`);
    if (x.unsubscribe && !x.emailFields?.length) problems.push(`${where}: unsubscribe needs an e-mail field`);
    if (!x.sensitive)
      for (const ff of fieldList)
        if ([ff.name ?? '', ...labelTexts(ff.label)].some(looksSensitive))
          problems.push(
            `${where}: field "${ff.name}" looks like sensitive data (law 09-08 art. 21): declare sensitive: { authorisation } with the CNDP authorisation number`,
          );
    problems.push(...formPrivacyProblems(where, x, defaultLocale, names));
  }

  let builder: Builder | undefined;
  try {
    // A custom page cannot live under a route the site's own pages or collections already use.
    // A page route may carry a sample query or anchor (`/search?q=…`): only the path counts.
    const firstSegment = (route?: string) => route?.split(/[?#]/)[0]!.split('/').filter(Boolean)[0];
    const reservedSegments = [...pages.map((p) => p.route), ...collections.map((c) => c.route)]
      .map(firstSegment)
      .filter((s): s is string => !!s && !s.startsWith(':'));
    builder = createBuilder(input.builder, { reservedSegments });
  } catch (e) {
    problems.push(`builder: ${(e as Error).message}`);
  }

  const hasFormBlock = !!builder?.blocks.some((bl) => bl.type === 'form');
  problems.push(...sitePrivacyProblems(input.privacy, forms.length > 0 || hasFormBlock));
  if (hasFormBlock && input.privacy)
    problems.push(...formPrivacyProblems('privacy.builderForms', input.privacy.builderForms, defaultLocale));

  if (problems.length) throw new SiteDefinitionError(problems);

  const localeContext: LocaleContext = {
    locales: locales.map((l) => l.code),
    defaultLocale,
    localizeByDefault: input.localizeByDefault ?? true,
  };

  return Object.freeze({
    input,
    name: input.name,
    locales,
    defaultLocale,
    localizeByDefault: localeContext.localizeByDefault,
    pages,
    collections,
    settings,
    forms,
    builder: builder!,
    brand: input.brand ?? { name: input.name },
    privacy: input.privacy,
    localeContext,
    page: (slug: string) => pages.find((p) => p.slug === slug),
    collection: (name: string) => collections.find((c) => c.name === name),
    settingsDef: (key: string) => settings.find((s) => s.key === key),
    form: (type: string) => forms.find((x) => x.type === type),
    locale: (code: string) => locales.find((l) => l.code === code),
    isLocalized: (field: Field) => isLocalizedField(field, localeContext),
    pageFields: (slug: string) =>
      (pages.find((p) => p.slug === slug)?.sections ?? []).map((s): Field => ({
        type: 'group',
        name: s.key,
        label: s.label,
        fields: s.fields,
      })),
  });
}

/** The same site with another brand: the site definition's with custom/brand.json over it (brand.ts). */
export const withBrand = (site: Site, brand: Brand): Site =>
  Object.freeze({ ...site, brand, input: { ...site.input, brand } });

function dupes(values: string[], what: string, problems: string[]) {
  const seen = new Set<string>();
  for (const v of values) {
    if (seen.has(v)) problems.push(`${what} "${v}" is defined twice`);
    seen.add(v);
  }
}

function checkFieldList(where: string, fields: Field[], collections: Set<string>, problems: string[]) {
  dupes(
    fields.map((x) => x.name),
    `${where} field`,
    problems,
  );
  for (const field of fields) {
    const at = `${where} field "${field.name}"`;
    if (!FIELD_NAME.test(field.name)) problems.push(`${at}: invalid name`);
    if (!FIELD_TYPES.includes(field.type)) problems.push(`${at}: unknown type "${(field as Field).type}"`);
    if (!labelText(field.label, 'en')) problems.push(`${at}: label is required`);
    if (field.type === 'select' && !field.options?.length) problems.push(`${at}: a select needs options`);
    if (field.type === 'reference' && !collections.has(field.collection))
      problems.push(`${at}: unknown collection "${field.collection}"`);
    if (field.type === 'group' || field.type === 'list') checkFieldList(at, field.fields, collections, problems);
  }
}

/*
 * Modules (BRIEF §2.4, DECISIONS.md D51–D53, D56): a module is a stack-neutral JSON spec of a
 * collection, made with the platform's module builder or by hand, kept in a project's
 * custom/modules/. `withModules` adds them to a site; phase 7's generators read the same specs.
 */
import { FIELD_NAME, type Field, type Label } from './fields.js';
import { defineSite, type CollectionDef, type Site } from './site.js';

export type ModuleSpec = {
  /** The spec format, for later changes. */
  spec: 1;
  /** The collection's name: its permission is `collection:<name>`, its routes /api/custom/<name>/. */
  name: string;
  /** Semver, bumped when the module changes. */
  version: string;
  label: Label;
  singular: Label;
  description?: Label;
  fields: Field[];
  /** The back-office screen: the list's title, image and subtitle fields. */
  screen: { titleField: string; imageField?: string; subtitleField?: string };
  /** Public address of an item, with `:slug`. */
  route?: string;
  /** Who sees it in the back office: editors or not; admins always do (D53). */
  access: { editors: boolean };
  /** Set when the module came from Craeftware's shared modules (D55). */
  shared?: { name: string; version: string };
};

const NAME = /^[a-z][a-z0-9-]{0,39}$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const TEXTUAL = new Set(['text', 'textarea']);

const labelOk = (l: unknown) =>
  (typeof l === 'string' && l.trim() !== '') ||
  (!!l && typeof l === 'object' && Object.values(l).some((v) => typeof v === 'string' && v.trim() !== ''));

/** What is wrong with a module spec, if anything (the site checks references and the rest). */
export function checkModuleSpec(spec: ModuleSpec): string[] {
  const problems: string[] = [];
  const at = `module "${spec?.name ?? '?'}"`;
  if (spec?.spec !== 1) problems.push(`${at}: unknown spec format`);
  if (!NAME.test(spec?.name ?? '')) problems.push(`${at}: the name is lowercase letters, digits and dashes`);
  if (!SEMVER.test(spec?.version ?? '')) problems.push(`${at}: version like 1.0.0`);
  if (!labelOk(spec?.label)) problems.push(`${at}: a label is required`);
  if (!labelOk(spec?.singular)) problems.push(`${at}: a singular label is required`);
  const fields = Array.isArray(spec?.fields) ? spec.fields : [];
  if (!fields.length) problems.push(`${at}: at least one field`);
  for (const field of fields) {
    if (!FIELD_NAME.test(field?.name ?? '')) problems.push(`${at}: field "${field?.name}" has an invalid name`);
    if (!labelOk(field?.label)) problems.push(`${at}: field "${field?.name}" needs a label`);
    if (field?.type === 'list' || field?.type === 'group')
      for (const inner of field.fields ?? [])
        if (inner.type === 'list' || inner.type === 'group')
          problems.push(`${at}: field "${field.name}" nests a ${inner.type}: one level only`);
  }
  const byName = new Map(fields.map((x) => [x.name, x]));
  const title = byName.get(spec?.screen?.titleField ?? '');
  if (!title || !TEXTUAL.has(title.type)) problems.push(`${at}: the title is one of its text fields`);
  const image = spec?.screen?.imageField;
  if (image && byName.get(image)?.type !== 'image') problems.push(`${at}: the image is one of its image fields`);
  const subtitle = spec?.screen?.subtitleField;
  if (subtitle && !byName.has(subtitle)) problems.push(`${at}: the subtitle is one of its fields`);
  if (spec?.route !== undefined && !/^\/\S*$/.test(spec.route)) problems.push(`${at}: the route starts with /`);
  if (typeof spec?.access?.editors !== 'boolean') problems.push(`${at}: say whether editors see it`);
  return problems;
}

/** The collection a module spec describes. */
export function moduleCollection(spec: ModuleSpec): CollectionDef {
  return {
    name: spec.name,
    label: spec.label,
    singular: spec.singular,
    titleField: spec.screen.titleField,
    imageField: spec.screen.imageField,
    subtitleField: spec.screen.subtitleField,
    route: spec.route,
    fields: spec.fields,
    defaults: [],
    editors: spec.access.editors,
    module: { version: spec.version, ...(spec.shared ? { shared: spec.shared } : {}) },
  };
}

export class ModuleError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid modules:\n  - ${problems.join('\n  - ')}`);
    this.name = 'ModuleError';
  }
}

/**
 * The site with its modules' collections added, checked like any site definition (references
 * between modules and the site's collections included). A module named like an existing
 * collection is refused.
 */
export function withModules(site: Site, specs: readonly ModuleSpec[]): Site {
  if (!specs.length) return site;
  const problems = specs.flatMap(checkModuleSpec);
  const taken = new Set(site.collections.map((c) => c.name));
  for (const s of specs) {
    if (taken.has(s.name)) problems.push(`module "${s.name}": the site already has a collection with that name`);
    taken.add(s.name);
  }
  if (problems.length) throw new ModuleError(problems);
  return defineSite({
    ...site.input,
    collections: [...(site.input.collections ?? []), ...specs.map(moduleCollection)],
  });
}

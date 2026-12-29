/*
 * The Brand tab's data (DECISIONS.md D167): what is being edited is a custom/brand.json, and everything
 * shown is worked out from it with @craeftware/schema's own functions, the ones the engine uses. No second
 * check and no second merge here: only how one field changes, what changed, and the look for the preview.
 */
import {
  BRAND_ASSET_PATHS,
  BRAND_FIELDS,
  brandLook,
  clientFont,
  mailLogos,
  mergeBrand,
  parseBrandFile,
  type Brand,
  type BrandFile,
  type BrandMenuEntry,
  type BrandProblem,
  type Label,
  type MenuGroup,
  type MenuItem,
  type UiText,
} from '@craeftware/schema';
import type { PreviewState } from '../../../preview/protocol';

export type Field = (typeof BRAND_FIELDS)[number];

/** What the server answers (server/identity.ts). */
export type Identity = {
  version: string;
  file: BrandFile | null;
  problems: BrandProblem[];
  base: Brand;
  baseProblems: BrandProblem[];
  menu: MenuItem[];
  known: boolean;
  reading: 'ok' | 'not-installed' | 'build-failed' | 'read-failed';
  applies: boolean;
  changedAt: string | null;
  site: PreviewState['site'];
};

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);

/** The value of `signIn.title` in a brand; undefined when it isn't there. */
export const valueAt = (brand: object, path: string): unknown =>
  path.split('.').reduce<unknown>((v, k) => (isDict(v) ? v[k] : undefined), brand);

/** The same data, whatever the order of its keys. */
export function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isDict(a) || !isDict(b)) return a === b;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && same(a[k], b[k]));
}

/** The brand with one field changed; undefined takes the field out, and its group when nothing is left in it. */
export function put(file: BrandFile, path: Field, value: unknown): BrandFile {
  const [group, name] = path.split('.') as [string, string?];
  const out: Dict = { ...file };
  if (!name) {
    if (value === undefined) delete out[group];
    else out[group] = value;
    return out as BrandFile;
  }
  const inside: Dict = isDict(out[group]) ? { ...out[group] } : {};
  if (value === undefined) delete inside[name];
  else inside[name] = value;
  if (Object.keys(inside).length) out[group] = inside;
  else delete out[group];
  return out as BrandFile;
}

const GROUPS = { colors: ['primary'], signIn: ['title', 'text', 'image'], email: ['senderName', 'logo', 'footer'] };

/** A file ready to edit: a whole group set to none is spelled out, so changing one of its fields keeps the others. */
export function opened(file: BrandFile | null, base: Brand): BrandFile {
  const out: Dict = { ...(file ?? {}) };
  for (const [g, names] of Object.entries(GROUPS))
    if (out[g] === null)
      out[g] = Object.fromEntries(
        [...new Set([...names, ...Object.keys(base[g as 'colors'] ?? {})])].map((k) => [k, null]),
      );
  return out as BrandFile;
}

/** What is in effect for a field: the file's value, else the site definition's. */
export function effective(file: BrandFile, base: Brand, path: Field): unknown {
  const own = valueAt(file, path);
  return own === undefined ? valueAt(base, path) : (own ?? undefined);
}

/** Whether the file gives a field another value than the project's own, once that one is known. */
export function changedFromProject(file: BrandFile, { base, known }: Pick<Identity, 'base' | 'known'>, path: Field) {
  if (!known || valueAt(file, path) === undefined) return false;
  const [value, original] = [effective(file, base, path), valueAt(base, path)];
  // an empty list is the usual menu, like none at all
  const empty = (v: unknown) => v === undefined || (Array.isArray(v) && !v.length);
  return !same(value, original) && !(empty(value) && empty(original));
}

const nothing = (v: unknown) =>
  v === undefined || v === null || v === '' || (typeof v === 'object' && !Object.keys(v).length);

/** `known` false: the site definition was not read yet, so what is under the file's values is not known. */
type Originals = { base: Brand; saved: BrandFile; known?: boolean };

/**
 * A field given a value by the person. Emptied, it is "none" where the site definition has something, and
 * simply left out where it has nothing; not known yet, it is "none", so that it lasts. The original value typed again is not a change.
 */
export function setField(file: BrandFile, path: Field, value: unknown, o: Originals): BrandFile {
  const original = valueAt(o.base, path);
  const before = valueAt(o.saved, path);
  // an identity always has a name: an empty one stays, for the check to say so
  if (path === 'name') return put(file, path, value === original && before === undefined ? undefined : value);
  if (nothing(value)) {
    const under = original !== undefined || (o.known === false && before !== undefined);
    return put(file, path, under || before === null ? null : undefined);
  }
  return put(file, path, before === undefined && same(value, original) ? undefined : value);
}

/** One language of a text; the others stay as they are in effect. */
export function setText(file: BrandFile, path: Field, lang: keyof UiText, value: string, o: Originals): BrandFile {
  const all = { ...(effective(file, o.base, path) as UiText | undefined) };
  if (value) all[lang] = value;
  else delete all[lang];
  return setField(file, path, all, o);
}

/** The fields that differ between two files. */
export const changedFields = (a: BrandFile, b: BrandFile): Field[] =>
  BRAND_FIELDS.filter((f) => !same(valueAt(a, f), valueAt(b, f)));

/** Someone else's file with what I changed since `saved` put over it: their other fields stay. */
export const rebase = (mine: BrandFile, saved: BrandFile, theirs: BrandFile): BrandFile =>
  changedFields(mine, saved).reduce((file, f) => put(file, f, valueAt(mine, f)), theirs);

/** The problems of a field, those of its languages included. */
export const problemsOf = (problems: readonly BrandProblem[], path: string) =>
  problems.filter((p) => p.path === path || p.path.startsWith(`${path}.`));

/** The field a problem is about; null when it is about the whole file. */
export const fieldOf = (p: BrandProblem): Field | null =>
  BRAND_FIELDS.find((f) => p.path === f || p.path.startsWith(`${f}.`)) ?? null;

// ---- the menu

export type MenuRow = { key: string; group: MenuGroup; label: Label; names: UiText; hidden: boolean };

/** Every entry in the order the back office shows it: named ones first in their group, the others as usual. */
export function menuRows(usual: readonly MenuItem[], entries: readonly BrandMenuEntry[] = []): MenuRow[] {
  const at = new Map(entries.map((e, i) => [e.key, i]));
  const groups = [...new Set(usual.map((m) => m.group))];
  return groups.flatMap((g) =>
    usual
      .filter((m) => m.group === g)
      .sort((a, b) => (at.get(a.key) ?? Infinity) - (at.get(b.key) ?? Infinity) || 0)
      .map((m) => {
        const e = entries[at.get(m.key) ?? -1];
        return { ...m, names: e?.label ?? {}, hidden: !!e?.hidden };
      }),
  );
}

/**
 * The entries to write for these rows: all of them, in order, since one that is left out goes after the
 * others. None when nothing differs from the usual menu.
 */
export function menuEntries(rows: readonly MenuRow[], usual: readonly MenuItem[]): BrandMenuEntry[] {
  const plain = menuRows(usual);
  if (rows.every((r, i) => r.key === plain[i]?.key && !r.hidden && !Object.keys(r.names).length)) return [];
  return rows.map(({ key, names, hidden }) => ({
    key,
    ...(Object.keys(names).length ? { label: names } : {}),
    ...(hidden ? { hidden: true } : {}),
  }));
}

/** An entry moved by one place, or to where another is; only inside its own group. */
export function moveRow(rows: readonly MenuRow[], key: string, to: number | string): MenuRow[] {
  const from = rows.findIndex((r) => r.key === key);
  const target = typeof to === 'number' ? from + to : rows.findIndex((r) => r.key === to);
  if (from < 0 || target === from || rows[target]?.group !== rows[from]!.group) return [...rows];
  const out = [...rows];
  out.splice(target, 0, out.splice(from, 1)[0]!);
  return out;
}

// ---- the preview

/** The look the back office would have with this file, as the engine works it out (packages/api, loadBrand). */
export function previewLook(o: {
  file: BrandFile;
  identity: Identity;
  /** Where the preview loads a file of the project from; null when it can't. */
  url(address: string): string | null;
  /** Whether the client's font has several weights in one file. */
  variable: boolean;
}): Pick<PreviewState, 'look' | 'fontFace' | 'mail'> {
  const { identity } = o;
  const menuKeys = identity.menu.length ? identity.menu.map((m) => m.key) : undefined;
  const { brand } = mergeBrand(identity.base, parseBrandFile(o.file, { menuKeys }).brand);
  /** A file the engine would refuse is left out here too. */
  const shown = (kind: keyof typeof BRAND_ASSET_PATHS, address: string | undefined) => {
    if (!address) return null;
    const path = BRAND_ASSET_PATHS[kind];
    const bad = (from: object | null, problems: BrandProblem[]) =>
      !!from && valueAt(from, path) === address && problemsOf(problems, path).length > 0;
    return bad(identity.file, identity.problems) || bad(identity.base, identity.baseProblems) ? null : o.url(address);
  };
  const { logo, logoDark, favicon, font, signIn, ...rest } = brandLook(brand);
  const file = 'file' in font ? shown('font', font.file) : null;
  const own = file ? clientFont(file, o.variable) : null;
  const family =
    own?.family ??
    ('family' in font ? font.family : (brandLook({ name: brand.name }).font as { family: string }).family);
  const { image, ...words } = signIn;
  const files = {
    logo: shown('logo', logo),
    logoDark: shown('logoDark', logoDark),
    favicon: shown('favicon', favicon),
    image: shown('signInImage', image),
  };
  const mailLogo = mailLogos(brand).reduce<string | null>((got, m) => got ?? shown(m.kind, m.address), null);
  return {
    look: {
      ...rest,
      ...(files.logo ? { logo: files.logo } : {}),
      ...(files.logoDark ? { logoDark: files.logoDark } : {}),
      ...(files.favicon ? { favicon: files.favicon } : {}),
      font: { family },
      signIn: { ...words, ...(files.image ? { image: files.image } : {}) },
    },
    fontFace: own?.fontFace ?? '',
    mail: { brand, logo: mailLogo },
  };
}

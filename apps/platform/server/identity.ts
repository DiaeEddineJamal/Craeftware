/*
 * The client's identity as the Brand tab edits it (DECISIONS.md D159, D167): `custom/brand.json` and
 * `custom/assets`, read and written by @craeftware/cli's brand functions, with what the project's own site
 * definition says beside it. Nothing here checks a value or builds a path: those functions do.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BrandError,
  checkBrand,
  CliError,
  readBrand,
  readBrandAsset,
  saveBrandAsset,
  writeBrand,
  type BrandState,
} from '@craeftware/cli';
import {
  BRAND_ASSETS,
  brandFont,
  mergeBrand,
  type Brand,
  type BrandAssetKind,
  type BrandFile,
  type BrandProblem,
  type Label,
  type MenuItem,
} from '@craeftware/schema';
import { brandSite, type Reading, type SiteSummary } from './describe.js';

export type Identity = {
  /** The file as it was read: sent back with a save, so nobody's change is overwritten. */
  version: string;
  /** What custom/brand.json says, its wrong parts left out; null without a readable file. */
  file: BrandFile | null;
  /** What is wrong in the file as it is on disk. */
  problems: BrandProblem[];
  /** The site definition's own identity: what a field goes back to. */
  base: Brand;
  /** What is wrong with the files `base` names: the back office leaves those out. */
  baseProblems: BrandProblem[];
  /** Every entry the menu may have, in its usual order; empty while the site can't be read. */
  menu: MenuItem[];
  /** Whether the site definition was read: without it `base` is a guess and `menu` is empty. */
  known: boolean;
  /** How the last reading of the site definition ended. */
  reading: Reading;
  /** Whether this project's core reads custom/brand.json (an older one does not). */
  applies: boolean;
  /** When custom/brand.json last changed. */
  changedAt: string | null;
  /** What the preview shows of the site: its languages, pages, collections and settings. */
  site: {
    locales: SiteSummary['locales'];
    defaultLocale: string;
    pages: { slug: string; label: Label; route: string; blocks: boolean; sections: number }[];
    collections: { name: string; label: Label }[];
    settings: { key: string; label: Label }[];
  } | null;
};

/** The project has no custom/ folder, or a file that can't be written now. */
export class IdentityError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** Runs one of the CLI's brand functions; what it refuses that isn't a field's problem gets a code of its own. */
function guarded<T>(work: () => T): T {
  try {
    return work();
  } catch (e) {
    if (e instanceof BrandError) throw e;
    if (e instanceof CliError) throw new IdentityError(409, 'project_incomplete');
    if (['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? ''))
      throw new IdentityError(409, 'file_busy');
    throw e;
  }
}

/**
 * The parts of the site definition's identity that are files, to check them as the back office will. One it
 * serves elsewhere on its own address (/uploads/logo.png, an older site) is shown as it is, so not looked at.
 */
function filesOf(brand: Brand): BrandFile {
  const { logo, logoDark, favicon, font, signIn, email } = brand;
  const checked = (v: string | undefined) => !!v && !/^\/(?!\/|assets\/)/.test(v);
  return {
    ...(checked(logo) ? { logo } : {}),
    ...(checked(logoDark) ? { logoDark } : {}),
    ...(checked(favicon) ? { favicon } : {}),
    ...(checked(font) && /\.woff2$/i.test(font!) ? { font } : {}),
    ...(checked(signIn?.image) ? { signIn: { image: signIn!.image } } : {}),
    ...(checked(email?.logo) ? { email: { logo: email!.logo } } : {}),
  };
}

/** Written as custom/brand.json writes it, so the same font or colour is seen as the same. */
function plain(brand: Brand): Brand {
  const primary = brand.colors?.primary;
  return {
    ...brand,
    ...(brand.font ? { font: brandFont(brand.font)?.key ?? brand.font } : {}),
    ...(primary ? { colors: { ...brand.colors, primary: primary.toLowerCase() } } : {}),
  };
}

const mtime = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.mtime.toISOString() ?? null;

type Site = Awaited<ReturnType<typeof brandSite>>;
function answer(root: string, s: Site, state: BrandState): Identity {
  const core = path.join(root, 'core', 'server.ts');
  const base = plain(mergeBrand(s.site.brand ?? { name: s.site.name }, {}).brand);
  return {
    version: state.version,
    file: state.file,
    problems: state.problems,
    base,
    baseProblems: checkBrand(root, filesOf(base)),
    menu: state.menu,
    known: s.known,
    reading: s.reading,
    applies: fs.existsSync(core) && /\bbrandFile\b/.test(fs.readFileSync(core, 'utf8')),
    changedAt: mtime(path.join(root, 'custom', 'brand.json')),
    site: s.summary && {
      locales: s.summary.locales,
      defaultLocale: s.summary.defaultLocale,
      pages: s.summary.pages.map((p) => ({
        slug: p.slug,
        label: p.label,
        route: p.route,
        blocks: p.blocks,
        sections: p.sections.length,
      })),
      collections: s.summary.collections.map(({ name, label }) => ({ name, label })),
      settings: s.summary.settings.map(({ key, label }) => ({ key, label })),
    },
  };
}

/** The identity of a project. `fresh`: read its site definition again even when the last reading failed. */
export async function identityOf(root: string, o: { fresh?: boolean } = {}): Promise<Identity> {
  const s = await brandSite(root, o.fresh ? 'fresh' : 'read');
  return guarded(() => answer(root, s, readBrand(root, s.site)));
}

/**
 * Writes the whole file when it is still the one of `version`. Nothing is built: the last reading of the
 * site definition is enough. A changed file is answered as it is now, to choose between the two.
 */
export async function saveIdentity(
  root: string,
  file: BrandFile,
  version: string,
): Promise<{ saved: Identity } | { current: Identity }> {
  const s = await brandSite(root, 'last');
  return guarded(() => {
    try {
      return { saved: answer(root, s, writeBrand(root, file, s.site, { version })) };
    } catch (e) {
      if (e instanceof BrandError && e.problems.some((p) => p.code === 'changed_since'))
        return { current: answer(root, s, readBrand(root, s.site)) };
      throw e;
    }
  });
}

export const isAssetKind = (kind: string): kind is BrandAssetKind => Object.hasOwn(BRAND_ASSETS, kind);
/** The largest file any use takes: a longer body is refused before it is read whole. */
export const LARGEST_ASSET = Math.max(...Object.values(BRAND_ASSETS).map((a) => a.maxBytes));
export const saveAsset = (root: string, kind: BrandAssetKind, name: string, bytes: Uint8Array) =>
  guarded(() => saveBrandAsset(root, kind, { name, bytes }));
export const readAsset = (root: string, name: string) => guarded(() => readBrandAsset(root, `/assets/${name}`));

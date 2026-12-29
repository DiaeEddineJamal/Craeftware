/*
 * A project's identity, for the tool that edits it (Sinopis's Brand screen): read what is in effect and
 * where each value comes from, check, write, save a picture or a font. Only `custom/brand.json` and
 * `custom/assets/` are ever written; the site definition's TypeScript, which the client may have edited,
 * is neither parsed nor rewritten, and an upgrade never touches either.
 *
 * No code of the project runs here. What its site definition says (`brand`, its collections and
 * settings, for the menu) is given by the caller, who read it from the built project.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BRAND_ASSETS,
  backOfficeMenu,
  BRAND_ASSET_PATHS,
  brandAssetName,
  brandProblem,
  checkBrandAsset,
  mergeBrand,
  parseBrandFile,
  type Brand,
  type BrandAssetKind,
  type BrandFile,
  type BrandOrigin,
  type BrandProblem,
  type Label,
  type MenuItem,
} from '@craeftware/schema';
import { CliError } from './core.js';

/** What the project's site definition says, as `site` from custom/site (or a description of it). */
export type BrandSite = {
  name: string;
  brand?: Brand;
  collections?: readonly { name: string; label: Label }[];
  settings?: readonly { key: string; label: Label }[];
};

export type BrandState = {
  /** What is in effect: the site definition's brand with the file's over it. */
  brand: Brand;
  /** What custom/brand.json says on its own, its wrong parts left out; null without a readable file. */
  file: BrandFile | null;
  /** For each field (`colors.primary`, `signIn.title`…): the file, the site definition, or Craeftware's default. */
  origins: Record<string, BrandOrigin>;
  /** What is wrong in the file as it is, pictures and fonts included. */
  problems: BrandProblem[];
  /** Every entry the back office's menu may have, in its usual order; empty without the site's collections. */
  menu: MenuItem[];
  /** The file as it was read: give it to `writeBrand` so that nobody's change is overwritten. */
  version: string;
};

/** A refused write or file: what is wrong, field by field. */
export class BrandError extends CliError {
  constructor(readonly problems: BrandProblem[]) {
    super(`The brand is not valid:\n  - ${problems.map((p) => `${p.path || 'file'}: ${p.message.en}`).join('\n  - ')}`);
    this.name = 'BrandError';
  }
}

const FILE = 'brand.json';
const MAX_FILE = 256 * 1024;
const NAMES: Record<BrandAssetKind, string> = {
  logo: 'logo',
  logoDark: 'logo-dark',
  favicon: 'favicon',
  font: 'font',
  signInImage: 'sign-in',
  emailLogo: 'email-logo',
};
const TYPES: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
};

const lstat = (p: string) => fs.lstatSync(p, { throwIfNoEntry: false });

/**
 * The project's custom/ (or custom/assets), really inside the project: a link that leads elsewhere is
 * refused, so nothing is read or written outside it.
 */
function folder(root: string, name: 'custom' | 'custom/assets', make = false): string | null {
  let at = fs.realpathSync(path.resolve(root));
  for (const part of name.split('/')) {
    const next = path.join(at, part);
    const s = lstat(next);
    if (!s) {
      // only the assets folder may be missing from a project
      if (part !== 'assets') throw new CliError(`${root} is not a project: it has no custom/ folder.`);
      if (!make) return null;
      fs.mkdirSync(next);
    } else if (!s.isDirectory() || path.dirname(fs.realpathSync(next)) !== at)
      throw new BrandError([brandProblem('', 'file_outside')]);
    at = next;
  }
  return at;
}

const plainFile = (file: string) => {
  const s = lstat(file);
  if (s && !s.isFile()) throw new BrandError([brandProblem('', 'file_outside')]);
  return s;
};

function readText(root: string): string | null {
  const file = path.join(folder(root, 'custom')!, FILE);
  const s = plainFile(file);
  if (!s) return null;
  if (s.size > MAX_FILE) throw new BrandError([brandProblem('', 'file_too_big', { max: MAX_FILE / 1024 })]);
  return fs.readFileSync(file, 'utf8');
}

const versionOf = (text: string | null) =>
  text === null ? 'none' : crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
const menuOf = (site: BrandSite) =>
  site.collections && site.settings
    ? backOfficeMenu({ collections: site.collections, settings: site.settings })
    : undefined;

/** Where the file of an address is, its type and size, without reading it. */
function assetFile(root: string, address: string): { file: string; contentType: string; size: number } | null {
  const name = brandAssetName(address);
  const dir = folder(root, 'custom/assets');
  if (!name || !dir) return null;
  const file = path.join(dir, name);
  const contentType = TYPES[path.extname(name).slice(1).toLowerCase()];
  const s = lstat(file);
  return contentType && s?.isFile() ? { file, contentType, size: s.size } : null;
}

/** No use of a file accepts one larger: a film dropped in custom/assets is never read into memory. */
const LARGEST = Math.max(...Object.values(BRAND_ASSETS).map((a) => a.maxBytes));

/** A picture or font of the project, for a preview: null when it is not a file in custom/assets, or a huge one. */
export function readBrandAsset(root: string, address: string): { bytes: Uint8Array; contentType: string } | null {
  const found = assetFile(root, address);
  if (!found || found.size > LARGEST) return null;
  return { bytes: fs.readFileSync(found.file), contentType: found.contentType };
}

const at = (brand: BrandFile, dotted: string): unknown =>
  dotted.split('.').reduce<any>((v, k) => (v && typeof v === 'object' ? v[k] : undefined), brand);

/** The problems of the files a brand names: each must be there, and be what it says. */
function fileProblems(root: string, brand: BrandFile): BrandProblem[] {
  return (Object.entries(BRAND_ASSET_PATHS) as [BrandAssetKind, string][]).flatMap(([kind, where]) => {
    const address = at(brand, where);
    if (typeof address !== 'string' || !address.startsWith('/')) return [];
    const found = assetFile(root, address);
    if (!found) return [brandProblem(where, 'file_missing')];
    const { maxBytes } = BRAND_ASSETS[kind];
    if (found.size > maxBytes) return [brandProblem(where, 'file_too_big', { max: Math.round(maxBytes / 1024) })];
    const checked = checkBrandAsset(kind, address, fs.readFileSync(found.file), where);
    return 'problem' in checked ? [checked.problem] : [];
  });
}

/** The identity of a project folder: what is in effect, where each value comes from, what is wrong. */
export function readBrand(root: string, site: BrandSite): BrandState {
  const text = readText(root);
  const menu = menuOf(site);
  let file: BrandFile | null = null;
  let problems: BrandProblem[] = [];
  if (text !== null) {
    let data: unknown;
    let json = true;
    try {
      data = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      json = false;
      problems = [brandProblem('', 'not_json')];
    }
    if (json) {
      const parsed = parseBrandFile(data, { menuKeys: menu?.map((m) => m.key) });
      file = parsed.brand;
      problems = [...parsed.problems, ...fileProblems(root, parsed.brand)];
    }
  }
  const { brand, origins } = mergeBrand(site.brand ?? { name: site.name }, file ?? {});
  return { brand, file, origins, problems, menu: menu ?? [], version: versionOf(text) };
}

/** What would be refused in this brand for this project; none when `writeBrand` takes it. */
export function checkBrand(root: string, file: unknown, site?: BrandSite): BrandProblem[] {
  const { brand, problems } = parseBrandFile(file, {
    menuKeys: site && menuOf(site)?.map((m) => m.key),
  });
  return [...problems, ...fileProblems(root, brand)];
}

const pause = new Int32Array(new SharedArrayBuffer(4));

/**
 * Replaces a file in one step: a reader sees the old one or the new one, never half of it. On Windows the
 * step is refused while another program has the file open (an editor, an antivirus), for an instant: it is
 * tried again for up to two seconds (DECISIONS.md D157).
 */
function replace(file: string, data: string | Uint8Array) {
  const temp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temp, data, { flag: 'wx' });
    for (const end = Date.now() + 2000; ;)
      try {
        fs.renameSync(temp, file);
        break;
      } catch (e) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '') || Date.now() > end)
          throw e;
        Atomics.wait(pause, 0, 0, 20);
      }
  } catch (e) {
    fs.rmSync(temp, { force: true });
    throw e;
  }
}

/**
 * Writes custom/brand.json: the whole file, so send every field to keep (`BrandState.file` with the
 * changes). A field left out takes the site definition's value again; `null` means none.
 * Throws a BrandError when anything is wrong, or when the file is no longer the one of `version`.
 */
export function writeBrand(root: string, file: BrandFile, site: BrandSite, o: { version?: string } = {}): BrandState {
  const target = path.join(folder(root, 'custom')!, FILE);
  // first: what else is wrong may only be so in the version that is no longer there
  if (o.version !== undefined && versionOf(readText(root)) !== o.version)
    throw new BrandError([brandProblem('', 'changed_since')]);
  const problems = checkBrand(root, file, site);
  if (problems.length) throw new BrandError(problems);
  plainFile(target);
  replace(target, JSON.stringify(parseBrandFile(file).brand, null, 2) + '\n');
  return readBrand(root, site);
}

/**
 * Saves a picture or a font in custom/assets and returns the address to write in the brand. The file's
 * name is ours, from its use and its content: the one sent only says the type, which the content must
 * match. The brand doesn't change until `writeBrand`. Throws a BrandError when the file is refused.
 */
export function saveBrandAsset(
  root: string,
  kind: BrandAssetKind,
  file: { name: string; bytes: Uint8Array },
): { address: string; size: number } {
  const checked = checkBrandAsset(kind, file.name, file.bytes, BRAND_ASSET_PATHS[kind]);
  if ('problem' in checked) throw new BrandError([checked.problem]);
  const dir = folder(root, 'custom/assets', true)!;
  const hash = crypto.createHash('sha256').update(file.bytes).digest('hex').slice(0, 10);
  const name = `${NAMES[kind]}-${hash}.${checked.extension}`;
  const target = path.join(dir, name);
  plainFile(target);
  replace(target, file.bytes);
  return { address: `/assets/${name}`, size: file.bytes.length };
}

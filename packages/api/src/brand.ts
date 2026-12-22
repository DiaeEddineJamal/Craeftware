/*
 * The client's identity as the engine applies it (custom/brand.json over the site definition's `brand`,
 * @frescokit/schema's brand.ts): read once at start, never written here. There is no route to change it:
 * our team does, in the project's files, and it arrives with a deployment.
 *
 * A mistake in it never stops the server: the wrong part is left out and named in the log.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  backOfficeMenu,
  BRAND_ASSET_PATHS,
  brandAssetName,
  brandLook,
  checkBrandAsset,
  mergeBrand,
  parseBrandFile,
  woff2Info,
  type Brand,
  type BrandAssetKind,
  type BrandFile,
  type BrandLook,
  type Site,
} from '@frescokit/schema';
import type { Logger } from './config.js';
import type { MailLogo } from './mail-layout.js';

/** What the back office gets: a look whose font is always a CSS family. */
export type ClientLook = Omit<BrandLook, 'font'> & { font: { family: string } };
export type Identity = { brand: Brand; look: ClientLook; fontFace: string; emailLogo?: MailLogo };

/** What the public site and the editors' schema get of the brand: the design, not the back office's settings. */
export const publicBrand = ({ name, logo, logoDark, favicon, colors, font, radius }: Brand): Brand => ({
  name,
  ...(logo ? { logo } : {}),
  ...(logoDark ? { logoDark } : {}),
  ...(favicon ? { favicon } : {}),
  ...(colors ? { colors } : {}),
  ...(font ? { font } : {}),
  ...(radius === undefined ? {} : { radius }),
});

const MAX_FILE = 256 * 1024;
const FONT = "'Client Font'";

function readBrandFile(file: string | undefined, menuKeys: string[], log: Logger): BrandFile {
  if (!file) return {};
  let text: string;
  try {
    if (fs.statSync(file).size > MAX_FILE) throw new Error('the file is too large');
    text = fs.readFileSync(file, 'utf8');
  } catch (e: any) {
    if (e?.code !== 'ENOENT') log.error('custom/brand.json was not read:', e?.message ?? e);
    return {};
  }
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    log.error('custom/brand.json is not valid JSON: the identity of the site definition is used.');
    return {};
  }
  const { brand, problems } = parseBrandFile(data, { menuKeys });
  for (const p of problems) log.warn(`custom/brand.json: ${p.path || 'file'}: ${p.message.en} It is left out.`);
  return brand;
}

/** The bytes of `/assets/<name>`, only when it is a file really inside the assets folder. */
function readAsset(dir: string | undefined, address: string): Uint8Array | null {
  const name = brandAssetName(address);
  if (!dir || !name) return null;
  try {
    const root = fs.realpathSync(dir);
    const file = fs.realpathSync(path.join(root, name));
    if (path.dirname(file) !== root || !fs.statSync(file).isFile()) return null;
    return fs.readFileSync(file);
  } catch {
    return null;
  }
}

export function loadBrand(site: Site, o: { file?: string; assets?: string; log: Logger }): Identity {
  const menuKeys = backOfficeMenu(site).map((m) => m.key);
  const { brand } = mergeBrand(site.brand, readBrandFile(o.file, menuKeys, o.log));
  const look = brandLook(brand);
  const signIn = { ...look.signIn };
  /** The file of one use: its bytes, or nothing (said in the log) when it is missing or not what it says. */
  const asset = (kind: BrandAssetKind, address: string | undefined) => {
    if (!address?.startsWith('/assets/')) return null;
    const bytes = readAsset(o.assets, address);
    const checked = bytes && checkBrandAsset(kind, address, bytes);
    if (!bytes || !checked || 'problem' in checked) {
      const why = checked && 'problem' in checked ? checked.problem.message.en : 'The file is not in custom/assets.';
      o.log.warn(`brand: ${BRAND_ASSET_PATHS[kind]} (${address}): ${why} It is left out.`);
      return null;
    }
    // the address changes with the content: a new logo shows at once, not when a cache ends
    const version = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 10);
    return { bytes, address: `${address}?v=${version}` };
  };
  const shown = (kind: BrandAssetKind, address: string | undefined) =>
    address?.startsWith('/assets/') ? asset(kind, address)?.address : address;

  if (brand.logo && !look.logo)
    o.log.warn(
      `brand: logo (${brand.logo}): the back office shows no picture from another website; the site's initial is shown. Add the logo as a file of the project (custom/assets).`,
    );
  const logo = shown('logo', look.logo);
  const logoDark = shown('logoDark', look.logoDark);
  const favicon = shown('favicon', look.favicon);
  const image = shown('signInImage', signIn.image);
  delete signIn.image;

  let family = 'family' in look.font ? look.font.family : '';
  let fontFace = '';
  if ('file' in look.font) {
    const found = asset('font', look.font.file);
    const fallback = brandLook({ name: brand.name }).font as { family: string };
    family = found ? `${FONT}, ${fallback.family}` : fallback.family;
    if (found) {
      const weight = woff2Info(found.bytes)?.variable ? 'font-weight:100 900;' : '';
      fontFace = `@font-face{font-family:${FONT};src:url("${found.address}") format("woff2");${weight}font-display:block}`;
    }
  }

  // mail apps show neither SVG nor WebP: the brand's e-mail logo, else its logo when it is a PNG or JPEG
  const raster = /\.(png|jpe?g)$/i;
  const mail =
    asset('emailLogo', brand.email?.logo) ??
    (brand.logo && raster.test(brand.logo) && logo ? asset('logo', brand.logo) : null);
  const emailLogo = mail
    ? { content: mail.bytes, contentType: /\.png\?/i.test(mail.address) ? 'image/png' : 'image/jpeg' }
    : undefined;

  const { logo: _l, logoDark: _d, favicon: _f, ...rest } = look;
  return {
    brand,
    look: {
      ...rest,
      ...(logo ? { logo } : {}),
      ...(logoDark ? { logoDark } : {}),
      ...(favicon ? { favicon } : {}),
      font: { family },
      signIn: { ...signIn, ...(image ? { image } : {}) },
    },
    fontFace,
    ...(emailLogo ? { emailLogo } : {}),
  };
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The tab's icon of a client who gave none: the initial on their colour, as in the menu. */
function initialIcon({ name, accents }: ClientLook): string {
  const { accent, foreground } = accents.light;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${accent}"/>` +
    `<text x="16" y="22" font-family="sans-serif" font-size="18" font-weight="600" text-anchor="middle" fill="${foreground}">${esc([...name.trim()][0] ?? '')}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Puts the identity in the back office's page before it leaves: title, icon, colours, font and corners as
 * CSS, and the rest as data its scripts read. The data is JSON in a script element of a data type, which
 * browsers never run (the policy allows scripts from files only), with every `<` escaped.
 */
export function brandHead({ look, fontFace }: Identity): (html: string) => string {
  const vars = (a: ClientLook['accents']['light']) =>
    `--primary:${a.accent};--primary-foreground:${a.foreground};--primary-ink:${a.ink}`;
  // :root:root wins over the stylesheet's own :root, whichever comes first
  const css =
    `${fontFace}:root:root{${vars(look.accents.light)};--font-brand:${look.font.family};--radius:${look.radius / 16}rem}` +
    `:root:root.dark{${vars(look.accents.dark)}}`;
  const head =
    `<title>${esc(look.name)}</title>` +
    `<link rel="icon" href="${esc(look.favicon ?? initialIcon(look))}">` +
    `<style>${css}</style>` +
    `<script type="application/json" id="fk-brand">${JSON.stringify(look).replace(/</g, '\\u003c')}</script>`;
  // the built page says where; the function form keeps "$&" in a name as it is
  return (html) =>
    html.includes('<!--fk-brand-->')
      ? html.replace(/<title>[^<]*<\/title>/, '').replace('<!--fk-brand-->', () => head)
      : html.replace(/<\/head>/i, () => `${head}</head>`);
}

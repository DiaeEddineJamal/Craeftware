/*
 * The files of a brand, checked by what is in them and not by their name (custom/assets): pure
 * functions over bytes, for the tool that saves one and for the engine that shows it.
 */
import { BRAND_ASSETS, brandProblem, type BrandAssetKind, type BrandProblem } from './brand.js';

const ascii = (b: Uint8Array, start: number, end: number) => String.fromCharCode(...b.subarray(start, end));
const starts = (b: Uint8Array, bytes: number[]) => bytes.every((v, i) => b[i] === v);

/** An SVG that runs or loads something: code, event handlers, embedded documents, entities. */
const SVG_UNSAFE =
  /<(?:[\w-]+:)?(?:script|foreignobject|iframe|embed|object|handler|listener)\b|<!entity|<!doctype|<\?xml-stylesheet|\bon[a-z]+\s*=|javascript:|data:text\/html|@import|expression\s*\(/i;
// what an address in it may be: a part of itself, or a picture inside it
const SVG_ADDRESS = /(?:^|[\s"'])(?:[\w-]+:)?(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const SVG_CSS_URL = /url\(\s*["']?\s*([^"')\s]*)/gi;
const INSIDE = /^(#|data:image\/(png|jpeg|gif|webp)[;,]|$)/i;

/**
 * The line older drawing programs put first, `<!DOCTYPE svg PUBLIC "…" "…">`: it names a format and declares
 * nothing (no `[ … ]`), and browsers don't fetch it. One of those is not looked at; any other is refused.
 */
const SVG_DOCTYPE = /<!doctype\s+svg(?:\s+(?:public|system)(?:\s+(?:"[^"<>[\]]*"|'[^'<>[\]]*')){1,2})?\s*>/i;

/** Whether an SVG's text is a picture and nothing else: no code, nothing from elsewhere. */
export function isPlainSvg(source: string): boolean {
  const text = source.replace(SVG_DOCTYPE, ' ');
  if (SVG_UNSAFE.test(text)) return false;
  for (const m of text.matchAll(SVG_ADDRESS)) if (!INSIDE.test((m[1] ?? m[2] ?? m[3] ?? '').trim())) return false;
  for (const m of text.matchAll(SVG_CSS_URL)) if (!INSIDE.test(m[1]!)) return false;
  // an animation may write an address or a handler after the file is read
  return !/attributename\s*=\s*["']?\s*(?:[\w-]+:)?(?:href|on\w+)/i.test(text);
}

/** The table tags WOFF2 names by a number; `fvar` is the one that makes a font variable. */
const FVAR = 47;
const GLYF = 10;
const LOCA = 11;

/** Reads a WOFF2 file's header: null when it is not one, else whether the font has variable weights. */
export function woff2Info(b: Uint8Array): { variable: boolean } | null {
  if (b.length < 48 || ascii(b, 0, 4) !== 'wOF2') return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tables = view.getUint16(12);
  if (view.getUint32(8) !== b.length || !tables || tables > 200) return null;
  let at = 48;
  const number = () => {
    for (let i = 0, n = 0; i < 5; i++) {
      const v = b[at++];
      if (v === undefined) return null;
      n = n * 128 + (v & 0x7f);
      if (!(v & 0x80)) return n;
    }
    return null;
  };
  let variable = false;
  for (let i = 0; i < tables; i++) {
    const flags = b[at++];
    if (flags === undefined) return null;
    const known = flags & 0x3f;
    const transform = flags >> 6;
    if (known === 0x3f) {
      if (ascii(b, at, at + 4) === 'fvar') variable = true;
      at += 4;
    } else if (known === FVAR) variable = true;
    if (number() === null) return null;
    const transformed = known === GLYF || known === LOCA ? transform === 0 : transform !== 0;
    if (transformed && number() === null) return null;
  }
  return { variable };
}

/** Whether the bytes are what the extension says. */
function matches(ext: string, b: Uint8Array): boolean {
  switch (ext) {
    case 'png':
      return starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) && ascii(b, 12, 16) === 'IHDR';
    case 'jpg':
    case 'jpeg':
      return starts(b, [0xff, 0xd8, 0xff]);
    case 'webp':
      return ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP';
    case 'ico':
      return b.length > 22 && starts(b, [0, 0, 1, 0]) && b[4]! + b[5]! * 256 > 0;
    case 'woff2':
      return !!woff2Info(b);
    default:
      return false;
  }
}

/** The extension of a file for this use from its content (`jpg` for a `.jpeg`), or what is wrong with it. */
export function checkBrandAsset(
  kind: BrandAssetKind,
  fileName: string,
  bytes: Uint8Array,
  path: string = kind,
): { extension: string } | { problem: BrandProblem } {
  const { extensions, maxBytes } = BRAND_ASSETS[kind];
  const types = extensions.join(', ');
  const ext = /\.([a-z0-9]{1,5})$/i.exec(fileName)?.[1]?.toLowerCase() ?? '';
  if (!extensions.includes(ext)) return { problem: brandProblem(path, 'file_type', { types }) };
  if (!bytes.length) return { problem: brandProblem(path, 'file_empty') };
  if (bytes.length > maxBytes)
    return { problem: brandProblem(path, 'file_too_big', { max: Math.round(maxBytes / 1024) }) };
  if (ext === 'svg') {
    let text: string;
    try {
      // UTF-8 only: a check on text read in another encoding would not see what a browser reads
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return { problem: brandProblem(path, 'file_content', { types: 'SVG' }) };
    }
    const root = text
      .replace(/^\s*<\?xml[^>]*\?>/i, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(SVG_DOCTYPE, ' ');
    if (text.includes('\0') || /encoding\s*=\s*["'](?!utf-?8)/i.test(text.slice(0, 200)))
      return { problem: brandProblem(path, 'file_content', { types: 'SVG' }) };
    if (!isPlainSvg(text)) return { problem: brandProblem(path, 'svg_unsafe') };
    if (!/^\s*<svg[\s>]/i.test(root)) return { problem: brandProblem(path, 'file_content', { types: 'SVG' }) };
    return { extension: 'svg' };
  }
  if (!matches(ext, bytes)) return { problem: brandProblem(path, 'file_content', { types: ext.toUpperCase() }) };
  return { extension: ext === 'jpeg' ? 'jpg' : ext };
}

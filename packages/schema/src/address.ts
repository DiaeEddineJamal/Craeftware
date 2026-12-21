/*
 * The addresses editors type: links, menus, images, videos. A site puts them in `href` and `src`,
 * where `javascript:` or `data:` would run code for every visitor, so only http, https, mailto,
 * tel, paths of the site and anchors are accepted.
 *
 * The API refuses to save any other address (nothing is dropped silently) and never publishes one
 * an older version stored.
 */
import { labelText, type Field, type Label } from './fields.js';

const SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

/** What browsers skip in an address, and invisible characters that would hide a scheme from a reader. */
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0020\u007f-\u00a0\u00ad\u061c\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\ufeff]/g;

const NAMED: Record<string, string> = { colon: ':', sol: '/', bsol: '\\', tab: '\t', newline: '\n', amp: '&' };

/** The entities that can hide a scheme or a slash, decoded: a template that doesn't escape would decode them. */
const decodeEntities = (s: string) =>
  s
    .replace(/&#(?:x([0-9a-f]+)|([0-9]+));?/gi, (_, hex?: string, dec?: string) => {
      const n = hex ? parseInt(hex, 16) : parseInt(dec!, 10);
      return n <= 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/&(colon|sol|bsol|tab|newline|amp);/gi, (_, name: string) => NAMED[name.toLowerCase()]!);

function safe(address: string): boolean {
  // browsers read a backslash as a slash
  const s = address.replace(INVISIBLE, '').replace(/\\/g, '/');
  if (s.startsWith('//')) return false; // another site, looking like a path
  const head = /^[^/?#]*/.exec(s)![0];
  const colon = head.indexOf(':');
  return colon < 0 || SCHEMES.has(head.slice(0, colon).toLowerCase());
}

/** Whether an address may be stored and published. An address without a scheme is a path of the site. */
export function isSafeAddress(address: string): boolean {
  // decoded until nothing changes: `&amp;#58;` hides a colon behind two layers
  for (let s = address, i = 0; i < 5; i++) {
    if (!safe(s)) return false;
    const next = decodeEntities(s);
    if (next === s) return true;
    s = next;
  }
  return false;
}

/** Keys that hold an address whatever their field's type: many sites declare `href` as a text field. */
const ADDRESS_KEY =
  /^(href|src|url|uri|link|lien|poster)$|[_-](href|src|url|uri|link|lien|poster)$|[a-z0-9](Href|Src|Url|URL|Uri|URI|Link|Lien|Poster)$/;

/** Script in a text field no name gives away. Prose such as "JavaScript: the basics" is not one. */
const isScript = (text: string) => {
  const s = decodeEntities(text).replace(INVISIBLE, '');
  if (/^data:[a-z]+\/[a-z]/i.test(s)) return true;
  return /^(javascript|vbscript):/i.test(s) && (!/:\s/.test(text) || /[(=`[]/.test(s));
};

type Visit = (address: string, path: string[], labels: Label[]) => string;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** One value per language (`{ fr: '/a', en: '/b' }`), as opposed to an image or a link object. */
const isLocaleMap = (v: Record<string, unknown>) =>
  Object.keys(v).every((k) => /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(k) && !['src', 'alt', 'url'].includes(k));

/**
 * What is stored where an address goes: the address, one per language, an object holding it (under
 * src, poster or href), or a list of any of them, which a page would write as text.
 */
function address(v: unknown, path: string[], labels: Label[], visit: Visit): unknown {
  if (typeof v === 'string') return visit(v, path, labels);
  if (Array.isArray(v)) return v.map((x, i) => address(x, [...path, String(i)], labels, visit));
  if (isObject(v) && isLocaleMap(v))
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, address(x, [...path, k], labels, visit)]));
  return walk(undefined, v, path, labels, visit);
}

function walk(fields: readonly Field[] | undefined, data: unknown, path: string[], labels: Label[], visit: Visit): any {
  if (typeof data === 'string') return isScript(data) ? visit(data, path, labels) : data;
  if (Array.isArray(data)) return data.map((x, i) => walk(fields, x, [...path, String(i)], labels, visit));
  if (!isObject(data)) return data;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(data)) {
    const field = fields?.find((x) => x.name === key);
    const p = [...path, key];
    const l = field ? [...labels, field.label] : labels;
    const type = field?.type;
    if (type === 'richtext')
      out[key] = v; // the sanitiser's work
    else if (type === 'group' || type === 'list')
      out[key] = walk(field && 'fields' in field ? field.fields : [], v, p, l, visit);
    else if (type === 'url' || type === 'image' || type === 'video' || type === 'link' || ADDRESS_KEY.test(key))
      out[key] = address(v, p, l, visit);
    else out[key] = walk(undefined, v, p, l, visit);
  }
  return out;
}

/** A refused address: where it is, the labels leading to it, and what it is. */
export type AddressProblem = { path: string; labels: Label[]; value: string };

/** The addresses of a document that may not be stored. */
export function addressProblems(fields: readonly Field[], data: unknown): AddressProblem[] {
  const out: AddressProblem[] = [];
  walk(fields, data, [], [], (value, path, labels) => {
    if (!isSafeAddress(value)) out.push({ path: path.join('.'), labels, value });
    return value;
  });
  return out;
}

/** The document with those addresses emptied: what the public gets. */
export const cleanAddresses = <T>(fields: readonly Field[], data: T): T =>
  walk(fields, data, [], [], (value) => (isSafeAddress(value) ? value : '')) as T;

/** "Hero › Button", for a message. */
export const addressLabel = (p: AddressProblem, locale: string, fallback?: string) =>
  p.labels.map((l) => labelText(l, locale, fallback)).join(' › ') || p.path;

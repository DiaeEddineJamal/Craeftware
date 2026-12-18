/*
 * Lifted from Legacy's `@legacy/cms` (util.ts).
 *
 * Fixed: Legacy's slugify dropped every letter outside a-z, so an Arabic title gave an empty slug.
 * It now keeps letters and digits of every script (see DECISIONS.md D6).
 */

export type SlugifyOptions = { max?: number };

/**
 * A URL-safe slug that keeps letters of every script.
 *  'Événement & Expo 2027' → 'evenement-expo-2027'
 *  'مهرجان موازين ٢٠٢٧'      → 'مهرجان-موازين-٢٠٢٧'
 * Accents and Arabic diacritics (harakat) and the tatweel are removed; anything that is not a
 * letter or a digit becomes a dash. Returns '' when nothing is left: callers fall back to an ID.
 */
export function slugify(input: string, opts: SlugifyOptions | number = {}): string {
  const max = typeof opts === 'number' ? opts : (opts.max ?? 80);
  const s = String(input ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // accents, Arabic harakat
    .replace(/\u0640/g, '') // Arabic tatweel (a stretching character, not a letter)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  // Cut by characters, not UTF-16 units, so a cut never splits a character.
  return Array.from(s).slice(0, max).join('').replace(/-+$/, '');
}

/** Only a-z, 0-9 and `_`: for keys that end up in code, CSV headers or JSON (form answer keys). */
export function asciiKey(input: string, max = 40): string {
  return slugify(input, max)
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Deep-merge saved content over defaults so new fields always have a value. */
export function withDefaults<T>(defaults: T, saved: any): T {
  if (saved === undefined || saved === null) return defaults;
  if (Array.isArray(defaults)) return (Array.isArray(saved) ? saved : defaults) as any;
  if (typeof defaults === 'object' && defaults !== null) {
    if (typeof saved !== 'object' || Array.isArray(saved)) return defaults;
    const out: any = { ...saved };
    for (const k of Object.keys(defaults as any)) out[k] = withDefaults((defaults as any)[k], saved[k]);
    return out;
  }
  return saved;
}

/** A short random ID with a prefix, e.g. `b3k9x2m1q`. */
export const uid = (prefix = 'b') => prefix + Math.random().toString(36).slice(2, 10);

export const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

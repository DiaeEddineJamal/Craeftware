/*
 * Message catalogues: every user-facing string of the engine exists in French, English and Arabic.
 * Legacy hard-coded French; its French strings are the `fr` entries here.
 */

export type Catalogue<K extends string = string> = Record<K, Record<string, string>>;

export type Translate<K extends string = string> = (
  key: K,
  locale: string,
  params?: Record<string, string | number>,
) => string;

/** Languages the engine's own messages exist in. Other site languages fall back to English. */
export const ENGINE_LOCALES = ['fr', 'en', 'ar'] as const;

/**
 * A translate function over a catalogue: the message in `locale` (or its base language,
 * `fr-MA` → `fr`), else English, else the key. `{name}` placeholders are replaced from `params`.
 */
export function createTranslate<K extends string>(catalogue: Catalogue<K>, fallback = 'en'): Translate<K> {
  return (key, locale, params) => {
    const entry = catalogue[key];
    const text = entry?.[locale] ?? entry?.[locale.split('-')[0] ?? ''] ?? entry?.[fallback] ?? String(key);
    return params ? text.replace(/\{(\w+)\}/g, (m, p) => (p in params ? String(params[p]) : m)) : text;
  };
}

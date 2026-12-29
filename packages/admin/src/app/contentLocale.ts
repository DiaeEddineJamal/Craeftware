/*
 * The content language being edited (DECISIONS.md D17), kept in the address (?lang=ar) so a link to
 * an editor opens the same translation. Defaults to the site's default language.
 */
import { useSearchParams } from 'react-router';
import type { Locale } from '@craeftware/schema';
import type { AdminSchema } from '@/api/schema';

export function useContentLocale(schema: AdminSchema): [Locale, (code: string) => void] {
  const [params, setParams] = useSearchParams();
  const code = params.get('lang');
  const locale =
    schema.locales.find((l) => l.code === code) ??
    schema.locales.find((l) => l.code === schema.defaultLocale) ??
    schema.locales[0]!;
  const set = (c: string) =>
    setParams(
      (p) => {
        if (c === schema.defaultLocale) p.delete('lang');
        else p.set('lang', c);
        return p;
      },
      { replace: true },
    );
  return [locale, set];
}

/** `?locale=` for one-language reads and writes. */
export const withLocale = (path: string, locale: string) =>
  `${path}${path.includes('?') ? '&' : '?'}locale=${encodeURIComponent(locale)}`;

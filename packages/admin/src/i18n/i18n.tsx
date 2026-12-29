/*
 * The back office's interface language: chosen by the user, else the browser's, else French.
 * Sets <html lang dir>, so the whole interface mirrors in Arabic (logical CSS does the rest).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createTranslate, labelText, negotiateLocale, type BrandMenuEntry, type Label } from '@craeftware/schema';
import { setApiLocale } from '@/api/client';
import { messages, UI_LOCALES, type MessageKey, type UiLocale } from './messages';
import { plural } from '@craeftware/ui/lib/plural';

const translate = createTranslate(messages, 'fr');
const STORAGE_KEY = 'fk-admin-locale';
const CODES = UI_LOCALES.map((l) => l.code) as string[];

function initialLocale(): UiLocale {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
  if (saved && CODES.includes(saved)) return saved as UiLocale;
  const nav = typeof navigator !== 'undefined' ? navigator.languages.join(',') : '';
  return negotiateLocale(null, nav, { locales: CODES, defaultLocale: 'fr' }) as UiLocale;
}

export type I18n = {
  locale: UiLocale;
  dir: 'ltr' | 'rtl';
  setLocale(l: UiLocale): void;
  /** One of the back office's own texts. */
  t(key: MessageKey, params?: Record<string, string | number>): string;
  /** A label from the site definition, in the interface language when it has one. */
  label(l: Label | undefined): string;
};

const Ctx = createContext<I18n | null>(null);

/** `menu`: the client's own names for the menu's entries (custom/brand.json), used wherever the screen is named. */
export function I18nProvider({ menu, children }: { menu?: readonly BrandMenuEntry[]; children: ReactNode }) {
  const [locale, setState] = useState<UiLocale>(initialLocale);
  const dir = UI_LOCALES.find((l) => l.code === locale)!.dir;
  setApiLocale(locale);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);
  const setLocale = useCallback((l: UiLocale) => {
    localStorage.setItem(STORAGE_KEY, l);
    setState(l);
  }, []);
  const names = useMemo(() => new Map((menu ?? []).map((m) => [`nav_${m.key}`, m.label])), [menu]);
  const value = useMemo<I18n>(
    () => ({
      locale,
      dir,
      setLocale,
      t: (key, params) => names.get(key)?.[locale] ?? plural(translate(key, locale, params), locale, params),
      label: (l) => labelText(l, locale, 'fr'),
    }),
    [locale, dir, setLocale, names],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside <I18nProvider>');
  return v;
}

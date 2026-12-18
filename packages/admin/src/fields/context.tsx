/*
 * What every field editor needs to know about the document being edited: the language being
 * written (DECISIONS.md D17), its direction, the site's language rules, and the default language's
 * values to show as hints in empty translations.
 */
import { createContext, useContext } from 'react';
import { isLocalizedField, type Field, type Locale } from '@frescokit/schema';

export type EditContext = {
  /** The content language being edited. */
  locale: Locale;
  defaultLocale: string;
  localizeByDefault: boolean;
  /** Addresses on the site, offered in link fields. */
  routes: { href: string; label: string }[];
};

const Ctx = createContext<EditContext | null>(null);
export const EditProvider = Ctx.Provider;

export function useEdit(): EditContext {
  const v = useContext(Ctx);
  if (!v) throw new Error('field editors need an <EditProvider>');
  return v;
}

/** Whether this field is written per language, and so takes the edited language's direction. */
export const useLocalized = (field: Field) => isLocalizedField(field, useEdit());

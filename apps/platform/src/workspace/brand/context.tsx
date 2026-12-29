/* What every field of the Brand tab needs: the file being edited, the project's own values, and how to change one. */
import { createContext, useContext } from 'react';
import type { BrandAssetKind, BrandFile, BrandProblem, UiText } from '@craeftware/schema';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey, UiLocale } from '@/i18n/messages';
import { changedFromProject, effective, problemsOf, same, valueAt, type Field, type Identity } from './model';

/** A file chosen and not sent yet: it goes to the project only with a save. */
export type Pending = { bytes: Uint8Array; name: string; url: string };

export type BrandState = {
  identity: Identity;
  draft: BrandFile;
  /** The file as it was last read or saved. */
  saved: BrandFile;
  problems: BrandProblem[];
  /** The language the texts are written in, and the preview shown in. */
  lang: UiLocale;
  setLang(l: UiLocale): void;
  set(path: Field, value: unknown): void;
  /** While a colour is being typed, the last whole one: shown meanwhile, and its problem is not said yet. */
  typing: string | null;
  setTyping(colour: string | null): void;
  setText(path: Field, value: string): void;
  /** Back to the project's own value. */
  reset(path: Field): void;
  /** Takes a file for one use, or says at its field what is wrong with it. */
  choose(kind: BrandAssetKind, path: Field, file: File): Promise<void>;
  pending: ReadonlyMap<string, Pending>;
  /** Where a file of the project is shown from; null for an address that is not one of its files. */
  url(address: string): string | null;
  /** The back office's own sign-in text, once the preview gave it. */
  panel: UiText;
};

const Ctx = createContext<BrandState | null>(null);
export const BrandProvider = Ctx.Provider;
export function useBrand(): BrandState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBrand outside the Brand tab');
  return v;
}

/** The id of a field's control, to go to it from a problem. */
export const fieldId = (path: Field) => `brand-${path.replace('.', '-')}`;

const NAMES: Record<Field, MessageKey | [MessageKey, MessageKey]> = {
  name: 'brand_name',
  logo: 'logo',
  logoDark: 'brand_logo_dark',
  favicon: 'brand_icon',
  'colors.primary': 'primary_colour',
  font: 'brand_font',
  radius: 'brand_radius',
  theme: 'brand_theme',
  'signIn.title': ['brand_signin', 'brand_title'],
  'signIn.text': ['brand_signin', 'brand_text'],
  'signIn.image': ['brand_signin', 'brand_picture'],
  menu: 'brand_menu',
  'email.senderName': 'brand_sender',
  'email.logo': 'brand_email_logo',
  'email.footer': ['brand_email', 'brand_footer'],
};

/** A field's name on its own, where its section isn't there to say the rest. */
export function useFieldName() {
  const { t } = useI18n();
  return (path: Field) => {
    const k = NAMES[path];
    return Array.isArray(k) ? k.map((x) => t(x)).join(' · ') : t(k);
  };
}

/** Everything about one field: its value in effect, where it comes from, and what is wrong with it. */
export function useField(path: Field) {
  const s = useBrand();
  const { base, known } = s.identity;
  const original = valueAt(base, path);
  const value = effective(s.draft, base, path);
  return {
    value,
    original,
    /** Differs from the project's own value, which is known: it can go back to it. */
    changed: changedFromProject(s.draft, s.identity, path),
    fromProject: known && original !== undefined,
    unsaved: !same(valueAt(s.draft, path), valueAt(s.saved, path)),
    problems: problemsOf(s.problems, path),
  };
}

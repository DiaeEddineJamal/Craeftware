/* What the Brand tab and its preview say to each other (postMessage, same address): types and names only. */
import type { Brand, BrandLook, Label, UiText } from '@craeftware/schema';

export type PreviewView = 'sign-in' | 'office' | 'email';
export type PreviewLocale = 'fr' | 'en' | 'ar';

export type PreviewState = {
  view: PreviewView;
  locale: PreviewLocale;
  theme: 'light' | 'dark';
  /** On a phone, whether the back office's menu is open. */
  menuOpen: boolean;
  /** The identity as the back office gets it from the engine, its files at addresses this page can load. */
  look: Omit<BrandLook, 'font'> & { font: { family: string } };
  fontFace: string;
  /** For the e-mail: the brand, and the address of the logo it shows. */
  mail: { brand: Brand; logo: string | null };
  /** The project's own site; null while it can't be read. */
  site: {
    locales: { code: string; label: string; dir: 'ltr' | 'rtl' }[];
    defaultLocale: string;
    pages: { slug: string; label: Label; route: string; blocks: boolean; sections: number }[];
    collections: { name: string; label: Label }[];
    settings: { key: string; label: Label }[];
  } | null;
  /** The platform's words for what the back office has none for. */
  words: { from: string; subject: string; someone: string; sender: string; home: string };
};

/** From the preview, once it listens: with the back office's own text where the client wrote none. */
export type PreviewReady = { type: 'fk-preview-ready'; texts: { panel: UiText } };
/** To the preview, whole each time. */
export type PreviewUpdate = { type: 'fk-preview'; state: PreviewState };

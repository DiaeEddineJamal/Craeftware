/*
 * The back office's own texts in French, English and Arabic (DECISIONS.md D29). Site texts (page,
 * field and block labels) come from the site definition instead. Arabic texts need a native
 * speaker's review before a client goes live.
 */
import type { Catalogue } from '@frescokit/schema';

export const UI_LOCALES = [
  { code: 'fr', label: 'Français', dir: 'ltr' },
  { code: 'en', label: 'English', dir: 'ltr' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
] as const;
export type UiLocale = (typeof UI_LOCALES)[number]['code'];

export const messages = {
  app_name: { fr: 'Backoffice', en: 'Back office', ar: 'لوحة الإدارة' },
  language: { fr: 'Langue', en: 'Language', ar: 'اللغة' },
  theme: { fr: 'Apparence', en: 'Appearance', ar: 'المظهر' },
  theme_system: { fr: 'Comme le système', en: 'Match the system', ar: 'حسب النظام' },
  theme_light: { fr: 'Clair', en: 'Light', ar: 'فاتح' },
  theme_dark: { fr: 'Sombre', en: 'Dark', ar: 'داكن' },
  loading: { fr: 'Chargement…', en: 'Loading…', ar: 'جارٍ التحميل…' },
  error_network: {
    fr: 'Le serveur ne répond pas. Vérifiez la connexion et réessayez.',
    en: 'The server is not answering. Check the connection and try again.',
    ar: 'الخادم لا يستجيب. تحقق من الاتصال وحاول مجددا.',
  },
} satisfies Catalogue;

export type MessageKey = keyof typeof messages;

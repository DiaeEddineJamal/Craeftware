/*
 * The built-in texts of the component libraries (beUI, our loader), in the interface language. beUI
 * reads them through its LocaleProvider by component; anything missing falls back to its English.
 * The app gives the language and its direction (the toast stack sits at the inline end).
 */
import { createContext, useContext, type ReactNode } from 'react';
import { LocaleProvider, type LocaleMessages } from '@frescokit/ui/lib/i18n';

export type UiLocale = 'fr' | 'en' | 'ar';

const kit: Record<UiLocale, LocaleMessages> = {
  fr: {
    loader: { loading: 'Chargement…' },
    fileTree: { label: 'Fichiers' },
    animatedToastStack: { dismiss: 'Fermer la notification', region: 'Notifications' },
    animatedSidebar: { label: 'Navigation', toggle: 'Afficher ou masquer le menu', close: 'Fermer le menu' },
    breadcrumb: { label: 'Fil d’Ariane', showHidden: 'Afficher le chemin complet' },
    centerMorphModal: { close: 'Fermer', dismiss: 'Fermer la fenêtre' },
    checkbox: { checked: 'Coché', indeterminate: 'Coché en partie' },
    combobox: {
      valuePlaceholder: 'Choisir',
      inputLabel: 'Chercher',
      inputPlaceholder: 'Chercher…',
      listLabel: 'Choix',
      empty: 'Aucun résultat.',
    },
    multiSelect: {
      valuePlaceholder: 'Choisir',
      removeValue: 'Retirer {label}',
      inputLabel: 'Chercher',
      inputPlaceholder: 'Chercher…',
      listLabel: 'Choix',
      empty: 'Aucun résultat.',
    },
    commandPalette: {
      placeholder: 'Aller à…',
      empty: 'Aucun résultat.',
      close: 'Fermer',
      dialog: 'Aller à',
      list: 'Commandes',
      results: 'Résultats',
      navigate: 'Parcourir',
      select: 'Ouvrir',
      dismiss: 'Fermer',
      recent: 'Récents',
      clearRecent: 'Effacer les récents',
    },
    drawer: { close: 'Fermer' },
    PasswordReveal: { password: 'Mot de passe', show: 'Afficher le mot de passe', hide: 'Masquer le mot de passe' },
    tabs: { scrollLeft: 'Onglets précédents', scrollRight: 'Onglets suivants' },
  },
  en: {
    loader: { loading: 'Loading…' },
    fileTree: { label: 'Files' },
    centerMorphModal: { close: 'Close', dismiss: 'Close the window' },
    animatedSidebar: { label: 'Navigation', toggle: 'Show or hide the menu', close: 'Close the menu' },
    breadcrumb: { showHidden: 'Show the full path' },
    commandPalette: { placeholder: 'Go to…', dialog: 'Go to', select: 'Open' },
    tabs: { scrollLeft: 'Previous tabs', scrollRight: 'Next tabs' },
  },
  ar: {
    loader: { loading: 'جارٍ التحميل…' },
    fileTree: { label: 'الملفات' },
    animatedToastStack: { dismiss: 'إغلاق الإشعار', region: 'الإشعارات' },
    animatedSidebar: { label: 'التنقل', toggle: 'إظهار القائمة أو إخفاؤها', close: 'إغلاق القائمة' },
    breadcrumb: { label: 'مسار التنقل', showHidden: 'إظهار المسار الكامل' },
    centerMorphModal: { close: 'إغلاق', dismiss: 'إغلاق النافذة' },
    checkbox: { checked: 'محدد', indeterminate: 'محدد جزئيا' },
    combobox: {
      valuePlaceholder: 'اختر',
      inputLabel: 'بحث',
      inputPlaceholder: 'بحث…',
      listLabel: 'الخيارات',
      empty: 'لا توجد نتائج.',
    },
    multiSelect: {
      valuePlaceholder: 'اختر',
      removeValue: 'إزالة {label}',
      inputLabel: 'بحث',
      inputPlaceholder: 'بحث…',
      listLabel: 'الخيارات',
      empty: 'لا توجد نتائج.',
    },
    commandPalette: {
      placeholder: 'انتقل إلى…',
      empty: 'لا توجد نتائج.',
      close: 'إغلاق',
      dialog: 'انتقل إلى',
      list: 'الأوامر',
      results: 'النتائج',
      navigate: 'تنقل',
      select: 'فتح',
      dismiss: 'إغلاق',
      recent: 'الأخيرة',
      clearRecent: 'مسح الأخيرة',
    },
    drawer: { close: 'إغلاق' },
    PasswordReveal: { password: 'كلمة المرور', show: 'إظهار كلمة المرور', hide: 'إخفاء كلمة المرور' },
    tabs: { scrollLeft: 'التبويبات السابقة', scrollRight: 'التبويبات التالية' },
  },
};

const DirCtx = createContext<'ltr' | 'rtl'>('ltr');
/** The interface's direction, for parts placed by side (the toast stack). */
export const useUiDir = () => useContext(DirCtx);

export function KitLocale({ locale, dir, children }: { locale: UiLocale; dir: 'ltr' | 'rtl'; children: ReactNode }) {
  return (
    <DirCtx.Provider value={dir}>
      <LocaleProvider locale={locale} messages={kit[locale]}>
        {children}
      </LocaleProvider>
    </DirCtx.Provider>
  );
}

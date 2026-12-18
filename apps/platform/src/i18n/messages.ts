/*
 * The platform's own texts in French, English and Arabic (CLAUDE.md: every user-facing string goes
 * through a catalogue). Arabic texts need a native speaker's review.
 */
import type { Catalogue } from '@frescokit/schema';

export const UI_LOCALES = [
  { code: 'fr', label: 'Français', dir: 'ltr' },
  { code: 'en', label: 'English', dir: 'ltr' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
] as const;
export type UiLocale = (typeof UI_LOCALES)[number]['code'];

export const messages = {
  app_name: { fr: 'FrescoKit', en: 'FrescoKit', ar: 'FrescoKit' },
  loading: { fr: 'Chargement…', en: 'Loading…', ar: 'جارٍ التحميل…' },
  retry: { fr: 'Réessayer', en: 'Try again', ar: 'أعد المحاولة' },
  cancel: { fr: 'Annuler', en: 'Cancel', ar: 'إلغاء' },
  save: { fr: 'Enregistrer', en: 'Save', ar: 'حفظ' },
  search: { fr: 'Rechercher…', en: 'Search…', ar: 'بحث…' },
  // session
  no_session_title: {
    fr: 'Ouvrez l’adresse du terminal',
    en: 'Open the address from the terminal',
    ar: 'افتح العنوان الظاهر في الطرفية',
  },
  no_session_text: {
    fr: 'La plateforme n’est joignable que depuis cette machine, avec l’adresse que `npm run platform` affiche au démarrage (elle change à chaque lancement).',
    en: 'The platform can only be reached from this machine, with the address `npm run platform` prints when it starts (it changes on every start).',
    ar: 'لا يمكن الوصول إلى المنصة إلا من هذا الجهاز، بالعنوان الذي يعرضه `npm run platform` عند التشغيل (ويتغير مع كل تشغيل).',
  },
  // shell
  nav_clients: { fr: 'Clients', en: 'Clients', ar: 'العملاء' },
  toggle_sidebar: { fr: 'Afficher ou masquer le menu', en: 'Show or hide the menu', ar: 'إظهار القائمة أو إخفاؤها' },
  theme: { fr: 'Apparence', en: 'Appearance', ar: 'المظهر' },
  theme_system: { fr: 'Comme le système', en: 'Match the system', ar: 'حسب النظام' },
  theme_light: { fr: 'Clair', en: 'Light', ar: 'فاتح' },
  theme_dark: { fr: 'Sombre', en: 'Dark', ar: 'داكن' },
  language: { fr: 'Langue', en: 'Language', ar: 'اللغة' },
  switch_language: { fr: 'Passer en {language}', en: 'Switch to {language}', ar: 'التبديل إلى {language}' },
  palette_title: { fr: 'Aller à', en: 'Go to', ar: 'انتقل إلى' },
  palette_placeholder: { fr: 'Un client, une action…', en: 'A client, an action…', ar: 'عميل، إجراء…' },
  palette_none: { fr: 'Aucun résultat.', en: 'No results.', ar: 'لا توجد نتائج.' },
  palette_go: { fr: 'Aller à', en: 'Go to', ar: 'انتقل إلى' },
  palette_actions: { fr: 'Actions', en: 'Actions', ar: 'الإجراءات' },
  // dashboard
  clients_title: { fr: 'Clients', en: 'Clients', ar: 'العملاء' },
  clients_lead: {
    fr: 'Les projets clients de cette machine : leurs versions, l’état de leur cœur et leur santé.',
    en: 'The client projects on this machine: their versions, the state of their core and their health.',
    ar: 'مشاريع العملاء على هذا الجهاز: إصداراتها وحالة نواتها وصحتها.',
  },
  clients_empty: {
    fr: 'Aucun client pour l’instant. Ajoutez un projet que FrescoKit a créé.',
    en: 'No clients yet. Add a project FrescoKit made.',
    ar: 'لا يوجد عملاء بعد. أضف مشروعًا أنشأه FrescoKit.',
  },
  add_project: { fr: 'Ajouter un projet existant', en: 'Add an existing project', ar: 'إضافة مشروع موجود' },
  add_project_lead: {
    fr: 'Le dossier d’un projet créé par FrescoKit (avec core/manifest.json), par exemple le clone d’un collègue.',
    en: 'The folder of a project FrescoKit made (with core/manifest.json), a colleague’s clone for example.',
    ar: 'مجلد مشروع أنشأه FrescoKit (يحتوي على core/manifest.json)، مثل نسخة زميل.',
  },
  folder: { fr: 'Dossier', en: 'Folder', ar: 'المجلد' },
  add: { fr: 'Ajouter', en: 'Add', ar: 'إضافة' },
  project_added: { fr: '{name} ajouté.', en: '{name} added.', ar: 'تمت إضافة {name}.' },
  project_missing: {
    fr: 'Dossier introuvable : {path}',
    en: 'Folder not found: {path}',
    ar: 'المجلد غير موجود: {path}',
  },
  stack_backend: { fr: 'Back end', en: 'Back end', ar: 'الواجهة الخلفية' },
  stack_frontend: { fr: 'Front end', en: 'Front end', ar: 'الواجهة الأمامية' },
  stack_express: { fr: 'Express', en: 'Express', ar: 'Express' },
  stack_by_hand: { fr: 'fait main', en: 'built by hand', ar: 'يدوي' },
  versions: { fr: 'Versions', en: 'Versions', ar: 'الإصدارات' },
  core_intact: { fr: 'Cœur intact', en: 'Core intact', ar: 'النواة سليمة' },
  core_changed: { fr: 'Cœur modifié ({n})', en: 'Core changed ({n})', ar: 'النواة معدلة ({n})' },
  changes: { fr: '{n} changement(s) non commité(s)', en: '{n} uncommitted change(s)', ar: '{n} تغيير(ات) غير مثبتة' },
  no_changes: { fr: 'Rien à commiter', en: 'Nothing to commit', ar: 'لا شيء للتثبيت' },
  no_git: { fr: 'Pas un dépôt git', en: 'Not a git repository', ar: 'ليس مستودع git' },
  no_commit: { fr: 'Aucun commit', en: 'No commit yet', ar: 'لا توجد عمليات تثبيت بعد' },
  last_commit: { fr: 'Dernier commit {when}', en: 'Last commit {when}', ar: 'آخر تثبيت {when}' },
  upgrade_available: { fr: 'Mise à jour disponible', en: 'Upgrade available', ar: 'تحديث متاح' },
  up_to_date: { fr: 'À jour', en: 'Up to date', ar: 'محدّث' },
  last_deploy: { fr: 'Dernier déploiement : non relié', en: 'Last deploy: not connected', ar: 'آخر نشر: غير مرتبط' },
  health_up: { fr: 'En ligne', en: 'Up', ar: 'يعمل' },
  health_down: { fr: 'Injoignable', en: 'Down', ar: 'متوقف' },
  health_none: { fr: 'Pas d’adresse de production', en: 'No production address', ar: 'لا يوجد عنوان إنتاج' },
  not_installed: { fr: 'Pas installé (npm install)', en: 'Not installed (npm install)', ar: 'غير مثبت (npm install)' },
  project_actions: { fr: 'Actions sur {name}', en: 'Actions on {name}', ar: 'إجراءات على {name}' },
  set_url: { fr: 'Adresse de production…', en: 'Production address…', ar: 'عنوان الإنتاج…' },
  set_url_lead: {
    fr: 'L’adresse de l’API déployée ; le tableau de bord vérifie son /api/health. Vide pour l’enlever.',
    en: 'The deployed API’s address; the dashboard checks its /api/health. Empty to remove it.',
    ar: 'عنوان الواجهة البرمجية المنشورة؛ تتحقق لوحة القيادة من /api/health. اتركه فارغًا لإزالته.',
  },
  url: { fr: 'Adresse', en: 'Address', ar: 'العنوان' },
  remove_project: { fr: 'Retirer de la liste', en: 'Remove from the list', ar: 'إزالة من القائمة' },
  remove_project_title: { fr: 'Retirer {name} ?', en: 'Remove {name}?', ar: 'إزالة {name}؟' },
  remove_project_text: {
    fr: 'Le projet disparaît de la plateforme ; son dossier reste tel quel.',
    en: 'The project leaves the platform; its folder stays as it is.',
    ar: 'يختفي المشروع من المنصة؛ ويبقى مجلده كما هو.',
  },
  // errors from the server
  error_not_a_project: {
    fr: 'Ce dossier n’est pas un projet FrescoKit (pas de core/manifest.json).',
    en: 'This folder is not a FrescoKit project (no core/manifest.json).',
    ar: 'هذا المجلد ليس مشروع FrescoKit (لا يوجد core/manifest.json).',
  },
  error_folder_absolute: {
    fr: 'Donnez le chemin complet du dossier.',
    en: 'Give the folder’s full path.',
    ar: 'أدخل المسار الكامل للمجلد.',
  },
  error_url_invalid: {
    fr: 'Une adresse http:// ou https://.',
    en: 'An http:// or https:// address.',
    ar: 'عنوان يبدأ بـ http:// أو https://.',
  },
  error_project_unknown: {
    fr: 'Ce projet n’est plus dans la liste.',
    en: 'This project is no longer in the list.',
    ar: 'لم يعد هذا المشروع في القائمة.',
  },
  error_server: {
    fr: 'La plateforme a rencontré une erreur. Voyez le terminal.',
    en: 'The platform ran into an error. See the terminal.',
    ar: 'واجهت المنصة خطأ. راجع الطرفية.',
  },
  error_network: {
    fr: 'La plateforme ne répond pas. Est-elle lancée (npm run platform) ?',
    en: 'The platform is not answering. Is it running (npm run platform)?',
    ar: 'المنصة لا تستجيب. هل هي قيد التشغيل (npm run platform)؟',
  },
} satisfies Catalogue;

export type MessageKey = keyof typeof messages;

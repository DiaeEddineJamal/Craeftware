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
  // sign-in
  sign_in_title: { fr: 'Connexion', en: 'Sign in', ar: 'تسجيل الدخول' },
  sign_in_lead: {
    fr: 'Entrez vos identifiants pour accéder au backoffice.',
    en: 'Enter your details to open the back office.',
    ar: 'أدخل بياناتك للوصول إلى لوحة الإدارة.',
  },
  email: { fr: 'E-mail', en: 'E-mail', ar: 'البريد الإلكتروني' },
  password: { fr: 'Mot de passe', en: 'Password', ar: 'كلمة المرور' },
  show_password: { fr: 'Afficher le mot de passe', en: 'Show password', ar: 'إظهار كلمة المرور' },
  hide_password: { fr: 'Masquer le mot de passe', en: 'Hide password', ar: 'إخفاء كلمة المرور' },
  continue: { fr: 'Continuer', en: 'Continue', ar: 'متابعة' },
  code_title: { fr: 'Vérifiez vos e-mails', en: 'Check your e-mail', ar: 'تحقق من بريدك الإلكتروني' },
  code_lead: {
    fr: 'Nous avons envoyé un code à {email}. Il est valable {minutes} min.',
    en: 'We sent a code to {email}. It is valid for {minutes} min.',
    ar: 'أرسلنا رمزا إلى {email}. وهو صالح لمدة {minutes} دقيقة.',
  },
  code_label: { fr: 'Code à 6 chiffres', en: '6-digit code', ar: 'رمز من 6 أرقام' },
  verify: { fr: 'Valider', en: 'Verify', ar: 'تأكيد' },
  resend_code: { fr: 'Renvoyer le code', en: 'Send a new code', ar: 'إعادة إرسال الرمز' },
  resend_in: { fr: 'Nouveau code dans {seconds} s', en: 'New code in {seconds} s', ar: 'رمز جديد بعد {seconds} ث' },
  code_resent: { fr: 'Un nouveau code a été envoyé.', en: 'A new code has been sent.', ar: 'تم إرسال رمز جديد.' },
  use_other_account: { fr: 'Utiliser un autre compte', en: 'Use another account', ar: 'استخدام حساب آخر' },
  session_expired_note: {
    fr: 'Votre session a expiré. Reconnectez-vous pour continuer.',
    en: 'Your session has expired. Sign in again to continue.',
    ar: 'انتهت صلاحية جلستك. سجّل الدخول من جديد للمتابعة.',
  },
  sign_out: { fr: 'Se déconnecter', en: 'Sign out', ar: 'تسجيل الخروج' },

  // account
  account: { fr: 'Mon compte', en: 'My account', ar: 'حسابي' },
  profile: { fr: 'Profil', en: 'Profile', ar: 'الملف الشخصي' },
  name: { fr: 'Nom', en: 'Name', ar: 'الاسم' },
  role: { fr: 'Rôle', en: 'Role', ar: 'الدور' },
  save: { fr: 'Enregistrer', en: 'Save', ar: 'حفظ' },
  saved: { fr: 'Enregistré', en: 'Saved', ar: 'تم الحفظ' },
  password_change: { fr: 'Changer le mot de passe', en: 'Change password', ar: 'تغيير كلمة المرور' },
  password_current: { fr: 'Mot de passe actuel', en: 'Current password', ar: 'كلمة المرور الحالية' },
  password_new: { fr: 'Nouveau mot de passe', en: 'New password', ar: 'كلمة المرور الجديدة' },
  password_rule: { fr: '8 caractères minimum.', en: 'At least 8 characters.', ar: '8 أحرف على الأقل.' },
  password_changed: { fr: 'Mot de passe changé.', en: 'Password changed.', ar: 'تم تغيير كلمة المرور.' },
  // shell and navigation
  nav_dashboard: { fr: 'Tableau de bord', en: 'Dashboard', ar: 'لوحة القيادة' },
  nav_content: { fr: 'Contenu du site', en: 'Site content', ar: 'محتوى الموقع' },
  nav_pages: { fr: 'Pages', en: 'Pages', ar: 'الصفحات' },
  nav_custom_pages: { fr: 'Nouvelles pages', en: 'New pages', ar: 'صفحات جديدة' },
  nav_appearance: { fr: 'Apparence', en: 'Appearance', ar: 'المظهر' },
  nav_management: { fr: 'Gestion', en: 'Management', ar: 'الإدارة' },
  nav_media: { fr: 'Médiathèque', en: 'Media library', ar: 'مكتبة الوسائط' },
  nav_submissions: { fr: 'Demandes reçues', en: 'Submissions', ar: 'الطلبات الواردة' },
  nav_privacy: { fr: 'Données personnelles', en: 'Personal data', ar: 'المعطيات الشخصية' },
  nav_admin: { fr: 'Administration', en: 'Administration', ar: 'الإشراف' },
  nav_team: { fr: 'Équipe et rôles', en: 'Team and roles', ar: 'الفريق والأدوار' },
  nav_activity: { fr: 'Journal d’activité', en: 'Activity log', ar: 'سجل النشاط' },
  view_site: { fr: 'Voir le site', en: 'View the site', ar: 'عرض الموقع' },
  toggle_sidebar: { fr: 'Afficher ou masquer le menu', en: 'Show or hide the menu', ar: 'إظهار القائمة أو إخفاؤها' },
  search: { fr: 'Rechercher…', en: 'Search…', ar: 'بحث…' },
  palette_title: { fr: 'Aller à ou faire…', en: 'Go to or do…', ar: 'انتقل إلى أو نفّذ…' },
  palette_placeholder: {
    fr: 'Une page, une collection, une action…',
    en: 'A page, a collection, an action…',
    ar: 'صفحة، مجموعة، إجراء…',
  },
  palette_go: { fr: 'Aller à', en: 'Go to', ar: 'انتقل إلى' },
  palette_actions: { fr: 'Actions', en: 'Actions', ar: 'إجراءات' },
  palette_none: { fr: 'Aucun résultat.', en: 'No results.', ar: 'لا توجد نتائج.' },
  switch_language: { fr: 'Passer en {language}', en: 'Switch to {language}', ar: 'التبديل إلى {language}' },
  coming_soon: {
    fr: 'Cet écran arrive dans une prochaine étape.',
    en: 'This screen arrives in a later step.',
    ar: 'هذه الشاشة قادمة في مرحلة لاحقة.',
  },
  screen_failed: {
    fr: 'Cet écran a rencontré un problème. Rechargez la page ; si cela continue, signalez-le.',
    en: 'This screen ran into a problem. Reload the page; if it keeps happening, report it.',
    ar: 'واجهت هذه الشاشة مشكلة. أعد تحميل الصفحة، وإن تكرر ذلك فأبلغ عنه.',
  },
  retry: { fr: 'Réessayer', en: 'Try again', ar: 'إعادة المحاولة' },
  not_found: { fr: 'Cette page n’existe pas.', en: 'This page does not exist.', ar: 'هذه الصفحة غير موجودة.' },

  // dashboard
  hello: { fr: 'Bonjour {name}', en: 'Hello {name}', ar: 'مرحبا {name}' },
  dashboard_lead: {
    fr: 'Que souhaitez-vous mettre à jour aujourd’hui ?',
    en: 'What would you like to update today?',
    ar: 'ماذا تريد أن تحدّث اليوم؟',
  },
  stat_pages: { fr: 'Pages modifiables', en: 'Editable pages', ar: 'صفحات قابلة للتعديل' },
  stat_items: {
    fr: 'Éléments dans {count} collections',
    en: 'Items in {count} collections',
    ar: 'عناصر في {count} مجموعات',
  },
  stat_media: { fr: 'Fichiers dans la médiathèque', en: 'Files in the media library', ar: 'ملفات في مكتبة الوسائط' },
  stat_unread: { fr: 'Demandes non lues', en: 'Unread submissions', ar: 'طلبات غير مقروءة' },
  recent_submissions: { fr: 'Dernières demandes', en: 'Latest submissions', ar: 'آخر الطلبات' },
  recent_pages: { fr: 'Pages modifiées récemment', en: 'Recently edited pages', ar: 'صفحات عُدّلت مؤخرا' },
  none_yet: { fr: 'Rien pour l’instant.', en: 'Nothing yet.', ar: 'لا شيء حتى الآن.' },
  status_new: { fr: 'Nouveau', en: 'New', ar: 'جديد' },
  // field editors
  add_item: { fr: 'Ajouter', en: 'Add', ar: 'إضافة' },
  add_named: { fr: 'Ajouter : {name}', en: 'Add: {name}', ar: 'إضافة: {name}' },
  item_n: { fr: 'Élément {n}', en: 'Item {n}', ar: 'العنصر {n}' },
  move_up: { fr: 'Monter', en: 'Move up', ar: 'نقل لأعلى' },
  move_down: { fr: 'Descendre', en: 'Move down', ar: 'نقل لأسفل' },
  drag_to_move: { fr: 'Glisser pour déplacer', en: 'Drag to move', ar: 'اسحب للنقل' },
  duplicate: { fr: 'Dupliquer', en: 'Duplicate', ar: 'نسخ' },
  remove: { fr: 'Retirer', en: 'Remove', ar: 'إزالة' },
  expand: { fr: 'Déplier', en: 'Expand', ar: 'توسيع' },
  collapse: { fr: 'Replier', en: 'Collapse', ar: 'طي' },
  empty_list: { fr: 'Aucun élément.', en: 'No items.', ar: 'لا توجد عناصر.' },
  per_language: {
    fr: 'Traduit : ce champ a une valeur par langue.',
    en: 'Translated: this field has a value per language.',
    ar: 'مترجم: لهذا الحقل قيمة لكل لغة.',
  },
  in_default_language: { fr: 'En {language} : {text}', en: 'In {language}: {text}', ar: 'بـ{language}: {text}' },
  image_address: { fr: 'Adresse de l’image', en: 'Image address', ar: 'عنوان الصورة' },
  image_alt: { fr: 'Texte alternatif', en: 'Alternative text', ar: 'النص البديل' },
  image_alt_help: {
    fr: 'Décrit l’image pour les personnes qui ne la voient pas.',
    en: 'Describes the image for people who cannot see it.',
    ar: 'يصف الصورة للأشخاص الذين لا يرونها.',
  },
  video_address: {
    fr: 'Vidéo (fichier, YouTube ou Vimeo)',
    en: 'Video (file, YouTube or Vimeo)',
    ar: 'فيديو (ملف أو يوتيوب أو فيميو)',
  },
  video_poster: { fr: 'Image avant lecture', en: 'Image before playing', ar: 'صورة قبل التشغيل' },
  link_text: { fr: 'Texte du lien', en: 'Link text', ar: 'نص الرابط' },
  link_address: { fr: 'Adresse', en: 'Address', ar: 'العنوان' },
  choose: { fr: 'Choisir…', en: 'Choose…', ar: 'اختر…' },
  none: { fr: 'Aucun', en: 'None', ar: 'لا شيء' },
  search_in: { fr: 'Rechercher dans {name}…', en: 'Search {name}…', ar: 'ابحث في {name}…' },
  n_selected: { fr: '{n} sélectionné(s)', en: '{n} selected', ar: '{n} محدد' },
  unknown_item: { fr: 'Élément introuvable ({id})', en: 'Item not found ({id})', ar: 'عنصر غير موجود ({id})' },
} satisfies Catalogue;

export type MessageKey = keyof typeof messages;

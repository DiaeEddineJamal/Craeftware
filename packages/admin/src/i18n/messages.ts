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
} satisfies Catalogue;

export type MessageKey = keyof typeof messages;

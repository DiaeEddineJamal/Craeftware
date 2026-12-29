/*
 * Every message the API sends, in French, English and Arabic. Legacy's French strings are the `fr`
 * entries. Admin requests get messages in the back-office language, public ones in the visitor's.
 */
import { createTranslate, type Catalogue } from '@craeftware/schema';

const catalogue = {
  // ---- sessions and permissions
  session_expired: {
    fr: 'Session expirée, reconnectez-vous.',
    en: 'Your session has expired, please sign in again.',
    ar: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول من جديد.',
  },
  account_gone: {
    fr: 'Ce compte n’existe plus, reconnectez-vous.',
    en: 'This account no longer exists, please sign in again.',
    ar: 'هذا الحساب لم يعد موجودا، يرجى تسجيل الدخول من جديد.',
  },
  forbidden: {
    fr: 'Vous n’avez pas la permission d’accéder à cette rubrique.',
    en: 'You do not have permission to access this section.',
    ar: 'ليست لديك صلاحية الوصول إلى هذا القسم.',
  },
  origin_refused: {
    fr: 'Requête refusée : elle ne vient pas du backoffice.',
    en: 'Request refused: it does not come from the back office.',
    ar: 'تم رفض الطلب: لم يصدر عن لوحة الإدارة.',
  },
  superadmin_only: {
    fr: 'Réservé au super administrateur.',
    en: 'Reserved for the super administrator.',
    ar: 'مخصص للمسؤول الأعلى فقط.',
  },

  // ---- sign-in
  login_invalid: {
    fr: 'E-mail ou mot de passe incorrect.',
    en: 'Incorrect e-mail or password.',
    ar: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
  },
  locked: {
    fr: 'Compte temporairement verrouillé après trop de tentatives. Réessayez dans {minutes} minute(s).',
    en: 'Account temporarily locked after too many attempts. Try again in {minutes} minute(s).',
    ar: 'تم قفل الحساب مؤقتا بعد محاولات كثيرة. أعد المحاولة بعد {minutes} دقيقة.',
  },
  password_current_wrong: {
    fr: 'Mot de passe actuel incorrect.',
    en: 'Current password is incorrect.',
    ar: 'كلمة المرور الحالية غير صحيحة.',
  },
  password_too_short: {
    fr: 'Le mot de passe doit faire au moins 12 caractères.',
    en: 'The password must be at least 12 characters long.',
    ar: 'يجب أن تتكون كلمة المرور من 12 حرفا على الأقل.',
  },
  password_common: {
    fr: 'Ce mot de passe est trop courant. Choisissez plusieurs mots sans lien entre eux.',
    en: 'This password is too common. Choose several unrelated words.',
    ar: 'كلمة المرور هذه شائعة جدا. اختر عدة كلمات لا علاقة بينها.',
  },
  password_personal: {
    fr: 'Le mot de passe ne doit pas reprendre le nom ou l’e-mail de la personne.',
    en: 'The password must not be the person’s name or e-mail.',
    ar: 'يجب ألا تكون كلمة المرور اسم الشخص أو بريده الإلكتروني.',
  },
  address_limited: {
    fr: 'Trop de tentatives de connexion depuis cette adresse. Réessayez dans quelques minutes.',
    en: 'Too many sign-in attempts from this address. Try again in a few minutes.',
    ar: 'محاولات دخول كثيرة من هذا العنوان. أعد المحاولة بعد بضع دقائق.',
  },
  otp_rate_limited: {
    fr: 'Trop de codes envoyés. Réessayez dans 15 minutes.',
    en: 'Too many codes sent. Try again in 15 minutes.',
    ar: 'تم إرسال عدد كبير من الرموز. أعد المحاولة بعد 15 دقيقة.',
  },
  otp_mail_failed: {
    fr: 'Impossible d’envoyer le code par e-mail. Réessayez dans un instant ou contactez un administrateur.',
    en: 'The code could not be sent by e-mail. Try again in a moment or contact an administrator.',
    ar: 'تعذر إرسال الرمز عبر البريد الإلكتروني. أعد المحاولة بعد قليل أو تواصل مع المسؤول.',
  },
  otp_invalid_challenge: {
    fr: 'Cette demande de connexion n’est plus valable. Recommencez.',
    en: 'This sign-in request is no longer valid. Start again.',
    ar: 'طلب تسجيل الدخول هذا لم يعد صالحا. يرجى البدء من جديد.',
  },
  otp_expired: {
    fr: 'Le code a expiré. Demandez-en un nouveau.',
    en: 'The code has expired. Ask for a new one.',
    ar: 'انتهت صلاحية الرمز. اطلب رمزا جديدا.',
  },
  otp_locked: {
    fr: 'Trop d’essais. Recommencez la connexion.',
    en: 'Too many tries. Start signing in again.',
    ar: 'محاولات كثيرة. أعد تسجيل الدخول من البداية.',
  },
  otp_wrong_code: {
    fr: 'Code incorrect. Essais restants : {left}.',
    en: 'Incorrect code. Tries left: {left}.',
    ar: 'رمز غير صحيح. المحاولات المتبقية: {left}.',
  },
  otp_cooldown: {
    fr: 'Patientez {seconds} s avant de redemander un code.',
    en: 'Wait {seconds} s before asking for a new code.',
    ar: 'انتظر {seconds} ثانية قبل طلب رمز جديد.',
  },
  otp_too_many_sends: {
    fr: 'Nombre maximal de renvois atteint. Recommencez la connexion.',
    en: 'Maximum number of resends reached. Start signing in again.',
    ar: 'تم بلوغ الحد الأقصى لإعادة الإرسال. أعد تسجيل الدخول من البداية.',
  },
  otp_email_subject: {
    fr: 'Votre code de connexion : {code}',
    en: 'Your sign-in code: {code}',
    ar: 'رمز تسجيل الدخول الخاص بك: {code}',
  },
  otp_email_hello: { fr: 'Bonjour {name},', en: 'Hello {name},', ar: 'مرحبا {name}،' },
  mail_link_hint: {
    fr: 'Si le bouton ne fonctionne pas, copiez cette adresse dans votre navigateur :',
    en: 'If the button does not work, copy this address into your browser:',
    ar: 'إذا لم يعمل الزر، انسخ هذا العنوان في متصفحك:',
  },
  otp_email_body: {
    fr: 'Voici votre code pour vous connecter à {site}. Il est valable {minutes} minutes.',
    en: 'Here is your code to sign in to {site}. It is valid for {minutes} minutes.',
    ar: 'هذا هو رمز تسجيل الدخول إلى {site}. وهو صالح لمدة {minutes} دقيقة.',
  },
  otp_email_ignore: {
    fr: 'Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail et prévenez un administrateur.',
    en: 'If you did not ask for this, ignore this e-mail and tell an administrator.',
    ar: 'إذا لم تكن صاحب هذا الطلب، فتجاهل هذه الرسالة وأبلغ المسؤول.',
  },

  // ---- a forgotten password, an invitation
  reset_unavailable: {
    fr: 'Ce site n’envoie pas d’e-mails pour l’instant. Demandez à un administrateur de vous donner un nouveau mot de passe.',
    en: 'This site does not send e-mails for now. Ask an administrator to give you a new password.',
    ar: 'هذا الموقع لا يرسل رسائل بريد إلكتروني حاليا. اطلب من المسؤول أن يمنحك كلمة مرور جديدة.',
  },
  reset_limited: {
    fr: 'Trop de demandes depuis cette adresse. Réessayez dans quelques minutes.',
    en: 'Too many requests from this address. Try again in a few minutes.',
    ar: 'طلبات كثيرة من هذا العنوان. أعد المحاولة بعد بضع دقائق.',
  },
  reset_sent: {
    fr: 'Si un compte existe avec cette adresse, un lien vient de lui être envoyé. Pensez à regarder dans les indésirables.',
    en: 'If an account exists with this address, a link has just been sent to it. Remember to check the spam folder.',
    ar: 'إذا كان هناك حساب بهذا العنوان، فقد أُرسل إليه رابط الآن. لا تنس مراجعة مجلد الرسائل غير المرغوب فيها.',
  },
  link_invalid: {
    fr: 'Ce lien a déjà servi ou a expiré.',
    en: 'This link has already been used or has expired.',
    ar: 'هذا الرابط مستخدم من قبل أو انتهت صلاحيته.',
  },
  reset_email_subject: {
    fr: 'Choisir un nouveau mot de passe pour {site}',
    en: 'Choose a new password for {site}',
    ar: 'اختيار كلمة مرور جديدة لـ {site}',
  },
  reset_email_body: {
    fr: 'Vous avez demandé un nouveau mot de passe pour {site}. Ce lien fonctionne une seule fois, pendant {minutes} minutes.',
    en: 'You asked for a new password for {site}. This link works once, for {minutes} minutes.',
    ar: 'لقد طلبت كلمة مرور جديدة لـ {site}. يعمل هذا الرابط مرة واحدة فقط، ولمدة {minutes} دقيقة.',
  },
  reset_email_button: { fr: 'Choisir un mot de passe', en: 'Choose a password', ar: 'اختيار كلمة مرور' },
  reset_email_note: {
    fr: 'Si vous n’avez rien demandé, ignorez cet e-mail : votre mot de passe ne change pas.',
    en: 'If you did not ask for this, ignore this e-mail: your password does not change.',
    ar: 'إذا لم تطلب ذلك، فتجاهل هذه الرسالة: لن تتغير كلمة مرورك.',
  },
  invite_email_subject: {
    fr: '{by} vous invite à gérer {site}',
    en: '{by} invites you to manage {site}',
    ar: '{by} يدعوك لإدارة {site}',
  },
  invite_email_body: {
    fr: '{by} vous invite dans l’équipe qui gère {site}. Choisissez votre mot de passe pour commencer. Ce lien fonctionne une seule fois, pendant {days} jours.',
    en: '{by} invites you to the team that manages {site}. Choose your password to start. This link works once, for {days} days.',
    ar: '{by} يدعوك للانضمام إلى الفريق الذي يدير {site}. اختر كلمة مرورك للبدء. يعمل هذا الرابط مرة واحدة فقط، ولمدة {days} أيام.',
  },
  invite_email_button: { fr: 'Rejoindre l’équipe', en: 'Join the team', ar: 'الانضمام إلى الفريق' },
  invite_email_note: {
    fr: 'Si vous n’attendiez pas cette invitation, ignorez cet e-mail.',
    en: 'If you were not expecting this invitation, ignore this e-mail.',
    ar: 'إذا لم تكن تنتظر هذه الدعوة، فتجاهل هذه الرسالة.',
  },
  invite_unavailable: {
    fr: 'Ce site n’envoie pas d’e-mails pour l’instant : créez le compte avec un mot de passe et donnez-le à la personne.',
    en: 'This site does not send e-mails for now: create the account with a password and give it to the person.',
    ar: 'هذا الموقع لا يرسل رسائل بريد إلكتروني حاليا: أنشئ الحساب بكلمة مرور وسلمها إلى الشخص.',
  },
  invite_mail_failed: {
    fr: 'L’invitation n’a pas pu être envoyée. Vérifiez l’adresse et réessayez.',
    en: 'The invitation could not be sent. Check the address and try again.',
    ar: 'تعذر إرسال الدعوة. تحقق من العنوان وأعد المحاولة.',
  },
  invite_exists: {
    fr: 'Cette adresse est déjà invitée. Renvoyez l’invitation ou annulez-la.',
    en: 'This address is already invited. Send the invitation again or cancel it.',
    ar: 'تمت دعوة هذا العنوان من قبل. أعد إرسال الدعوة أو ألغها.',
  },
  invite_cooldown: {
    fr: 'Cette invitation vient de partir. Attendez {seconds} secondes avant de la renvoyer.',
    en: 'This invitation has just been sent. Wait {seconds} seconds before sending it again.',
    ar: 'أُرسلت هذه الدعوة للتو. انتظر {seconds} ثانية قبل إعادة إرسالها.',
  },
  role_above: {
    fr: 'Vous ne pouvez pas donner un rôle qui a plus de droits que le vôtre.',
    en: 'You cannot give a role that has more rights than your own.',
    ar: 'لا يمكنك منح دور له صلاحيات أكثر من صلاحياتك.',
  },

  // ---- content
  address_refused: {
    fr: 'L’adresse « {value} » ({label}) n’est pas acceptée. Utilisez https://…, http://…, mailto:…, tel:…, une page du site (/contact) ou une ancre (#…).',
    en: 'The address “{value}” ({label}) is not accepted. Use https://…, http://…, mailto:…, tel:…, a page of the site (/contact) or an anchor (#…).',
    ar: 'العنوان «{value}» ({label}) غير مقبول. استخدم https://… أو http://… أو mailto:… أو tel:… أو صفحة من الموقع (/contact) أو علامة (#…).',
  },

  // ---- team
  email_invalid: {
    fr: 'Adresse e-mail invalide.',
    en: 'Invalid e-mail address.',
    ar: 'عنوان البريد الإلكتروني غير صالح.',
  },
  role_unknown: { fr: 'Rôle inconnu.', en: 'Unknown role.', ar: 'دور غير معروف.' },
  email_exists: {
    fr: 'Cet e-mail existe déjà.',
    en: 'This e-mail already exists.',
    ar: 'هذا البريد الإلكتروني موجود بالفعل.',
  },
  own_role: {
    fr: 'Vous ne pouvez pas modifier votre propre rôle.',
    en: 'You cannot change your own role.',
    ar: 'لا يمكنك تغيير دورك الخاص.',
  },
  own_account_delete: {
    fr: 'Vous ne pouvez pas supprimer votre propre compte.',
    en: 'You cannot delete your own account.',
    ar: 'لا يمكنك حذف حسابك الخاص.',
  },
  superadmin_all_perms: {
    fr: 'Le super administrateur a toujours toutes les permissions.',
    en: 'The super administrator always has every permission.',
    ar: 'يملك المسؤول الأعلى جميع الصلاحيات دائما.',
  },

  // ---- content
  not_found: { fr: 'Introuvable.', en: 'Not found.', ar: 'غير موجود.' },
  page_unknown: { fr: 'Page inconnue.', en: 'Unknown page.', ar: 'صفحة غير معروفة.' },
  collection_unknown: { fr: 'Collection inconnue.', en: 'Unknown collection.', ar: 'مجموعة غير معروفة.' },
  settings_unknown: { fr: 'Réglage inconnu.', en: 'Unknown setting.', ar: 'إعداد غير معروف.' },
  copy_suffix: { fr: 'copie', en: 'copy', ar: 'نسخة' },
  module_unavailable: {
    fr: 'Ce module ne répond pas pour le moment. Réessayez dans un instant.',
    en: 'This module is not responding right now. Try again in a moment.',
    ar: 'هذه الوحدة لا تستجيب حاليا. أعد المحاولة بعد قليل.',
  },

  // ---- public forms
  type_unknown: { fr: 'Type de formulaire inconnu.', en: 'Unknown form type.', ar: 'نوع نموذج غير معروف.' },
  too_many_submissions: {
    fr: 'Trop d’envois, réessayez dans quelques minutes.',
    en: 'Too many submissions, try again in a few minutes.',
    ar: 'عدد كبير من الإرسالات، أعد المحاولة بعد بضع دقائق.',
  },
  form_invalid: { fr: 'Formulaire invalide.', en: 'Invalid form.', ar: 'نموذج غير صالح.' },
  form_field_too_long: {
    fr: 'Un des champs est trop long.',
    en: 'One of the fields is too long.',
    ar: 'أحد الحقول طويل جدا.',
  },
  form_check_fields: {
    fr: 'Vérifiez les champs signalés.',
    en: 'Check the highlighted fields.',
    ar: 'يرجى التحقق من الحقول المشار إليها.',
  },
  form_gone: {
    fr: 'Ce formulaire n’est plus en ligne. Rechargez la page.',
    en: 'This form is no longer online. Reload the page.',
    ar: 'هذا النموذج لم يعد متاحا. أعد تحميل الصفحة.',
  },
  consent_required: {
    fr: 'Cochez la case pour envoyer le formulaire.',
    en: 'Tick the box to send the form.',
    ar: 'يرجى تحديد المربع لإرسال النموذج.',
  },

  field_required: { fr: 'Ce champ est obligatoire.', en: 'This field is required.', ar: 'هذا الحقل إلزامي.' },
  submission_held: {
    fr: 'Cette demande n’est plus conservée que pour une obligation légale : elle ne peut plus être modifiée.',
    en: 'This submission is only kept for a legal obligation: it can no longer be changed.',
    ar: 'هذا الطلب محفوظ فقط لالتزام قانوني ولا يمكن تعديله.',
  },
  undrawn_warning: {
    fr: '« {label} » n’est pas prévu sur votre site. Les visiteurs pourraient ne rien voir à cet endroit : vérifiez avec l’aperçu, ou demandez à votre prestataire.',
    en: '“{label}” is not planned on your site. Visitors may see nothing there: check with the preview, or ask your provider.',
    ar: '«{label}» غير مُعد على موقعك. قد لا يرى الزوار شيئا في هذا المكان: تحقق بالمعاينة، أو اسأل مزود الخدمة.',
  },
  sensitive_field_warning: {
    fr: 'Le champ « {label} » semble demander une donnée sensible (loi 09-08, art. 21) : il faut une autorisation de la CNDP avant de la collecter.',
    en: 'The field “{label}” seems to ask for sensitive data (law 09-08 art. 21): collecting it needs a CNDP authorisation first.',
    ar: 'يبدو أن الحقل «{label}» يطلب معطى حساسا (القانون 09-08، المادة 21): يلزم ترخيص من اللجنة الوطنية قبل جمعه.',
  },
  consent_changed: {
    fr: 'Les conditions de ce formulaire ont changé. Rechargez la page pour les relire.',
    en: 'This form’s terms have changed. Reload the page to read them again.',
    ar: 'تغيرت شروط هذا النموذج. أعد تحميل الصفحة لقراءتها من جديد.',
  },
  form_type_reserved: { fr: 'Type de formulaire réservé.', en: 'Reserved form type.', ar: 'نوع نموذج محجوز.' },

  // ---- privacy notice (law 09-08)
  register_builder_forms: {
    fr: 'Formulaires des pages',
    en: 'Page forms',
    ar: 'نماذج الصفحات',
  },
  privacy_basis_consent: { fr: 'votre consentement', en: 'your consent', ar: 'موافقتكم' },
  privacy_basis_contract: {
    fr: 'l’exécution de votre demande',
    en: 'carrying out your request',
    ar: 'تنفيذ طلبكم',
  },
  privacy_basis_legal: { fr: 'une obligation légale', en: 'a legal obligation', ar: 'التزام قانوني' },
  privacy_basis_legitimate: { fr: 'notre intérêt légitime', en: 'our legitimate interest', ar: 'مصلحتنا المشروعة' },
  privacy_days: { fr: '{n} jours', en: '{n} days', ar: '{n} يوما' },
  privacy_one_year: { fr: '1 an', en: '1 year', ar: 'سنة واحدة' },
  privacy_years: { fr: '{n} ans', en: '{n} years', ar: '{n} سنوات' },
  privacy_retention_created: {
    fr: 'Vos données sont conservées {span} après l’envoi.',
    en: 'Your data is kept for {span} after you send it.',
    ar: 'تحفظ بياناتكم لمدة {span} بعد الإرسال.',
  },
  privacy_retention_updated: {
    fr: 'Vos données sont conservées {span} après notre dernier échange.',
    en: 'Your data is kept for {span} after our last exchange.',
    ar: 'تحفظ بياناتكم لمدة {span} بعد آخر تواصل بيننا.',
  },
  privacy_retention_status: {
    fr: 'Vos données sont conservées {span} après la fin de la relation.',
    en: 'Your data is kept for {span} after our relationship ends.',
    ar: 'تحفظ بياناتكم لمدة {span} بعد انتهاء العلاقة.',
  },
  privacy_retention_unsubscribe: {
    fr: 'Vos données sont conservées jusqu’à votre désinscription.',
    en: 'Your data is kept until you unsubscribe.',
    ar: 'تحفظ بياناتكم إلى حين إلغاء اشتراككم.',
  },
  privacy_cndp: {
    fr: 'Ce traitement a été déclaré à la CNDP sous le n° {receipt}.',
    en: 'This processing was declared to the CNDP under no. {receipt}.',
    ar: 'تم التصريح بهذه المعالجة لدى اللجنة الوطنية لمراقبة حماية المعطيات ذات الطابع الشخصي تحت رقم {receipt}.',
  },
  privacy_rights: {
    fr: 'Conformément à la loi 09-08, vous pouvez accéder à vos données, les faire rectifier ou vous opposer à leur traitement en écrivant à {contact}.',
    en: 'Under law 09-08 you can access your data, have it corrected or object to its processing by writing to {contact}.',
    ar: 'طبقا للقانون 09-08، يمكنكم الولوج إلى بياناتكم وتصحيحها أو الاعتراض على معالجتها بمراسلة {contact}.',
  },

  // ---- media
  upload_format: {
    fr: '« {name} » : format non pris en charge.',
    en: '“{name}”: unsupported format.',
    ar: '«{name}»: صيغة غير مدعومة.',
  },
  upload_svg_too_big: {
    fr: '« {name} » : fichier SVG trop lourd (5 Mo maximum).',
    en: '“{name}”: SVG file too large (5 MB maximum).',
    ar: '«{name}»: ملف SVG كبير جدا (5 ميغابايت كحد أقصى).',
  },
  upload_svg_invalid: {
    fr: '« {name} » n’est pas une image SVG valide.',
    en: '“{name}” is not a valid SVG image.',
    ar: '«{name}» ليست صورة SVG صالحة.',
  },
  upload_svg_unsafe: {
    fr: '« {name} » contient du code (scripts, liens actifs) : ce SVG est refusé pour des raisons de sécurité.',
    en: '“{name}” contains code (scripts, active links): this SVG is refused for security reasons.',
    ar: '«{name}» يحتوي على شيفرة (نصوص برمجية أو روابط نشطة): تم رفض ملف SVG هذا لأسباب أمنية.',
  },
  upload_mismatch: {
    fr: '« {name} » : le contenu du fichier ne correspond pas à son format.',
    en: '“{name}”: the file content does not match its format.',
    ar: '«{name}»: محتوى الملف لا يطابق صيغته.',
  },
  upload_none: {
    fr: 'Format non pris en charge (images, vidéos MP4/WebM, PDF).',
    en: 'Unsupported format (images, MP4/WebM videos, PDF).',
    ar: 'صيغة غير مدعومة (صور، فيديو MP4/WebM، PDF).',
  },
  upload_invalid: { fr: 'Envoi de fichiers invalide.', en: 'Invalid file upload.', ar: 'رفع ملفات غير صالح.' },
  upload_too_big: {
    fr: 'Fichier trop volumineux (250 Mo maximum).',
    en: 'File too large (250 MB maximum).',
    ar: 'الملف كبير جدا (250 ميغابايت كحد أقصى).',
  },
  upload_full: {
    fr: 'Plus assez de place : {left} Mo libres sur {max} Mo. Supprimez des fichiers de la médiathèque, ou demandez plus de place à votre prestataire.',
    en: 'Not enough room: {left} MB left of {max} MB. Delete files from the media library, or ask your provider for more room.',
    ar: 'المساحة غير كافية: بقي {left} ميغابايت من {max}. احذف ملفات من مكتبة الوسائط، أو اطلب مساحة أكبر من مزود الخدمة.',
  },
  upload_too_many: {
    fr: 'Trop de fichiers en une fois (30 maximum).',
    en: 'Too many files at once (30 maximum).',
    ar: 'عدد كبير من الملفات دفعة واحدة (30 كحد أقصى).',
  },

  // ---- custom pages and page blocks
  edit_conflict: {
    fr: '{by} a modifié ce contenu pendant que vous travailliez.',
    en: '{by} changed this content while you were working.',
    ar: 'قام {by} بتعديل هذا المحتوى أثناء عملك.',
  },
  edit_conflict_unknown: {
    fr: 'Ce contenu a été modifié pendant que vous travailliez.',
    en: 'This content was changed while you were working.',
    ar: 'تم تعديل هذا المحتوى أثناء عملك.',
  },
  cpage_title_required: {
    fr: 'Donnez un titre à la page.',
    en: 'Give the page a title.',
    ar: 'يرجى إعطاء عنوان للصفحة.',
  },
  cpage_gone: { fr: 'Cette page n’existe plus.', en: 'This page no longer exists.', ar: 'هذه الصفحة لم تعد موجودة.' },
  cpage_route_used: {
    fr: 'L’adresse {route} est déjà utilisée par la page « {title} ».',
    en: 'The address {route} is already used by the page “{title}”.',
    ar: 'العنوان {route} مستخدم بالفعل في الصفحة «{title}».',
  },
  locale_unknown: { fr: 'Langue inconnue.', en: 'Unknown language.', ar: 'لغة غير معروفة.' },
  cpage_locale_unknown: { fr: 'Langue inconnue.', en: 'Unknown language.', ar: 'لغة غير معروفة.' },
  cpage_translation_exists: {
    fr: 'Cette page existe déjà dans cette langue.',
    en: 'This page already exists in this language.',
    ar: 'هذه الصفحة موجودة بالفعل بهذه اللغة.',
  },
  cpage_placement_perm: {
    fr: 'Pour modifier ces liens, il faut aussi la permission « {label} ».',
    en: 'To change these links you also need the “{label}” permission.',
    ar: 'لتعديل هذه الروابط تحتاج أيضا إلى صلاحية «{label}».',
  },
  preview_expired: {
    fr: 'Aperçu expiré. Relancez l’aperçu depuis le back office.',
    en: 'Preview expired. Start the preview again from the back office.',
    ar: 'انتهت صلاحية المعاينة. أعد تشغيلها من لوحة الإدارة.',
  },
  blocks_not_allowed: {
    fr: 'On ne peut pas ajouter de blocs à cette page.',
    en: 'Blocks cannot be added to this page.',
    ar: 'لا يمكن إضافة كتل إلى هذه الصفحة.',
  },

  // ---- site search, exports
  search_page: { fr: 'Page', en: 'Page', ar: 'صفحة' },
  targets_new_pages: { fr: 'Nouvelles pages', en: 'New pages', ar: 'صفحات جديدة' },
  form_default_name: { fr: 'Formulaire', en: 'Form', ar: 'نموذج' },
  csv_date: { fr: 'date', en: 'date', ar: 'التاريخ' },
  csv_status: { fr: 'statut', en: 'status', ar: 'الحالة' },
  csv_user: { fr: 'utilisateur', en: 'user', ar: 'المستخدم' },
  csv_name: { fr: 'nom', en: 'name', ar: 'الاسم' },
  csv_action: { fr: 'action', en: 'action', ar: 'الإجراء' },
  csv_section: { fr: 'rubrique', en: 'section', ar: 'القسم' },
  csv_target: { fr: 'cible', en: 'target', ar: 'الهدف' },
  csv_target_id: { fr: 'id cible', en: 'target id', ar: 'معرف الهدف' },
  csv_details: { fr: 'détails', en: 'details', ar: 'التفاصيل' },
  csv_ip: { fr: 'ip', en: 'ip', ar: 'عنوان IP' },
  csv_log_file: { fr: 'journal-activite', en: 'activity-log', ar: 'activity-log' },

  // ---- errors
  bad_request: { fr: 'Requête invalide.', en: 'Invalid request.', ar: 'طلب غير صالح.' },
  payload_too_large: { fr: 'Contenu trop volumineux.', en: 'Content too large.', ar: 'المحتوى كبير جدا.' },
  hook_failed: {
    fr: 'Une vérification propre à ce site a échoué : rien n’a été enregistré. Réessayez ou contactez un administrateur (réf. {ref}).',
    en: 'A check specific to this site failed: nothing was saved. Try again or contact an administrator (ref. {ref}).',
    ar: 'فشل تحقق خاص بهذا الموقع: لم يُحفظ شيء. أعد المحاولة أو تواصل مع المسؤول (المرجع {ref}).',
  },
  server_error: {
    fr: 'Erreur serveur. Réessayez ou contactez un administrateur (réf. {ref}).',
    en: 'Server error. Try again or contact an administrator (ref. {ref}).',
    ar: 'خطأ في الخادم. أعد المحاولة أو تواصل مع المسؤول (المرجع {ref}).',
  },
} satisfies Catalogue;

export type MessageKey = keyof typeof catalogue;
export const t = createTranslate<MessageKey>(catalogue);

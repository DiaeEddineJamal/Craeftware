/*
 * The page builder's form block: a form an editor builds from fields, whose answers land in the
 * submissions. Shared by the public site (rendering) and the API (checking the answers).
 * Lifted from Legacy's custom-pages.ts; validation messages now exist in French, English and Arabic.
 */
import { createTranslate } from '../messages.js';
import { asciiKey } from '../util.js';
import type { Option } from './types.js';

export type FormFieldType =
  'text' | 'textarea' | 'email' | 'tel' | 'number' | 'date' | 'select' | 'radio' | 'checkboxes' | 'checkbox';

export type FormField = {
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  half: boolean;
  placeholder: string;
  help: string;
  options: string[];
};
export type FormAnswer = string | boolean | string[];

export const FORM_FIELD_TYPES: Option[] = [
  { value: 'text', label: { en: 'Short text', fr: 'Texte court', ar: 'نص قصير' } },
  { value: 'textarea', label: { en: 'Long text', fr: 'Texte long', ar: 'نص طويل' } },
  { value: 'email', label: { en: 'E-mail', fr: 'E-mail', ar: 'البريد الإلكتروني' } },
  { value: 'tel', label: { en: 'Phone', fr: 'Téléphone', ar: 'الهاتف' } },
  { value: 'number', label: { en: 'Number', fr: 'Nombre', ar: 'رقم' } },
  { value: 'date', label: { en: 'Date', fr: 'Date', ar: 'التاريخ' } },
  { value: 'select', label: { en: 'Drop-down list', fr: 'Liste déroulante', ar: 'قائمة منسدلة' } },
  { value: 'radio', label: { en: 'Single choice (buttons)', fr: 'Choix unique (boutons)', ar: 'خيار واحد (أزرار)' } },
  {
    value: 'checkboxes',
    label: {
      en: 'Checkboxes (several choices)',
      fr: 'Cases à cocher (plusieurs choix)',
      ar: 'مربعات اختيار (عدة خيارات)',
    },
  },
  {
    value: 'checkbox',
    label: { en: 'Checkbox (yes / no)', fr: 'Case à cocher (oui / non)', ar: 'مربع اختيار (نعم / لا)' },
  },
];

const TYPES = FORM_FIELD_TYPES.map((t) => t.value);
const CHOICE_TYPES = ['select', 'radio', 'checkboxes'];
/** Names the API stores next to the answers of a form: a field never takes them. */
export const FORM_RESERVED_KEYS = ['form', 'page', 'consent', 'website', 'locale'];
const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * The fields of a form block, each with the key its answer is stored under: the field's own `key`
 * when the editor set one, else made from its label ('Prénom' → prenom), else `field_<n>`.
 * The first e-mail field is `email`. Choice fields without any choice are left out.
 */
export function formFields(data: any): FormField[] {
  const used = new Set(FORM_RESERVED_KEYS);
  const out: FormField[] = [];
  (Array.isArray(data?.fields) ? data.fields : []).slice(0, 30).forEach((x: any, i: number) => {
    const type = (TYPES.includes(x?.type) ? x.type : 'text') as FormFieldType;
    const options = Array.from(
      new Set(
        String(x?.options ?? '')
          .split('\n')
          .map((o) => o.trim().slice(0, 200))
          .filter(Boolean),
      ),
    ).slice(0, 40);
    if (CHOICE_TYPES.includes(type) && !options.length) return;
    const label =
      String(x?.label ?? '')
        .trim()
        .slice(0, 200) || `#${i + 1}`;
    // TODO(craeftware): a form block on an existing (localized) page gets its keys from the label in
    // the language being shown; set an explicit `key` on each field until keys come from the default language.
    const base =
      asciiKey(String(x?.key ?? '')) ||
      (type === 'email' && !used.has('email') ? 'email' : asciiKey(label)) ||
      `field_${i + 1}`;
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
    used.add(key);
    out.push({
      key,
      label,
      type,
      options,
      required: !!x?.required,
      half: x?.width === 'half',
      placeholder: String(x?.placeholder ?? '').slice(0, 200),
      help: String(x?.help ?? '').slice(0, 300),
    });
  });
  return out;
}

const t = createTranslate({
  checkbox_required: {
    fr: 'Cochez cette case pour continuer.',
    en: 'Tick this box to continue.',
    ar: 'يرجى تحديد هذا المربع للمتابعة.',
  },
  choose_at_least_one: {
    fr: 'Choisissez au moins une réponse.',
    en: 'Choose at least one answer.',
    ar: 'يرجى اختيار إجابة واحدة على الأقل.',
  },
  choose_one: { fr: 'Choisissez une réponse.', en: 'Choose an answer.', ar: 'يرجى اختيار إجابة.' },
  required: { fr: 'Ce champ est obligatoire.', en: 'This field is required.', ar: 'هذا الحقل إلزامي.' },
  email_invalid: {
    fr: 'Adresse e-mail invalide.',
    en: 'Invalid e-mail address.',
    ar: 'عنوان البريد الإلكتروني غير صالح.',
  },
  choose_from_list: {
    fr: 'Choisissez une réponse de la liste.',
    en: 'Choose an answer from the list.',
    ar: 'يرجى اختيار إجابة من القائمة.',
  },
  number_invalid: { fr: 'Indiquez un nombre.', en: 'Enter a number.', ar: 'يرجى إدخال رقم.' },
  date_invalid: { fr: 'Date invalide.', en: 'Invalid date.', ar: 'تاريخ غير صالح.' },
  tel_invalid: { fr: 'Numéro de téléphone invalide.', en: 'Invalid phone number.', ar: 'رقم الهاتف غير صالح.' },
});

/** Checks the answers to a form. Returns the clean answers and, by key, the error of each wrong field in `locale`. */
export function checkForm(
  fields: FormField[],
  input: any,
  locale = 'en',
): { values: Record<string, FormAnswer>; errors: Record<string, string> } {
  const values: Record<string, FormAnswer> = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const raw = input?.[f.key];
    if (f.type === 'checkbox') {
      values[f.key] = raw === true;
      if (f.required && raw !== true) errors[f.key] = t('checkbox_required', locale);
      continue;
    }
    if (f.type === 'checkboxes') {
      const v = Array.from(new Set((Array.isArray(raw) ? raw : []).map(String))).filter((o) => f.options.includes(o));
      values[f.key] = v;
      if (f.required && !v.length) errors[f.key] = t('choose_at_least_one', locale);
      continue;
    }
    const v =
      typeof raw === 'string' || typeof raw === 'number'
        ? String(raw)
            .trim()
            .slice(0, f.type === 'textarea' ? 5000 : 500)
        : '';
    values[f.key] = v;
    if (!v) {
      if (f.required) errors[f.key] = t(f.type === 'select' || f.type === 'radio' ? 'choose_one' : 'required', locale);
    } else if (f.type === 'email' && !MAIL.test(v)) errors[f.key] = t('email_invalid', locale);
    else if ((f.type === 'select' || f.type === 'radio') && !f.options.includes(v))
      errors[f.key] = t('choose_from_list', locale);
    else if (f.type === 'number' && !/^-?\d+([.,]\d+)?$/.test(v)) errors[f.key] = t('number_invalid', locale);
    else if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors[f.key] = t('date_invalid', locale);
    else if (f.type === 'tel' && !/^\+?[\d\s().-]{6,25}$/.test(v)) errors[f.key] = t('tel_invalid', locale);
  }
  return { values, errors };
}

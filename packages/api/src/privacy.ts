/*
 * Law 09-08 on submissions (DECISIONS.md D21): the notice shown next to a form (art. 5), the proof
 * kept when someone consents (art. 4), who the answer is about (for access and erasure requests,
 * art. 7-9) and when it must be deleted (art. 3).
 */
import crypto from 'node:crypto';
import {
  formFields,
  labelText,
  looksSensitive,
  type CPHero,
  type CPSection,
  type FormPrivacy,
  type Site,
} from '@craeftware/schema';
import { t, type MessageKey } from './messages.js';

/** The privacy settings of a form type: a declared form, or `form` for the page builder's forms. */
export const BUILDER_FORM = 'form';
export const formPrivacy = (site: Site, type: string): FormPrivacy | undefined =>
  type === BUILDER_FORM ? site.privacy?.builderForms : site.form(type);

const BASIS_KEY: Record<FormPrivacy['legalBasis'], MessageKey> = {
  consent: 'privacy_basis_consent',
  contract: 'privacy_basis_contract',
  legal: 'privacy_basis_legal',
  legitimate: 'privacy_basis_legitimate',
};

/** How long the answers are kept, as a sentence. */
function retentionText(p: FormPrivacy, locale: string): string {
  const r = p.retention;
  if (r.days === null) return t('privacy_retention_unsubscribe', locale);
  const years = r.days % 365 === 0 ? r.days / 365 : 0;
  const span = years
    ? t(years === 1 ? 'privacy_one_year' : 'privacy_years', locale, { n: years })
    : t('privacy_days', locale, { n: r.days });
  const key: MessageKey =
    r.from === 'updated'
      ? 'privacy_retention_updated'
      : r.from === 'status'
        ? 'privacy_retention_status'
        : 'privacy_retention_created';
  return t(key, locale, { span });
}

/**
 * What a form must show before it is sent (art. 5): who collects the data, why, on what basis, who
 * receives it, how long it is kept, the CNDP receipt and how to use one's rights. `version` changes
 * whenever any of it changes: the consent proof records the version the person saw.
 */
export function formNotice(site: Site, p: FormPrivacy, locale: string) {
  const privacy = site.privacy!;
  const consentText = p.consentText ? labelText(p.consentText, locale, site.defaultLocale) : undefined;
  const marketingText = p.marketingText ? labelText(p.marketingText, locale, site.defaultLocale) : undefined;
  const notice = {
    locale,
    controller: privacy.controller,
    purpose: labelText(p.purpose, locale, site.defaultLocale),
    legalBasis: p.legalBasis,
    legalBasisText: t(BASIS_KEY[p.legalBasis], locale),
    recipients: p.recipients ? labelText(p.recipients, locale, site.defaultLocale) : undefined,
    retention: retentionText(p, locale),
    cndpReceipt: p.cndpReceipt,
    cndpText: p.cndpReceipt ? t('privacy_cndp', locale, { receipt: p.cndpReceipt }) : undefined,
    rights: t('privacy_rights', locale, { contact: privacy.rightsContact }),
    hosting: privacy.hosting?.country,
    consentRequired: p.legalBasis === 'consent',
    consentText,
    marketingText,
  };
  const version = crypto.createHash('sha256').update(JSON.stringify(notice)).digest('hex').slice(0, 16);
  return { ...notice, version };
}

/** The proof kept with an answer when its sender ticked a box: what they saw, in which language, when. */
export function consentProof(notice: ReturnType<typeof formNotice>, text: string | undefined) {
  return { at: new Date().toISOString(), locale: notice.locale, version: notice.version, text: text ?? '' };
}

/** Who an answer is about, for access and erasure requests: its first e-mail, lower-cased. */
export function subjectOf(values: Record<string, unknown>, emailKeys: readonly string[]): string | null {
  for (const k of emailKeys) {
    const v = values[k];
    if (typeof v === 'string' && v.trim()) return v.trim().toLowerCase();
  }
  return null;
}

/** When a new answer must be deleted: null while it waits for a status or an unsubscribe. */
export function retainUntilAtCreation(p: FormPrivacy, now = new Date()): Date | null {
  const r = p.retention;
  if (r.days === null || r.from === 'status') return null;
  return new Date(now.getTime() + r.days * 86_400_000);
}

export const newUnsubscribeToken = () => crypto.randomBytes(24).toString('base64url');

/**
 * Warnings for an editor who saves a page form that seems to ask for sensitive data the site has no
 * CNDP authorisation for (art. 21). The page is still saved: the label may be innocent.
 */
export function builderWarnings(site: Site, sections: readonly CPSection[], locale: string, hero?: CPHero): string[] {
  return [
    ...site.builder.undrawn(sections, hero).map((l) => t('undrawn_warning', locale, { label: labelText(l, locale) })),
    ...builderFormWarnings(site, sections, locale),
  ];
}

function builderFormWarnings(site: Site, sections: readonly CPSection[], locale: string): string[] {
  if (site.privacy?.builderForms?.sensitive) return [];
  const out: string[] = [];
  for (const section of sections)
    for (const column of section.columns ?? [])
      for (const block of column ?? [])
        if (block?.type === 'form')
          for (const f of formFields(block.data))
            if (looksSensitive(f.label)) out.push(t('sensitive_field_warning', locale, { label: f.label }));
  return out;
}

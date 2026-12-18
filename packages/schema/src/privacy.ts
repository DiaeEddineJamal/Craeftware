/*
 * Privacy under Moroccan law 09-08 (DECISIONS.md D21). The site definition says, for every form,
 * why its data is collected, on what legal basis, who receives it and how long it is kept. The
 * engine uses this to show the notice next to the form (art. 5), require and prove consent (art. 4),
 * delete data on time (art. 3, 55), and answer access and erasure requests (art. 7-9).
 */
import { labelText, type Label } from './fields.js';

/**
 * Why the processing is lawful (art. 4): the person's consent, a contract they asked for (an event
 * registration), a legal obligation, or the controller's legitimate interest.
 */
export type LegalBasis = 'consent' | 'contract' | 'legal' | 'legitimate';
export const LEGAL_BASES: readonly LegalBasis[] = ['consent', 'contract', 'legal', 'legitimate'];

/** How long a form's answers are kept: this must match what the client declared to the CNDP (art. 55). */
export type Retention = {
  /** Days the answers are kept. `null`: until the person unsubscribes or is erased (newsletter). */
  days: number | null;
  /**
   * When the clock starts: the answer was received (`created`, the default), last changed
   * (`updated`: "1 year after our last exchange"), or reached `status` ("3 years after membership ends").
   */
  from?: 'created' | 'updated' | 'status';
  /** With `from: 'status'`: the status that starts the clock. Until then the answer is kept. */
  status?: string;
  /**
   * Days another law requires the answers to be kept (e.g. 10 years for invoices). An erasure
   * request inside that time removes the person's identity but keeps `heldFields`.
   */
  legalHoldDays?: number;
  heldFields?: string[];
};

/** The privacy side of a form: shown in its notice and in the processing register. */
export type FormPrivacy = {
  /** What the data is used for, in the site's languages. */
  purpose: Label;
  /** Who receives the data (a team, a partner), if anyone besides the controller. */
  recipients?: Label;
  legalBasis: LegalBasis;
  /** The CNDP receipt or authorisation number for this processing, shown on the form (art. 5, 19). */
  cndpReceipt?: string;
  retention: Retention;
  /** The consent box text. Required when the legal basis is consent. Never pre-ticked. */
  consentText?: Label;
  /** A second, optional box for promotional e-mails (art. 10): its own text, its own proof. */
  marketingText?: Label;
  /** Every e-mail sent from these answers carries an unsubscribe link (newsletters). */
  unsubscribe?: boolean;
  /** Collects data that needs a CNDP authorisation (ID numbers, health…, art. 12, 21): its number. */
  sensitive?: { authorisation: string };
};

/** One field of a form the site codes itself: the notice marks required ones, the register lists them. */
export type SiteFormField = { name: string; label: Label; required?: boolean };

/** The data controller and the site-wide privacy settings. */
export type SitePrivacy = {
  /** Who collects the data (art. 5): shown in every form notice. */
  controller: { name: string; address?: string; email: string };
  /** Where people send access, rectification and opposition requests. */
  rightsContact: string;
  /** Where the data is hosted, and the processors that see it (art. 43-44, transfers abroad). */
  hosting?: { country: string; processors?: { name: string; country: string; role: Label }[] };
  /** Privacy of the forms editors build in the page builder. Required when the builder has a form block. */
  builderForms?: FormPrivacy;
  /** Activity log: days before IPs and browsers are removed (default 365) and rows deleted (default 730). */
  activityLog?: { anonymiseAfterDays?: number; deleteAfterDays?: number };
  /**
   * Days the back office counts down to answer a request, default 10 for each kind. The law gives
   * 10 clear days for rectification (art. 8) and asks for access without delay (art. 7).
   */
  requestDays?: { access?: number; rectification?: number; opposition?: number; erasure?: number };
};

/** Answer keys the engine writes itself, which a form may not use for its own fields. */
export const PRIVACY_RESERVED_KEYS = ['consent', 'marketing', 'website', 'locale', 'form', 'page'] as const;

const isDays = (n: unknown, min = 0) => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= 36_500;

/** Problems with a form's privacy settings, for `defineSite`. */
export function formPrivacyProblems(
  where: string,
  p: Partial<FormPrivacy> | undefined,
  defaultLocale: string,
  fieldNames?: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  if (!p) return [`${where}: privacy settings are required (purpose, legalBasis, retention)`];
  if (!labelText(p.purpose, defaultLocale).trim()) out.push(`${where}: purpose is required`);
  if (!p.legalBasis || !LEGAL_BASES.includes(p.legalBasis))
    out.push(`${where}: legalBasis must be one of ${LEGAL_BASES.join(', ')}`);
  if (p.legalBasis === 'consent' && !labelText(p.consentText, defaultLocale).trim())
    out.push(`${where}: consentText is required when the legal basis is consent`);
  const r = p.retention;
  if (!r) out.push(`${where}: retention is required`);
  else {
    if (r.days !== null && !isDays(r.days, 1))
      out.push(`${where}: retention.days must be a whole number of days or null`);
    if (r.days === null && !p.unsubscribe)
      out.push(`${where}: retention.days can only be null ("until unsubscribe") with unsubscribe: true`);
    if (r.from && !['created', 'updated', 'status'].includes(r.from))
      out.push(`${where}: retention.from must be created, updated or status`);
    if (r.from === 'status' && !r.status?.trim())
      out.push(`${where}: retention.status is required with from: 'status'`);
    if (r.legalHoldDays !== undefined && !isDays(r.legalHoldDays, 1))
      out.push(`${where}: retention.legalHoldDays must be a whole number of days`);
    if (r.heldFields?.length && r.legalHoldDays === undefined)
      out.push(`${where}: retention.heldFields needs legalHoldDays`);
    if (fieldNames)
      for (const k of r.heldFields ?? [])
        if (!fieldNames.has(k)) out.push(`${where}: held field "${k}" is not one of its fields`);
  }
  if (p.sensitive && !p.sensitive.authorisation?.trim())
    out.push(`${where}: sensitive.authorisation must give the CNDP authorisation number`);
  return out;
}

/** Problems with the site-wide privacy settings, for `defineSite`. */
export function sitePrivacyProblems(p: SitePrivacy | undefined, needed: boolean): string[] {
  const out: string[] = [];
  if (!p) return needed ? ['privacy is required when the site has forms (controller, rightsContact)'] : [];
  if (!p.controller?.name?.trim()) out.push('privacy.controller.name is required');
  if (!p.controller?.email?.trim()) out.push('privacy.controller.email is required');
  if (!p.rightsContact?.trim()) out.push('privacy.rightsContact is required');
  const log = p.activityLog ?? {};
  if (log.anonymiseAfterDays !== undefined && !isDays(log.anonymiseAfterDays, 1))
    out.push('privacy.activityLog.anonymiseAfterDays must be a whole number of days');
  if (log.deleteAfterDays !== undefined && !isDays(log.deleteAfterDays, 1))
    out.push('privacy.activityLog.deleteAfterDays must be a whole number of days');
  for (const [k, v] of Object.entries(p.requestDays ?? {}))
    if (!isDays(v)) out.push(`privacy.requestDays.${k} must be a whole number of days`);
  return out;
}

/*
 * Data that needs a CNDP authorisation before it is collected (law 09-08 art. 1, 12 and 21):
 * national ID numbers, health, religion, ethnic origin, political or union membership, offences,
 * biometrics. A hint only, from a field's name or label: it catches the obvious cases.
 */
const SENSITIVE =
  /\b(cin|cine|cnie|passport|passeport|carte nationale|national id|sante|health|medic\w*|maladie|religio\w*|confession|ethni\w*|racial|politi\w*|syndica\w*|trade union|casier|criminal|condamnation|biometr\w*|empreinte|genet\w*|handicap|disabilit\w*|sexual\w*|sexuel\w*)\b|البطاقة الوطنية|جواز السفر|الصحة|الصحية|الدين|الديانة|السوابق/;

/** Whether a field name or label looks like sensitive data. */
export function looksSensitive(text: string): boolean {
  const plain = text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_.-]+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return SENSITIVE.test(plain);
}

/** The label texts of a field, in every language it has. */
export const labelTexts = (label: Label | undefined): string[] =>
  label == null ? [] : typeof label === 'string' ? [label] : Object.values(label);

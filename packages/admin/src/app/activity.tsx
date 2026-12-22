/*
 * A line of the activity log, said as a sentence: "Sara a publié la page Accueil", with the way to
 * what changed. Nothing here that the log doesn't hold already; what a detail means and nobody
 * reads (an internal code, a count) stays in the export.
 */
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { AdminSchema } from '@/api/schema';
import { useI18n, type I18n } from '@/i18n/i18n';
import { messages, type MessageKey } from '@/i18n/messages';
import { roleSaid } from './roles';

export type Log = {
  id: number;
  created_at: string;
  user_email: string | null;
  user_name: string | null;
  action: string;
  section: string | null;
  target_id: string | null;
  target_label: string | null;
  details: Record<string, any> | null;
};

/** Kinds of action, as the API filters them: their codes, or the start of them. */
export const KINDS: [string, MessageKey][] = [
  ['page.,cpage.', 'act_pages'],
  ['entry.', 'act_entries'],
  ['settings.', 'act_settings'],
  ['media.', 'act_media'],
  ['submission.', 'act_submissions'],
  ['privacy.', 'act_privacy'],
  ['user.,role.', 'act_team'],
  ['auth.', 'act_auth'],
  [
    'auth.login_failed,auth.login_blocked,auth.locked,auth.address_blocked,auth.otp_failed,auth.otp_locked',
    'act_failed',
  ],
];
export const REFUSED = /failed|blocked|locked|rejected|refuse|otp_error/;

/** Where what changed is edited, null when it is gone or has no screen. */
export function whereOf(l: Pick<Log, 'action' | 'section' | 'target_id'>): string | null {
  const [kind, ...rest] = l.action.split('.');
  const what = rest.join('.');
  const id = l.target_id;
  if (what === 'delete') return kind === 'entry' || kind === 'cpage' ? '/bin' : null;
  const collection = l.section?.startsWith('collection:') ? l.section.slice(11) : null;
  switch (kind) {
    case 'page':
      return id ? `/pages/${id}${what === 'blocks' ? '/blocks' : ''}` : null;
    case 'cpage':
      return id ? `/custom-pages/${id}` : null;
    case 'entry':
      return collection ? `/collections/${collection}${id && what !== 'reorder' ? `/${id}` : ''}` : null;
    case 'settings':
      return id ? `/settings/${id}` : null;
    case 'submission':
      return id ? `/submissions?open=${id}` : '/submissions';
    case 'media':
      return what === 'rejected' ? null : '/media';
    case 'privacy':
      return '/privacy';
    case 'user':
    case 'role':
      return '/team';
    default:
      return null;
  }
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/** What the sentence doesn't say: the parts changed, the language, the reason of a refusal. */
export function detailsOf(l: Log, schema: AdminSchema | undefined, { t, label }: I18n): string[] {
  const d = l.details ?? {};
  const out: string[] = [];
  const join = (v: unknown) => list(v).join(t('comma'));
  const language = (code: unknown) => schema?.locales.find((x) => x.code === code)?.label;
  const changed = join(d.changes) || (l.action === 'submission.edit' ? join(d.fields) : '');
  if (changed) out.push(t('did_changed', { list: changed }));
  if (l.action === 'media.upload' && list(d.files).length > 1) out.push(join(d.files));
  if (language(d.locale)) out.push(t('did_language', { language: language(d.locale)! }));
  if (typeof d.role === 'string' && d.role) out.push(t('did_role', { role: roleSaid(d.role, t) }));
  if ((l.action === 'user.rename' || l.action === 'auth.profile') && d.to)
    out.push(t('did_from_to', { from: String(d.from || '—'), to: String(d.to) }));
  if (join(d.added)) out.push(t('did_added', { list: join(d.added) }));
  if (join(d.removed)) out.push(t('did_removed', { list: join(d.removed) }));
  if (l.action.startsWith('submission.') && typeof d.type === 'string') {
    const form = schema?.forms.find((f) => f.type === d.type);
    if (form) out.push(label(form.label));
  }
  if (d.reason === 'wrong_password') out.push(t('did_wrong_password'));
  if (d.reason === 'unknown_account') out.push(t('did_unknown_account'));
  if (l.action === 'hook.refuse' && typeof d.message === 'string') out.push(d.message);
  return out;
}

const SLOT = /\uE000(who|what)\uE000/;

export function Sentence({ log: l, schema }: { log: Log; schema: AdminSchema | undefined }) {
  const { t, label } = useI18n();
  const d = l.details ?? {};
  const code = l.action.replace(/^cpage\./, 'page.').replaceAll('.', '_');
  const key = `did_${code}`;
  const known = key in messages;
  const collection = l.section?.startsWith('collection:') ? l.section.slice(11) : '';
  const def = schema?.collections.find((c) => c.name === collection);
  const status = l.action === 'submission.status' ? 'status_' : l.action === 'privacy.request.status' ? 'req_' : '';
  const to = l.action === 'user.role' ? roleSaid(String(d.to ?? ''), t) : String(d.to ?? '');
  const text = t((known ? key : 'did_other') as MessageKey, {
    who: '\uE000who\uE000',
    what: '\uE000what\uE000',
    action: l.action,
    collection: def ? label(def.label) : String(d.collection ?? collection),
    to: status && `${status}${to}` in messages ? t(`${status}${to}` as MessageKey) : to,
  });
  const files = list(d.files);
  const form = schema?.forms.find((f) => f.type === l.target_label);
  // the site's own pages and settings are named in the reader's language, not as when it was written
  const named =
    d.kind || !l.target_id
      ? undefined
      : l.action.startsWith('page.')
        ? schema?.pages.find((p) => p.slug === l.target_id)
        : l.action.startsWith('settings.')
          ? schema?.settings.find((s) => s.key === l.target_id)
          : undefined;
  const names: Record<string, ReactNode> = {
    who: <bdi className="font-medium">{l.user_name || l.user_email || t('did_someone')}</bdi>,
    what: (
      <Target to={whereOf(l)}>
        {l.action === 'media.upload' && files.length > 1
          ? t('did_files', { n: files.length })
          : l.action === 'submission.export' && form
            ? label(form.label)
            : (named && label(named.label)) || l.target_label || (known ? '—' : '')}
      </Target>
    ),
  };
  return (
    <>
      {text.split(SLOT).map((part, i) => (
        <Fragment key={i}>{i % 2 ? names[part] : part}</Fragment>
      ))}
    </>
  );
}

function Target({ to, children }: { to: string | null; children: ReactNode }) {
  if (!to || !children) return <bdi className="font-medium">{children}</bdi>;
  return (
    <Link
      to={to}
      className="rounded-sm font-medium underline decoration-border underline-offset-4 outline-none transition-colors hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring"
    >
      <bdi>{children}</bdi>
    </Link>
  );
}

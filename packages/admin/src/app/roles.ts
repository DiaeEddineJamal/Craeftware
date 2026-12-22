/*
 * A role's name in the interface language. The API stores a role's label once, in the site's
 * language; the three built-in roles keep their default label unless the site renamed them, and then
 * they are shown from the catalogue (D95), so an English interface doesn't say "Super administrateur".
 * A renamed or custom role is shown as the site wrote it.
 */
import { messages, type MessageKey } from '@/i18n/messages';

const BUILT_IN: Record<string, MessageKey> = {
  superadmin: 'role_superadmin',
  admin: 'role_admin',
  editor: 'role_editor',
};

export function roleName(key: string, stored: string, t: (k: MessageKey) => string): string {
  const k = BUILT_IN[key];
  if (!k) return stored;
  const defaults = Object.values(messages[k] as Record<string, string>);
  return !stored || stored === key || defaults.includes(stored) ? t(k) : stored;
}

/** A role as the log wrote it (its name at the time): ours in the reader's language, the client's as is. */
export function roleSaid(said: string, t: (k: MessageKey) => string): string {
  const ours = Object.values(BUILT_IN).find(
    (k) => k && Object.values(messages[k] as Record<string, string>).includes(said),
  );
  return ours ? t(ours) : said;
}

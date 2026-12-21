/*
 * What a new password must be: 12 characters, not a common one, not the person's own e-mail or
 * name. Checked when a password is set; the ones already in use keep working.
 */
import type { MessageKey } from '../messages.js';

export const PASSWORD_MIN = 12;
/** Characters that must remain once common words, or the person's name, are taken out. */
const OWN_PART = 6;

/** Words, keyboard rows and sequences of the usual lists, in the languages the back office speaks. */
const COMMON = [
  ...['password', 'passw0rd', 'p@ssw0rd', 'p@ssword', 'motdepasse', 'motdepass', 'welcome', 'bienvenue', 'marhaba'],
  ...['administrateur', 'administrator', 'superadmin', 'admin', 'letmein', 'iloveyou', 'jetaime', 'changeme'],
  ...['azertyuiop', 'azerty', 'qwertyuiop', 'qwerty', 'qwertz', 'qsdfghjklm', 'asdfghjkl', 'wxcvbn', 'zxcvbnm'],
  ...['1q2w3e4r5t6y', '1q2w3e4r', '1qaz2wsx', 'abcdefghijkl', 'abcdefgh', 'abcdef', 'abc123', 'secret', 'monkey'],
  ...['01234567890', '1234567890', '123456789', '12345678', '1234567', '123456', '12345', '1234', '0987654321'],
  ...['987654321', '87654321', '654321', '!@#$%^&*()', 'football', 'dragon', 'sunshine', 'princess', 'soleil'],
  ...['summer', 'winter', 'spring', 'autumn', 'printemps', 'automne', 'casablanca', 'maroc', 'morocco', 'backoffice'],
].sort((a, b) => b.length - a.length);

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** Letters and digits left in a password once some words are out of it. */
const left = (password: string, words: string[]) => {
  let s = password;
  for (const w of words) s = s.split(w).join(' ');
  return s === password ? null : Array.from(s.replace(/[^\p{L}\p{N}]/gu, '')).length;
};

/** Why a password is refused, null when it is accepted. */
export function passwordProblem(password: string, who: { email?: string; name?: string }): MessageKey | null {
  if (Array.from(password).length < PASSWORD_MIN) return 'password_too_short';
  const p = fold(password);
  const email = fold(who.email ?? '').trim();
  const own = [email, email.split('@')[0]!, fold(who.name ?? '').trim()];
  own.push(...own.flatMap((s) => s.split(/[^\p{L}\p{N}]+/u)));
  const words = [...new Set(own)].filter((s) => Array.from(s).length >= 3).sort((a, b) => b.length - a.length);
  if ((left(p, words) ?? Infinity) < OWN_PART) return 'password_personal';
  if (new Set(p).size < 5 || (left(p, COMMON) ?? Infinity) < OWN_PART) return 'password_common';
  return null;
}

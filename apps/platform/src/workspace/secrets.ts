/*
 * Whether a text looks like it holds a secret (DECISIONS.md D158), asked before it is sent to an AI. Only the
 * kind is told, never the value, and nothing is kept.
 */
import type { MessageKey } from '@/i18n/messages';

const KINDS: [RegExp, MessageKey][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'secret_private_key'],
  // a database or service address with its password
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s@/]{3,}@[^\s/]+/i, 'secret_address'],
  [
    /\b(sk-[\w-]{20,}|(sk|rk)_(live|test)_\w{16,}|whsec_\w{16,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|glpat-[\w-]{16,}|xox[abprs]-[\w-]{16,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|npm_\w{30,}|re_\w{20,}|sb_secret_\w{16,}|napi_\w{30,})/,
    'secret_key',
  ],
  [/\beyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,}/, 'secret_token'],
];
/** `PASSWORD=…`, `api_key: "…"`: a name, then a value that is neither code nor a placeholder. */
const NAMED =
  /(?:^|[\s"'{,;])[\w.-]*(?:password|passwd|mot_de_passe|secret|token|api[_-]?key)["']?\s*[=:]\s*["']?([^\s"',;]{8,})/gi;
const PLACEHOLDER = /[(){}<>[\]$]|^(process\.|import\.|your|my-?|change|example|xxx|\*{3}|\.{3})|^[a-z]+$/i;

/** The person went back instead of sending: nothing went, and nothing is wrong. */
export class WentBack extends Error {}

export function secretIn(text: string): MessageKey | null {
  for (const [rx, kind] of KINDS) if (rx.test(text)) return kind;
  for (const m of text.matchAll(NAMED)) if (!PLACEHOLDER.test(m[1]!)) return 'secret_named';
  return null;
}

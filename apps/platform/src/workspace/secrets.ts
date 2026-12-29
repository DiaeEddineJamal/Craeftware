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
/** The name of a variable, which is what a kept secret leaves in a message (D211). */
const VARIABLE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;

/** Each secret of a text, whole, with the name it was given there, if any (D211): to keep it elsewhere. */
export function secretsOf(text: string): { value: string; name?: string }[] {
  const out = new Map<string, { value: string; name?: string }>();
  // a key of several lines cannot be a variable
  if (KINDS[0]![0].test(text)) return [];
  for (const m of text.matchAll(NAMED)) {
    // whole: to the quote that closes it, or the next white space
    const at = m.index + m[0].length - m[1]!.length;
    const quote = /["']/.exec(text[at - 1] ?? '')?.[0];
    const rest = text.slice(at);
    const end = quote ? rest.indexOf(quote) : rest.search(/\s|$/);
    const whole = end > 0 ? rest.slice(0, end) : m[1]!;
    const value = quote ? whole : whole.replace(/[,;.]+$/, '');
    const name = /([\w.-]+)["']?\s*[=:]\s*["']?$/.exec(m[0].slice(0, -m[1]!.length))?.[1];
    if (!PLACEHOLDER.test(value) && !VARIABLE.test(value)) out.set(value, { value, name });
  }
  // an address to its end, with the place it names
  const whole = KINDS.slice(1).map(([rx]) => (rx === KINDS[1]![0] ? new RegExp(`${rx.source}[^\\s"'\`]*`, 'i') : rx));
  for (const rx of whole)
    for (const [value] of text.matchAll(new RegExp(rx.source, `${rx.flags.replace('g', '')}g`)))
      if (![...out.keys()].some((k) => k.includes(value))) out.set(value, { value });
  return [...out.values()];
}

/** The person went back instead of sending: nothing went, and nothing is wrong. */
export class WentBack extends Error {}

export function secretIn(text: string): MessageKey | null {
  for (const [rx, kind] of KINDS) if (rx.test(text)) return kind;
  for (const m of text.matchAll(NAMED)) if (!PLACEHOLDER.test(m[1]!) && !VARIABLE.test(m[1]!)) return 'secret_named';
  return null;
}

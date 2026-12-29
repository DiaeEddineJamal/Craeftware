/*
 * Flood protection for public forms (lifted from Legacy's submissions.ts): a limit per client IP and
 * one for all clients together, so a flood from many addresses cannot fill the database. Sign-in
 * uses the first only: a limit for everyone together would let one attacker lock everyone out.
 *
 * TODO(craeftware): in-memory, so per process (DECISIONS.md D11). Several instances behind a load
 * balancer need a shared store (Redis or Postgres).
 */
import { isIPv6 } from 'node:net';

export class RateLimiter {
  private perKey = new Map<string, number[]>();
  private all: number[] = [];

  constructor(private readonly opts: { perKey: number; global: number; windowMs: number }) {}

  /** Counts the attempt and returns false when the client (or everyone together) is over the limit. */
  allow(key: string): boolean {
    const now = Date.now();
    const { windowMs } = this.opts;
    if (this.perKey.size > 10_000)
      for (const [k, list] of this.perKey) if (!list.some((t) => now - t < windowMs)) this.perKey.delete(k);
    const counted = this.opts.global !== Infinity;
    if (counted) this.all = this.all.filter((t) => now - t < windowMs);
    const list = (this.perKey.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= this.opts.perKey || this.all.length >= this.opts.global) return false;
    list.push(now);
    this.perKey.set(key, list);
    if (counted) this.all.push(now);
    return true;
  }

  /** Gives back the client's latest counted attempt (a sign-in that was right). */
  forgive(key: string) {
    this.perKey.get(key)?.pop();
  }
}

/** What an address counts as: itself, or its /64 network in IPv6, where one client has them all. */
export function addressKey(ip: string): string {
  if (!isIPv6(ip)) return ip;
  const [start = '', end] = ip.split('%')[0]!.split('::') as [string, string?];
  const groups = (s: string) => (s ? s.split(':') : []);
  const a = groups(start);
  const b = groups(end ?? '');
  const all = end === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return `${all
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(':')}::/64`;
}

/*
 * Public form submissions: what may be stored. A submission is a flat object of at most 40 fields.
 * A field name is letters, digits, `_ . -` (not starting with `_`, reserved for the API, e.g.
 * `_ref`). A value is text (5 000 characters max), a number, a boolean, or a list (50 items max) of
 * such values or of flat objects (e.g. the tickets of a registration).
 */
const MAX_FIELDS = 40;
const MAX_TEXT = 5000;
const MAX_ITEMS = 50;
const MAX_ITEM_FIELDS = 12;
const MAX_ITEM_TEXT = 500;
const KEY = /^[A-Za-z0-9][\w.-]{0,59}$/;

type Prim = string | number | boolean | null;
const isPrim = (v: unknown): v is Prim => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const primOk = (v: Prim, maxText: number) =>
  typeof v === 'string' ? v.length <= maxText : typeof v === 'number' ? Number.isFinite(v) : true;

/** The problem with a submission ('form_invalid' or 'form_field_too_long'), null when it is acceptable. */
export function submissionProblem(data: unknown): 'form_invalid' | 'form_field_too_long' | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'form_invalid';
  const entries = Object.entries(data);
  if (entries.length > MAX_FIELDS) return 'form_invalid';
  for (const [k, v] of entries) {
    if (!KEY.test(k)) return 'form_invalid';
    if (isPrim(v)) {
      if (!primOk(v, MAX_TEXT)) return 'form_field_too_long';
      continue;
    }
    if (!Array.isArray(v) || v.length > MAX_ITEMS) return 'form_invalid';
    for (const item of v) {
      if (isPrim(item)) {
        if (!primOk(item, MAX_ITEM_TEXT)) return 'form_field_too_long';
        continue;
      }
      if (!item || typeof item !== 'object' || Array.isArray(item)) return 'form_invalid';
      const sub = Object.entries(item);
      if (sub.length > MAX_ITEM_FIELDS) return 'form_invalid';
      for (const [sk, sv] of sub) {
        if (!KEY.test(sk) || !isPrim(sv)) return 'form_invalid';
        if (!primOk(sv, MAX_ITEM_TEXT)) return 'form_field_too_long';
      }
    }
  }
  return null;
}

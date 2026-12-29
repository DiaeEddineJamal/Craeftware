/*
 * What every route module shares: the engine context, errors, languages and the auth guards.
 */
import { HookError, HookFailure, hookMessage, type HookArgs, type HookName, type HookRunner } from './hooks.js';
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { ENGINE_LOCALES, labelText, negotiateLocale, type Label, type Site } from '@craeftware/schema';
import type { Db } from './db.js';
import type { Logger, ResolvedOptions } from './config.js';
import type { Mailer } from './mail.js';
import { t, type MessageKey } from './messages.js';
import type { StorageAdapter } from './storage.js';
import type { Audit } from './security/audit.js';
import type { Lockout } from './security/lockout.js';
import type { AccountLinks } from './security/account-links.js';
import type { Otp } from './security/otp.js';
import type { RateLimiter } from './security/rate-limit.js';
import { can, sessionUser, SUPERADMIN, type Permission, type SessionUser } from './security/rbac.js';
import type { Sessions } from './security/sessions.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      admin?: SessionUser;
      /** The session the request came with. */
      sessionId?: string;
    }
  }
}

/** Everything a route module needs, created once per engine by createApi. */
export type Ctx = {
  site: Site;
  db: Db;
  opts: ResolvedOptions;
  /** Room for the media, in bytes; none: no limit. */
  maxStorage?: number;
  log: Logger;
  storage: StorageAdapter;
  mailer?: Mailer;
  audit: Audit & { flush(): Promise<void> };
  lockout: Lockout;
  otp: Otp;
  sessions: Sessions;
  submissionLimiter: RateLimiter;
  signInLimiter: RateLimiter;
  /** Requests for a forgotten password, per address: apart from sign-ins, so neither blocks the other. */
  resetLimiter: RateLimiter;
  links: AccountLinks;
  /** Work that goes on after the answer (an e-mail nobody may time); waited for at shutdown. */
  later(work: Promise<unknown>): void;
  permissions: Permission[];
  permissionKeys: string[];
  /** The client's public site (previews, "view on the site"). */
  siteUrl?: string;
  /** The client's hooks (custom/hooks.ts), D40. */
  hooks: HookRunner;
};

/** An error the client should see: a status and a message key, translated for the request. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly key: MessageKey,
    readonly params: Record<string, string | number> = {},
    readonly extra: Record<string, unknown> = {},
  ) {
    super(key);
  }
}

export const fail = (
  status: number,
  key: MessageKey,
  params?: Record<string, string | number>,
  extra?: Record<string, unknown>,
): never => {
  throw new HttpError(status, key, params, extra);
};

const queryLocale = (req: Request) => (typeof req.query.locale === 'string' ? req.query.locale : undefined);

/** The language of the content a public request asks for (`?locale=`, then Accept-Language, then the site default). */
export const contentLocale = (site: Site, req: Request) =>
  negotiateLocale(queryLocale(req), req.headers['accept-language'], site.localeContext);

/**
 * The language of the API's own messages (errors, e-mails): one of the site's languages that the
 * engine has messages in (DECISIONS.md D20), the one the request asks for, else the site's default.
 * A French-only site always answers in French. A site with none of the engine's languages gets English.
 */
export function messageLocale(site: Site, req: Request): string {
  const engine = ENGINE_LOCALES as readonly string[];
  const locales = site.locales.map((l) => l.code).filter((c) => engine.includes(c));
  if (!locales.length) return 'en';
  const defaultLocale = locales.includes(site.defaultLocale) ? site.defaultLocale : locales[0]!;
  return negotiateLocale(queryLocale(req), req.headers['accept-language'], { locales, defaultLocale });
}

/** A label in the site's default language (activity log, CSV headers). */
export const label = (site: Site, l: Label | undefined) => labelText(l, site.defaultLocale);

/** Send a translated error. */
export const sendError = (
  ctx: Ctx,
  req: Request,
  res: Response,
  status: number,
  key: MessageKey,
  params?: Record<string, string | number>,
  extra: Record<string, unknown> = {},
) => res.status(status).json({ error: t(key, messageLocale(ctx.site, req), params), ...extra });

/*
 * Back-office sessions travel in an httpOnly cookie (DECISIONS.md D28): scripts on the page cannot
 * read it. `__Host-` makes the browser refuse it unless it is Secure, host-only and on path /;
 * browsers treat http://localhost as secure, so it also works in development.
 */
export const SESSION_COOKIE = '__Host-fk_session';

/** A cookie from the request (no cookie-parser needed for one cookie), '' when it is not there or malformed. */
export function readCookie(req: Request, name: string): string {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0 || part.slice(0, i).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      return '';
    }
  }
  return '';
}

/** Sets the session cookie, expiring with the token. */
export function setSessionCookie(res: Response, token: string) {
  const exp = Number((jwt.decode(token) as { exp?: number } | null)?.exp ?? 0);
  const maxAge = Math.max(0, exp - Math.floor(Date.now() / 1000));
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Strict`,
  );
}

export const clearSessionCookie = (res: Response) =>
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The session cookie is accepted from the API's own address only (the back office at /admin), for
 * reads and writes. SameSite=Strict keeps it off other sites, but a client's public site is often
 * the *same* site on another host or port, and a script there must not act as the person signed in.
 *
 * Browsers say where a request comes from in Sec-Fetch-Site, which no script can set and no proxy
 * changes: it decides when it is there. Else the Origin header must be this address, and a write
 * must have one.
 */
function sameOrigin(req: Request): boolean {
  const safe = SAFE_METHODS.has(req.method);
  const { origin } = req.headers;
  const from = req.headers['sec-fetch-site'];
  if (from === 'same-origin') return true;
  // 'none': typed in the address bar, or a bookmark
  if (from !== undefined && !(from === 'none' && safe)) return false;
  return origin === undefined ? safe : origin === `${req.protocol}://${req.get('host')}`;
}

/** The request's token: the bearer's, or else the cookie's, refused when another site sent it. '' without one. */
export function sessionToken(req: Request): string {
  const hdr = req.headers.authorization ?? '';
  const bearer = hdr.startsWith('Bearer ') ? hdr.slice(7) : '';
  if (bearer) return bearer;
  const token = readCookie(req, SESSION_COOKIE);
  if (token && !sameOrigin(req)) fail(403, 'origin_refused');
  return token;
}

/**
 * Verifies the bearer token, or else the session cookie, then reloads the user so role and
 * permission changes, and ended sessions, apply immediately.
 */
export async function checkSession(ctx: Ctx, req: Request): Promise<SessionUser> {
  const s = (await ctx.sessions.read(sessionToken(req))) ?? fail(401, 'session_expired');
  const user = (await sessionUser(ctx.db, s.id, ctx.permissionKeys)) ?? fail(401, 'account_gone');
  if (!s.active) fail(401, 'session_expired');
  req.admin = user;
  req.sessionId = s.sid;
  return user;
}

/** `checkSession` as middleware: 401 or 403, in the request's language, when it fails. */
export const authenticate = (ctx: Ctx) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    await checkSession(ctx, req);
  } catch (e) {
    if (e instanceof HttpError) return sendError(ctx, req, res, e.status, e.key);
    throw e;
  }
  next();
};

/** Route guard: `perm` is a permission key, or a function of the request returning one. */
export const need =
  (ctx: Ctx, perm: string | ((req: Request) => string)) => (req: Request, res: Response, next: NextFunction) =>
    can(req.admin, typeof perm === 'function' ? perm(req) : perm) ? next() : sendError(ctx, req, res, 403, 'forbidden');

export const superOnly = (ctx: Ctx) => (req: Request, res: Response, next: NextFunction) =>
  req.admin?.role === SUPERADMIN ? next() : sendError(ctx, req, res, 403, 'superadmin_only');

/** A route parameter as a string (Express 5 types allow arrays for wildcard params). */
export const param = (req: Request, name: string): string => {
  const v = (req.params as Record<string, string | string[] | undefined>)[name];
  return Array.isArray(v) ? v.join('/') : (v ?? '');
};

/** The request body as an object ({} when missing or not an object). */
export const body = (req: Request): Record<string, any> =>
  req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};

/**
 * CSV with a BOM (so Excel reads UTF-8), `;`-separated, every cell quoted. New compared with Legacy:
 * a cell starting with = + - @ (public form answers are in these files) gets a leading quote, so
 * a spreadsheet does not run it as a formula.
 */
export function csv(rows: unknown[][]): string {
  const text = (v: unknown) =>
    v instanceof Date ? v.toISOString() : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '');
  const esc = (v: unknown) => {
    const s = text(v);
    return `"${(/^[=+\-@\t\r]/.test(s) && typeof v === 'string' ? "'" + s : s).replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + rows.map((r) => r.map(esc).join(';')).join('\n');
}

const UPLOAD_ERRORS: Record<string, [number, MessageKey]> = {
  LIMIT_FILE_SIZE: [413, 'upload_too_big'],
  LIMIT_FILE_COUNT: [400, 'upload_too_many'],
  LIMIT_UNEXPECTED_FILE: [400, 'upload_invalid'],
};

/** PostgreSQL refusing a value it was given: out of range, not a date, a null character, a broken surrogate. */
const BAD_VALUE = new Set(['22001', '22003', '22007', '22008', '22021', '22P02', '22P05']);

/**
 * Errors: the caller gets a short, generic message in their language; details (SQL, stack…) stay
 * in the server log. A 500 carries a reference that is also in the log, to find the entry.
 */
export const errorHandler = (ctx: Ctx) => (err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return sendError(ctx, req, res, err.status, err.key, err.params, err.extra);
  // a client's hook or route refused: its own message, in the reader's language
  if (err instanceof HookError)
    return res.status(err.status).json({
      error: hookMessage(err, messageLocale(ctx.site, req), ctx.site.defaultLocale),
      ...(err.field ? { field: err.field } : {}),
    });
  if (err instanceof HookFailure)
    return sendError(ctx, req, res, 500, 'hook_failed', { ref: err.ref }, { ref: err.ref });
  if (err instanceof multer.MulterError) {
    const [status, key] = UPLOAD_ERRORS[err.code] ?? [400, 'upload_invalid'];
    return sendError(ctx, req, res, status, key);
  }
  if (err?.severity && BAD_VALUE.has(err.code)) {
    ctx.log.warn(`[refused ${err.code}] ${req.method} ${req.originalUrl}:`, err.message);
    return sendError(ctx, req, res, 400, 'bad_request');
  }
  // JSON nested deeper than anything a page holds
  if (err instanceof RangeError && /call stack/i.test(err.message)) return sendError(ctx, req, res, 400, 'bad_request');
  const status = Number(err?.status ?? err?.statusCode) || 500;
  if (status >= 400 && status < 500) {
    // body-parser: malformed JSON (400), body too large (413)…
    return sendError(ctx, req, res, status, status === 413 ? 'payload_too_large' : 'bad_request');
  }
  const ref = crypto.randomBytes(4).toString('hex');
  ctx.log.error(`[error ${ref}] ${req.method} ${req.originalUrl}`, err);
  sendError(ctx, req, res, 500, 'server_error', { ref }, { ref });
};

/**
 * Run a client's `before…` hook for a back-office save: the data to store. A refusal is written to
 * the activity log, then sent to the user (DECISIONS.md D40).
 */
export async function runBefore<K extends HookName>(
  ctx: Ctx,
  req: Request,
  name: K,
  args: Omit<HookArgs[K], 'site' | 'log'>,
  target: { section: string; targetId?: string | number | null; targetLabel?: string | null },
): Promise<Record<string, any> | undefined> {
  try {
    return await ctx.hooks.before(name, args);
  } catch (e) {
    if (e instanceof HookError || e instanceof HookFailure)
      ctx.audit(req, req.admin, {
        action: 'hook.refuse',
        ...target,
        details: { hook: name, ...(e instanceof HookError ? { message: e.message } : { ref: e.ref }) },
      });
    throw e;
  }
}

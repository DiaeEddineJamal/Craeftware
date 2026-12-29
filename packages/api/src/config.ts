/*
 * Engine options. The engine reads no environment variables itself (DECISIONS.md D4):
 * a client's server passes options to createApi, usually built with `configFromEnv()`.
 */
import type pg from 'pg';
import type { AdminOptions } from './admin.js';
import type { Upstream } from './forward.js';
import type { CustomRoutes, Hooks } from './hooks.js';
import type { Mailer } from './mail.js';
import type { StorageAdapter } from './storage.js';

export type Logger = Pick<Console, 'log' | 'warn' | 'error'>;

export type ApiOptions = {
  /** Any PostgreSQL URL (`?sslmode=require` for TLS). Or pass `pool`. */
  databaseUrl?: string;
  pool?: pg.Pool;
  /** Signs sessions and peppers sign-in codes. At least 32 random characters: the API refuses to start otherwise. */
  jwtSecret: string;
  /** Session lifetime, in jsonwebtoken's format. Default '7d'. */
  sessionTtl?: string;
  /**
   * Origins allowed to call the public API and /api/custom from a browser: the site. Never with
   * cookies, and never the back office's routes, which answer their own address only.
   */
  corsOrigins?: string[];
  /** Express "trust proxy": false (default, reached directly), a number of proxies, or addresses. */
  trustProxy?: boolean | number | string;
  /** Where uploaded media go. Default: local disk in `./uploads`, served at `/uploads`. */
  storage?: StorageAdapter;
  /** Room for all the uploaded media together, in bytes. Default: no limit. */
  maxStorage?: number;
  /** Outgoing e-mail (sign-in codes). Required while OTP is on. */
  mailer?: Mailer;
  /**
   * The client's logo for e-mails, sent inline with each message (remote images are often blocked).
   * PNG or JPEG. Without it the e-mail shows the brand name.
   */
  emailLogo?: { content: Uint8Array; contentType: 'image/png' | 'image/jpeg' };
  otp?: { enabled?: boolean; ttlMinutes?: number; maxAttempts?: number; maxPerWindow?: number };
  lockout?: { maxAttempts?: number; lockMinutes?: number };
  /**
   * Failed sign-ins allowed per address (an IPv6 /64 counts as one), whatever the account. Default:
   * 30 per 15 minutes. People who signed in from that address before are not stopped by it.
   */
  signIn?: { perIp?: number; windowMs?: number };
  /** Public form flood limits. Default: 8 per IP and 300 overall per 10 minutes. */
  submissions?: { perIp?: number; global?: number; windowMs?: number };
  logger?: Logger;
  /** Serve the back office (`@craeftware/admin`'s built files) at /admin (DECISIONS.md D27). */
  admin?: AdminOptions;
  /** Local origins allowed to frame the back office (the platform running this project, D110). */
  adminFrameAncestors?: string[];
  /** Serve the project's own files (custom/assets: its logo, D108) at /assets. */
  assets?: { dir: string };
  /**
   * The client's identity (`custom/brand.json`), over the site definition's `brand` field by field. Read
   * once at start: a change reaches people at the next deployment, and no route writes it.
   */
  brandFile?: string;
  /**
   * The back office's own address, e.g. `https://admin.client.com/admin`: what the links in e-mails (a
   * forgotten password, an invitation) are built from, never the request's Host header. Without it those
   * links are not sent, and people are told to ask an administrator.
   */
  adminUrl?: string;
  /** The client's public site, for previews and "view on the site" links in the back office. */
  siteUrl?: string;
  /** The client's hooks around saves (`custom/hooks.ts`, DECISIONS.md D40, docs/hooks.md). */
  hooks?: Hooks;
  /** The client's own endpoints, mounted under /api/custom/ (`custom/routes.ts`). */
  routes?: CustomRoutes;
  /** How long a hook may run before it counts as failed, in ms. Default 5000. */
  hookTimeoutMs?: number;
  /**
   * Collections whose admin routes (`/api/admin/collections/<name>…`) another layer serves, with
   * `engine.collections`: the engine passes those requests on (a Nest project's modules, D59).
   * The engine still checks the session first, and serves everything else about them.
   */
  externalCollections?: readonly string[];
  /**
   * Where the external collections are served, when another process serves them (a Spring Boot
   * project's modules, D72): the engine forwards their admin requests there, with the signed-in
   * user and `secret` in headers (forward.ts). Without it they are passed on in this process.
   */
  upstream?: Upstream;
  /**
   * What is deployed, shown by /api/health (D84): the project's version (its package.json) and
   * the Craeftware its core comes from. A generated project's core server passes both.
   */
  version?: { app?: string; craeftware?: string };
};

export type ResolvedOptions = Required<
  Pick<ApiOptions, 'jwtSecret' | 'sessionTtl' | 'corsOrigins' | 'trustProxy' | 'logger'>
> & {
  otp: Required<NonNullable<ApiOptions['otp']>>;
  lockout: Required<NonNullable<ApiOptions['lockout']>>;
  signIn: Required<NonNullable<ApiOptions['signIn']>>;
  submissions: Required<NonNullable<ApiOptions['submissions']>>;
};

/**
 * There is deliberately no fallback secret: with a known default anyone could forge a session.
 * Missing, placeholder-looking or short secrets are refused.
 */
export function checkSecret(secret: string | undefined): string {
  const s = (secret ?? '').trim();
  if (s.length < 32 || /change-?me|dev-secret|secret{2,}|^(.)\1+$/i.test(s)) {
    throw new Error(
      'JWT_SECRET is missing or too weak: set a random value of at least 32 characters, e.g. ' +
        "node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\"",
    );
  }
  return s;
}

export function resolveOptions(o: ApiOptions): ResolvedOptions {
  return {
    jwtSecret: checkSecret(o.jwtSecret),
    sessionTtl: o.sessionTtl ?? '7d',
    corsOrigins: o.corsOrigins ?? [],
    trustProxy: o.trustProxy ?? false,
    logger: o.logger ?? console,
    otp: {
      enabled: o.otp?.enabled ?? true,
      ttlMinutes: o.otp?.ttlMinutes ?? 10,
      maxAttempts: o.otp?.maxAttempts ?? 5,
      maxPerWindow: o.otp?.maxPerWindow ?? 6,
    },
    lockout: {
      maxAttempts: Math.max(1, o.lockout?.maxAttempts ?? 5),
      lockMinutes: Math.max(1, o.lockout?.lockMinutes ?? 15),
    },
    signIn: {
      perIp: Math.max(1, o.signIn?.perIp ?? 30),
      windowMs: o.signIn?.windowMs ?? 900_000,
    },
    submissions: {
      perIp: o.submissions?.perIp ?? 8,
      global: o.submissions?.global ?? 300,
      windowMs: o.submissions?.windowMs ?? 600_000,
    },
  };
}

/** Express "trust proxy" from an env value: '' / 'false' → false, '1' → 1, else the addresses. */
export function parseTrustProxy(v: string | undefined): boolean | number | string {
  const s = (v ?? '').trim();
  if (!s || s === 'false') return false;
  if (/^\d+$/.test(s)) return Number(s);
  return s;
}

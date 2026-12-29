/*
 * Craeftware's API engine: `createApi(site, options)` returns an Express app serving one site
 * definition. Nothing global: two engines can run side by side (tests do), and the engine reads
 * no environment variables (`configFromEnv` does that for a client's server).
 *
 *   /api/health            database reachable
 *   /api/auth/*            sign-in (password, e-mailed code), profile, password
 *   /api/public/*          what the site reads, in one language, and its forms
 *   /api/admin/*           the back office (signed in, permission per section)
 *   /api/custom/*          the client's own endpoints (custom/routes.ts)
 *   /uploads/*             media, when stored on local disk
 */
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express, { type ErrorRequestHandler, type Express, type Request } from 'express';
import helmet from 'helmet';
import { withBrand, withDefaults, type Site } from '@craeftware/schema';
import { resolveOptions, type ApiOptions } from './config.js';
import { upstreamReady } from './forward.js';
import { collectionActions, type CollectionActions } from './collections.js';
import { contentStore } from './content.js';
import { Db } from './db.js';
import { hookRunner } from './hooks.js';
import { authenticate, checkSession, errorHandler, fail, need, type Ctx } from './http.js';
import { migrate, MIGRATIONS } from './migrations.js';
import { authRoutes } from './routes/auth.js';
import { contentRoutes } from './routes/content.js';
import { binRoutes } from './routes/bin.js';
import { linkRoutes } from './routes/links.js';
import { previewRoutes, previewStore } from './routes/preview.js';
import { blockStore, customPageRoutes, publicCustomPageRoutes } from './routes/custom-pages.js';
import { mediaRoutes } from './routes/media.js';
import { publicRoutes } from './routes/public.js';
import { adminRoutes } from './admin.js';
import { loadBrand } from './brand.js';
import type { Mailer } from './mail.js';
import { mailLayout } from './mail-layout.js';
import { adminPrivacyRoutes, publicPrivacyRoutes } from './routes/privacy.js';
import { adminSubmissionRoutes, publicSubmissionRoutes } from './routes/submissions.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { translationRoutes } from './routes/translations.js';
import { teamRoutes } from './routes/team.js';
import { createAudit } from './security/audit.js';
import { createLockout } from './security/lockout.js';
import { purge, type PurgeResult } from './purge.js';
import { reportDefaults, reportStored } from './security/addresses.js';
import { adminAddress, createAccountLinks } from './security/account-links.js';
import { createOtp } from './security/otp.js';
import { passwordProblem } from './security/passwords.js';
import { RateLimiter } from './security/rate-limit.js';
import { can, ensureRoles, notForEditors, sitePermissions, SUPERADMIN, type SessionUser } from './security/rbac.js';
import { createSessions } from './security/sessions.js';
import { localDiskStorage } from './storage.js';
import { t } from './messages.js';

/**
 * The engine's parts another Node stack builds on (a Nest project, D59): the same session check,
 * permission check, collection actions and error answers as the engine's own routes.
 */
export type Engine = {
  /**
   * Checks the session (bearer token or cookie) and sets `req.admin`; throws the engine's 401 or
   * 403 otherwise (answered by `errorHandler`).
   */
  checkSession(req: Request): Promise<SessionUser>;
  /** Throws the engine's 403 unless the signed-in user has the permission. */
  checkPermission(req: Request, permission: string): void;
  collections: CollectionActions;
  /** Answers an error the way the engine does (its messages, in the request's language). */
  errorHandler: ErrorRequestHandler;
};

export type Api = {
  app: Express;
  db: Db;
  engine: Engine;
  /** Apply pending database migrations and make sure the roles exist. Run before serving. */
  migrate(): Promise<number[]>;
  /**
   * Fill an empty database: the first superadmin (when there is no user yet) and the default
   * entries of empty collections. Never overwrites anything.
   */
  seed(input?: {
    admin?: { email: string; password: string; name?: string };
  }): Promise<{ admin: boolean; entries: number }>;
  /**
   * Delete what has been kept long enough (law 09-08): answers past their form's retention, the
   * end of legal holds, old activity-log details. Run it once a day.
   */
  purge(now?: Date): Promise<PurgeResult>;
  /** Wait for the client's `after…` hooks still running and pending activity-log writes. */
  flush(): Promise<void>;
  close(): Promise<void>;
};

const FORWARDED = ['x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'forwarded'];
/** The migration that came with the check of addresses: what is already stored is reported then, once. */
const ADDRESS_CHECK = 4;

export function createApi(definition: Site, options: ApiOptions): Api {
  const opts = resolveOptions(options);
  if (opts.otp.enabled && !options.mailer)
    throw new Error('Sign-in codes are on (otp.enabled) but no mailer is configured: pass `mailer`, or turn otp off.');
  if (!options.pool && !options.databaseUrl) throw new Error('Pass `databaseUrl` or `pool`.');
  const log = opts.logger;
  const identity = loadBrand(definition, { file: options.brandFile, assets: options.assets?.dir, log });
  const site = withBrand(definition, identity.brand);
  const senderName = identity.brand.email?.senderName;
  const mailer: Mailer | undefined = options.mailer && {
    send: (m) => options.mailer!.send(senderName ? { fromName: senderName, ...m } : m),
  };
  const layout = mailLayout(site, identity.emailLogo ?? options.emailLogo);
  const db = options.pool
    ? new Db(options.pool, false)
    : Db.connect(options.databaseUrl!, (err) => log.error('database connection lost:', err.message));
  const permissions = sitePermissions(site);
  const audit = createAudit(db, log);
  reportDefaults(site, log);
  const adminUrl = adminAddress(options.adminUrl);
  if (mailer && !adminUrl)
    log.warn(
      options.adminUrl
        ? `ADMIN_URL is not a web address (${options.adminUrl}): forgotten passwords and invitations are off.`
        : 'ADMIN_URL is not set (the back office’s address, e.g. https://admin.client.com/admin): forgotten passwords and invitations are off.',
    );
  const background = new Set<Promise<unknown>>();

  const ctx: Ctx = {
    site,
    db,
    opts,
    log,
    storage: options.storage ?? localDiskStorage(),
    maxStorage: options.maxStorage || undefined,
    mailer,
    audit,
    lockout: createLockout(db, opts.lockout),
    otp: createOtp({
      db,
      mailer,
      layout,
      site,
      secret: opts.jwtSecret,
      ...opts.otp,
      log: log.error,
    }),
    sessions: createSessions(db, opts),
    links: createAccountLinks({
      db,
      site,
      layout,
      mailer,
      adminUrl,
      permissionKeys: permissions.map((p) => p.key),
    }),
    later(work) {
      const p: Promise<unknown> = work
        .catch((e) => log.error('background work failed:', e?.message ?? e))
        .finally(() => background.delete(p));
      background.add(p);
    },
    resetLimiter: new RateLimiter({ perKey: 10, global: Infinity, windowMs: 900_000 }),
    signInLimiter: new RateLimiter({ perKey: opts.signIn.perIp, global: Infinity, windowMs: opts.signIn.windowMs }),
    submissionLimiter: new RateLimiter({
      perKey: opts.submissions.perIp,
      global: opts.submissions.global,
      windowMs: opts.submissions.windowMs,
    }),
    permissions,
    permissionKeys: permissions.map((p) => p.key),
    siteUrl: options.siteUrl,
    hooks: hookRunner(options.hooks ?? {}, site, log, options.hookTimeoutMs),
  };
  const store = contentStore(site, db);
  const blocks = blockStore(ctx);
  const previews = previewStore(ctx, store, blocks);

  const app = express();
  app.set('trust proxy', opts.trustProxy);
  // never trusted by default (anyone can send them), but a proxy nobody declared is worth saying once
  if (!opts.trustProxy) {
    let said = false;
    app.use((req, _res, next) => {
      if (!said && FORWARDED.some((h) => req.headers[h] !== undefined)) {
        said = true;
        log.warn(
          'A request came through a proxy (forwarded headers), but TRUST_PROXY is not set: the headers are ignored, ' +
            'every visitor counts as one address in the limits and the activity log. If this server is behind a ' +
            'reverse proxy or a load balancer, set TRUST_PROXY to the number of proxies in front (usually 1).',
        );
      }
      next();
    });
  }
  // the API only returns JSON and files: nothing may load from its responses or frame them
  // (served media set their own CSP, see security/uploads.ts)
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      frameguard: { action: 'deny' },
    }),
  );
  // the site's scripts may call what is public, without cookies; the back office's routes give no
  // other origin a permission (DECISIONS.md D28)
  app.use(
    [
      '/api/public',
      '/api/custom',
      '/api/health',
      '/assets',
      ...(ctx.storage.serve ? [ctx.storage.serve.mountPath] : []),
    ],
    cors({ origin: opts.corsOrigins }),
  );
  // page documents edited in the back office can be large; everything else (forms, sign-in) is small
  app.use('/api/admin', express.json({ limit: '10mb' }));
  app.use(express.json({ limit: '100kb' }));
  if (ctx.storage.serve) app.use(ctx.storage.serve.mountPath, ctx.storage.serve.handler);

  // what a platform's probe reads (D84): 503 when the database, or the process serving the
  // modules, doesn't answer; the versions say what is deployed
  app.get('/api/health', async (_req, res) => {
    const dbOk = await db.q('SELECT 1').then(
      () => true,
      () => false,
    );
    const modules = options.upstream ? await upstreamReady(options.upstream) : undefined;
    const ok = dbOk && modules !== false;
    res.status(ok ? 200 : 503).json({
      ok,
      db: dbOk,
      ...(modules === undefined ? {} : { modules }),
      ...(options.version ? { version: options.version } : {}),
    });
  });
  // the sign-in page's look when the page did not bring it (development: Vite serves the page)
  app.get('/api/auth/brand', (_req, res) => void res.json(identity.look));
  app.use('/api/auth', authRoutes(ctx));
  app.use('/api/public', publicRoutes(ctx, store, blocks, previews));
  app.use('/api/public', publicCustomPageRoutes(ctx, blocks, previews));
  app.use('/api/public', publicSubmissionRoutes(ctx, blocks));
  app.use('/api/public', publicPrivacyRoutes(ctx));

  const admin = express.Router();
  admin.use(authenticate(ctx));
  admin.use(previewRoutes(ctx, previews));
  admin.use(binRoutes(ctx, store));
  admin.use(linkRoutes(ctx, store));
  admin.use(contentRoutes(ctx, store, blocks, options.externalCollections, options.upstream));
  admin.use(dashboardRoutes(ctx, store));
  admin.use(translationRoutes(ctx, store));
  admin.use(mediaRoutes(ctx));
  admin.use(adminSubmissionRoutes(ctx));
  admin.use(adminPrivacyRoutes(ctx));
  admin.use(customPageRoutes(ctx, store, blocks));
  admin.use(teamRoutes(ctx));
  app.use('/api/admin', admin);
  if (options.routes) {
    const custom = express.Router();
    options.routes(custom, {
      site,
      db,
      log,
      signedIn: authenticate(ctx),
      need: (permission) => need(ctx, permission),
    });
    app.use('/api/custom', custom);
  }
  // an unknown address of the API answers in JSON; on another Node stack (Nest), that stack does it
  if (!options.externalCollections || options.upstream) app.use('/api', () => fail(404, 'not_found'));
  if (options.admin)
    app.use('/admin', adminRoutes(options.admin, options.siteUrl, options.adminFrameAncestors, identity));
  // the project's own files, like the logo the wizard saved (D108); never listed, an hour in caches
  if (options.assets)
    app.use(
      '/assets',
      express.static(options.assets.dir, {
        index: false,
        dotfiles: 'ignore',
        maxAge: '1h',
        fallthrough: false,
        // a file opened on its own (an SVG logo) runs nothing on this address
        setHeaders: (res) =>
          res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox"),
      }),
    );

  app.use(errorHandler(ctx));

  return {
    app,
    db,
    engine: {
      checkSession: (req) => checkSession(ctx, req),
      checkPermission: (req, permission) => void (can(req.admin, permission) || fail(403, 'forbidden')),
      collections: collectionActions(ctx, store),
      errorHandler: errorHandler(ctx),
    },
    async migrate() {
      const applied = await migrate(db, MIGRATIONS);
      await ensureRoles(db, ctx.permissionKeys, site.defaultLocale, (m) => log.log(m), notForEditors(site));
      if (applied.includes(ADDRESS_CHECK)) await reportStored(site, db, log);
      return applied;
    },
    async seed(input = {}) {
      let admin = false;
      if (input.admin && !(await db.one('SELECT id FROM admins LIMIT 1'))) {
        const problem = passwordProblem(input.admin.password, input.admin);
        if (problem) throw new Error(`The first administrator password is refused. ${t(problem, 'en')}`);
        await db.q('INSERT INTO admins (email, name, password_hash, role) VALUES ($1, $2, $3, $4)', [
          input.admin.email.trim().toLowerCase(),
          input.admin.name ?? '',
          await bcrypt.hash(input.admin.password, 10),
          SUPERADMIN,
        ]);
        admin = true;
      }
      let entries = 0;
      for (const def of site.collections) {
        if (!def.defaults.length || (await db.one('SELECT id FROM entries WHERE collection = $1 LIMIT 1', [def.name])))
          continue;
        for (const [i, raw] of def.defaults.entries()) {
          const data = store.prepare(def.fields, withDefaults({}, raw));
          const slug = store.entrySlug(def, data);
          if (slug !== null) data.slug = slug;
          const row = await db.one<{ id: number }>(
            'INSERT INTO entries (collection, slug, data, sort, published, published_at) VALUES ($1, $2, $3, $4, true, now()) RETURNING id',
            [def.name, slug, JSON.stringify(data), i + 1],
          );
          if (slug === '')
            await db.q(
              "UPDATE entries SET slug = id::text, data = data || jsonb_build_object('slug', id::text) WHERE id = $1",
              [row!.id],
            );
          entries++;
        }
      }
      return { admin, entries };
    },
    purge: (now) => purge(db, site, now),
    async flush() {
      await Promise.all([...background]);
      await ctx.hooks.flush();
      await audit.flush();
    },
    async close() {
      await Promise.all([...background]);
      await ctx.hooks.flush();
      await audit.flush();
      await db.close();
    },
  };
}

export { configFromEnv } from './env.js';
export {
  composeHooks,
  composeRoutes,
  defineHooks,
  defineRoutes,
  defineSlot,
  HookError,
  type ModuleSlot,
  type CustomRoutes,
  type CustomRoutesContext,
  type HookArgs,
  type HookName,
  type Hooks,
} from './hooks.js';
export { checkSecret, parseTrustProxy, type ApiOptions, type Logger } from './config.js';
export type { AdminOptions } from './admin.js';
export type { CollectionActions } from './collections.js';
export type { DocState, DocStatus } from './drafts.js';
export { UPSTREAM_HEADERS, upstreamReady, type Upstream } from './forward.js';
export { t as translate, type MessageKey } from './messages.js';
export { Db } from './db.js';
export { smtpMailer, type Mailer, type MailMessage, type SmtpConfig } from './mail.js';
export { MIGRATIONS, type Migration } from './migrations.js';
export type { PurgeResult } from './purge.js';
export { localDiskStorage, type StorageAdapter } from './storage.js';
export { sitePermissions, SUPERADMIN, type Permission, type SessionUser } from './security/rbac.js';

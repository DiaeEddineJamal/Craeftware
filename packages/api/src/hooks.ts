/*
 * A client's own logic, without touching the engine (BRIEF §2.2, DECISIONS.md D40): hooks around
 * saves, and the client's own API routes under /api/custom/. Both live in the client project's
 * `custom/` folder and are passed to createApi. See docs/hooks.md.
 *
 * - A `before…` hook may return changed data, or refuse with a HookError whose message is given in
 *   the site's languages. Anything else it throws, or a time-out, also refuses the save (with a
 *   logged reference): a broken check never lets data through.
 * - An `after…` hook runs once the data is stored, after the answer is sent. A failure or a
 *   time-out is logged with a reference and never undoes the save.
 */
import crypto from 'node:crypto';
import type { NextFunction, Request, Response, Router } from 'express';
import { labelText, type Label, type Site } from '@frescokit/schema';
import type { Logger } from './config.js';
import type { Db } from './db.js';
import type { SessionUser } from './security/rbac.js';

type Data = Record<string, any>;
type Base = { site: Site; log: Logger };
/** Who saves: the signed-in user, or null for a visitor's form. */
type By = { user: SessionUser | null };

export type HookArgs = {
  'entry.beforeSave': Base & By & { collection: string; id: number | null; data: Data; published: boolean };
  'entry.afterSave': Base & By & { collection: string; id: number; data: Data; published: boolean; created: boolean };
  /** An entry about to go online: created published, or switched from draft to published. */
  'entry.beforePublish': Base & By & { collection: string; id: number | null; data: Data };
  'entry.afterDelete': Base & By & { collection: string; id: number; data: Data };
  'page.beforeSave': Base & By & { page: string; data: Data; seo: Data };
  'page.afterSave': Base & By & { page: string; data: Data; seo: Data };
  'settings.beforeSave': Base & By & { key: string; data: Data };
  'settings.afterSave': Base & By & { key: string; data: Data };
  /** `type` is the form's type, or `form` for a form block placed with the page builder. */
  'submission.beforeSave': Base & By & { type: string; data: Data; locale: string };
  'submission.afterSave': Base & By & { type: string; id: number; ref: string; data: Data; locale: string };
  /** A page built with the page builder about to go online. */
  'customPage.beforePublish': Base & By & { id: number; title: string; route: string; locale: string; doc: Data };
  'customPage.afterDelete': Base & By & { id: number; title: string; route: string; locale: string };
};
export type HookName = keyof HookArgs;

/** What a hook may return: `before…Save` hooks the data to store (nothing keeps it as it is). */
export type HookResult<K extends HookName> = K extends `${string}.beforeSave` ? Data | void : void;
export type Hooks = { [K in HookName]?: (args: HookArgs[K]) => HookResult<K> | Promise<HookResult<K>> };

/** Typed identity: `export default defineHooks({ 'entry.beforeSave': … })`. */
export const defineHooks = (hooks: Hooks): Hooks => hooks;

/** Refuse a save from a `before…` hook. The message is shown as it is, in the reader's language. */
export class HookError extends Error {
  constructor(
    readonly label: Label,
    /** The field to point at, when the refusal is about one. */
    readonly field?: string,
    readonly status = 400,
  ) {
    super(labelText(label, 'en'));
  }
}

/** The text of a HookError for one language (the site's default when it lacks that one). */
export const hookMessage = (e: HookError, locale: string, fallback: string) => labelText(e.label, locale, fallback);

/** Everything a client route gets besides Express's router. */
export type CustomRoutesContext = {
  site: Site;
  db: Db;
  log: Logger;
  /** Only signed-in back-office users go further; `req.admin` is then their session. */
  signedIn: (req: Request, res: Response, next: NextFunction) => void;
  /** Only users with this permission (a site permission key, e.g. `submissions`) go further. Put after `signedIn`. */
  need: (permission: string) => (req: Request, res: Response, next: NextFunction) => void;
};
/** `custom/routes.ts`: the client's own endpoints, mounted under /api/custom/. */
export type CustomRoutes = (router: Router, ctx: CustomRoutesContext) => void;
export const defineRoutes = (routes: CustomRoutes): CustomRoutes => routes;

/** A before hook that broke or timed out: the save is refused, the details stay in the log. */
export class HookFailure extends Error {
  constructor(readonly ref: string) {
    super(`hook failed (ref ${ref})`);
  }
}

export type HookRunner = {
  /** Run a `before…` hook: its data (or the data given), a HookError to send, or a HookFailure. */
  before<K extends HookName>(name: K, args: Omit<HookArgs[K], 'site' | 'log'>): Promise<Data | undefined>;
  /** Start an `after…` hook without waiting for it. */
  after<K extends HookName>(name: K, args: Omit<HookArgs[K], 'site' | 'log'>): void;
  has(name: HookName): boolean;
  /** Wait for the `after…` hooks still running. */
  flush(): Promise<void>;
};

const ref = () => crypto.randomBytes(4).toString('hex');

function withTimeout<T>(p: Promise<T>, ms: number, name: string): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    p,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${name} took more than ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export function hookRunner(hooks: Hooks, site: Site, log: Logger, timeoutMs = 5000): HookRunner {
  const pending = new Set<Promise<void>>();
  const call = (name: HookName, args: object) =>
    withTimeout(
      Promise.resolve().then(() => (hooks[name] as any)({ ...args, site, log })),
      timeoutMs,
      name,
    );

  return {
    has: (name) => typeof hooks[name] === 'function',
    async before(name, args) {
      if (typeof hooks[name] !== 'function') return (args as { data?: Data }).data;
      try {
        const out = await call(name, args);
        return out && typeof out === 'object' ? out : (args as { data?: Data }).data;
      } catch (e) {
        if (e instanceof HookError) throw e;
        const r = ref();
        log.error(`[hook ${r}] ${name} failed:`, e);
        throw new HookFailure(r);
      }
    },
    after(name, args) {
      if (typeof hooks[name] !== 'function') return;
      const p: Promise<void> = call(name, args)
        .then(() => undefined)
        .catch((e) => log.error(`[hook ${ref()}] ${name} failed (the save stands):`, e))
        .finally(() => pending.delete(p));
      pending.add(p);
    },
    async flush() {
      while (pending.size) await Promise.all([...pending]);
    },
  };
}

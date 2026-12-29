/*
 * Module requests passed to another process (a Spring Boot project's modules, DECISIONS.md D72).
 *
 * The engine has already checked the session; it sends the request on to the upstream with the
 * signed-in user, the language for messages and the client's address in headers, and a shared
 * secret the upstream checks, so the upstream trusts nothing else (it listens on localhost only).
 * Rich text is sanitised and unsafe addresses are refused here, by the engine's own rules, before it
 * leaves. The upstream answers
 * errors with a catalogue key (`{ key, params?, ...extra }`), which the engine translates, or with
 * a ready message (`{ error }`, a client's refusal), which it passes on.
 */
import { addressProblems } from '@craeftware/schema';
import type { Request, Response } from 'express';
import { body, messageLocale, param, sendError, type Ctx } from './http.js';
import type { MessageKey } from './messages.js';
import { refuse } from './security/addresses.js';
import { clientIp } from './security/audit.js';
import { cleanContent } from './security/sanitize.js';

export type Upstream = { url: string; secret: string };

/** The headers the upstream reads (the Java side has the same names). */
export const UPSTREAM_HEADERS = {
  secret: 'x-craeftware-secret',
  user: 'x-craeftware-user',
  lang: 'x-craeftware-lang',
  ip: 'x-craeftware-ip',
} as const;

const BODYLESS = new Set(['GET', 'HEAD', 'DELETE']);

/** Whether the upstream answers its readiness check (for /api/health), within two seconds. */
export async function upstreamReady(upstream: Upstream): Promise<boolean> {
  try {
    const r = await fetch(`${upstream.url.replace(/\/+$/, '')}/internal/ready`, {
      headers: { [UPSTREAM_HEADERS.secret]: upstream.secret },
      signal: AbortSignal.timeout(2000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export function forwarder(ctx: Ctx, upstream: Upstream) {
  const base = upstream.url.replace(/\/+$/, '');
  return async (req: Request, res: Response) => {
    const user = req.admin!;
    refuse(ctx.site, req, addressProblems(ctx.site.collection(param(req, 'name'))?.fields ?? [], body(req)));
    const headers: Record<string, string> = {
      [UPSTREAM_HEADERS.secret]: upstream.secret,
      [UPSTREAM_HEADERS.user]: Buffer.from(
        JSON.stringify({
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          permissions: user.permissions,
        }),
      ).toString('base64url'),
      [UPSTREAM_HEADERS.lang]: messageLocale(ctx.site, req),
      [UPSTREAM_HEADERS.ip]: clientIp(req),
      'user-agent': String(req.headers['user-agent'] ?? '').slice(0, 300),
      accept: 'application/json',
    };
    let reply: globalThis.Response;
    try {
      reply = await fetch(base + req.originalUrl, {
        method: req.method,
        headers: BODYLESS.has(req.method) ? headers : { ...headers, 'content-type': 'application/json' },
        body: BODYLESS.has(req.method) ? undefined : JSON.stringify(cleanContent(body(req))),
        redirect: 'manual',
      });
    } catch (e) {
      ctx.log.error(`[upstream] ${req.method} ${req.originalUrl}:`, (e as Error)?.message ?? e);
      return sendError(ctx, req, res, 502, 'module_unavailable');
    }
    const text = await reply.text();
    let out: any;
    try {
      out = text ? JSON.parse(text) : {};
    } catch {
      ctx.log.error(`[upstream] ${req.method} ${req.originalUrl}: not JSON (${reply.status})`);
      return sendError(ctx, req, res, 502, 'module_unavailable');
    }
    if (reply.status >= 400 && out && typeof out.key === 'string' && !('error' in out)) {
      const { key, params, ...extra } = out;
      return sendError(ctx, req, res, reply.status, key as MessageKey, params, extra);
    }
    res.status(reply.status).json(out);
  };
}

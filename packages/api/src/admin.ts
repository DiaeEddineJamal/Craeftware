/*
 * Serves the back office (`@craeftware/admin`, static files) at /admin, on the API's own address
 * (DECISIONS.md D27). Same address means the session cookie works (D28) and the back office reaches
 * the API at /api without CORS.
 */
import path from 'node:path';
import fs from 'node:fs';
import express, { Router, type Response } from 'express';
import { brandHead, type Identity } from './brand.js';

export type AdminOptions = {
  /** The back office's built files (`dist/` of `@craeftware/admin`). */
  dir: string;
};

/**
 * The back office's CSP. Scripts only from this address. Styles also allow inline <style>
 * elements, which some UI libraries inject at run time (a much smaller risk than inline scripts).
 * The client's site may be framed for the live preview.
 */
function csp(siteUrl: string | undefined, frameAncestors: string[] = []): string {
  const site = siteUrl ? new URL(siteUrl).origin : '';
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    // TODO(craeftware): add the storage's address when media are served from S3 / R2.
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self'",
    `frame-src ${site || "'none'"}`,
    frameAncestors.length ? `frame-ancestors ${frameAncestors.join(' ')}` : "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

/** Origins that may show the back office in a frame: only addresses on this machine (D110). */
export const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

export function adminRoutes(
  o: AdminOptions,
  siteUrl: string | undefined,
  frameAncestors: string[] = [],
  identity?: Identity,
): Router {
  const r = Router();
  // the platform on this machine may show a project it runs (D110); anything else never frames it
  const framers = frameAncestors.filter((x) => LOCAL_ORIGIN.test(x));
  const policy = csp(siteUrl, framers);
  const dir = path.resolve(o.dir);
  const index = path.join(dir, 'index.html');

  r.use((_req, res, next) => {
    res.setHeader('Content-Security-Policy', policy);
    // X-Frame-Options cannot name an origin: it goes (helmet's too) when the policy allows a local framer
    if (framers.length) res.removeHeader('X-Frame-Options');
    else res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  // file names under assets/ carry a content hash: they never change
  r.use(
    '/assets',
    express.static(path.join(dir, 'assets'), { immutable: true, maxAge: '365d', index: false, fallthrough: false }),
  );
  r.use(express.static(dir, { index: false, maxAge: 0 }));

  // the page leaves here already wearing the client's identity: no flash of another colour, font or name
  const head = identity ? brandHead(identity) : undefined;
  let page: { stamp: number; html: string } | undefined;
  const sendIndex = (res: Response) => {
    const stamp = fs.statSync(index).mtimeMs;
    if (page?.stamp !== stamp) {
      const html = fs.readFileSync(index, 'utf8');
      page = { stamp, html: head ? head(html) : html };
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(page.html);
  };
  // every screen address loads the app, which routes in the browser; a missing file stays a 404
  // so a broken deploy never serves HTML as a script
  r.get(/.*/, (req, res, next) => (path.extname(req.path) ? next() : sendIndex(res)));
  return r;
}

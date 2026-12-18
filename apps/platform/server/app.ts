/*
 * The platform's local server (DECISIONS.md D44): the UI's JSON API, on 127.0.0.1 only. It can
 * run npm and git and write files, so every request must:
 * - name this machine as its host, and come from no other site (Host and Origin checked: no other
 *   page in the browser, and no DNS rebinding, can reach it);
 * - carry this launch's token (given once in the address printed at start, then an httpOnly cookie).
 * It only touches the projects in its list, and never writes in their core (later routes).
 */
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { checkSiteOptions, create, frescokitVersion, FRONTENDS, projectName, type SiteOptions } from '@frescokit/cli';
import { createJobs, run } from './jobs.js';
import { describeSite, hookNames } from './describe.js';
import type { Home } from './home.js';
import { isProject, projectId, summarize } from './projects.js';

export const COOKIE = 'fk_platform';
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export type PlatformOptions = { home: Home; token: string; uiDir?: string };

/** An error the UI shows: a code it translates, and a status. */
export class PlatformError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

const cookie = (req: Request, name: string) =>
  (req.headers.cookie ?? '')
    .split(';')
    .map((c) => c.trim().split('='))
    .find(([k]) => k === name)?.[1] ?? '';

const fail404 = (): never => {
  throw new PlatformError(404, 'job_unknown');
};

export function createPlatform({ home, token, uiDir }: PlatformOptions) {
  const app = express();
  const jobs = createJobs();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (!LOCAL_HOST.test(req.headers.host ?? '') || (origin && !LOCAL_ORIGIN.test(origin)))
      return res.status(403).json({ error: 'not_local' });
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // the address printed at start: trade the token for a cookie, then drop it from the address
  app.get('/', (req, res, next) => {
    if (req.query.token !== token) return next();
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`);
    res.redirect('/');
  });

  const api = express.Router();
  api.use((req, res, next) => {
    const bearer = req.headers.authorization?.replace(/^Bearer /, '');
    if (cookie(req, COOKIE) !== token && bearer !== token) return res.status(401).json({ error: 'no_session' });
    next();
  });
  api.use(express.json({ limit: '2mb' }));

  const entry = (id: string) => {
    const e = home.read().projects.find((p) => projectId(p.path) === id);
    if (!e) throw new PlatformError(404, 'project_unknown');
    return e;
  };

  api.get('/session', (_req, res) => {
    res.json({ frescokit: frescokitVersion(), projectsDir: home.read().projectsDir });
  });
  api.put('/settings', (req, res) => {
    const dir = String(req.body?.projectsDir ?? '').trim();
    if (!dir || !path.isAbsolute(dir)) throw new PlatformError(400, 'folder_absolute');
    res.json({ projectsDir: home.update((d) => void (d.projectsDir = path.resolve(dir))).projectsDir });
  });

  api.get('/projects', async (_req, res) => {
    res.json(await Promise.all(home.read().projects.map(summarize)));
  });
  /** Add a project FrescoKit made, by its folder (a colleague's clone…). */
  api.post('/projects', async (req, res) => {
    const p = path.resolve(String(req.body?.path ?? ''));
    if (!req.body?.path || !isProject(p)) throw new PlatformError(400, 'not_a_project');
    home.update((d) => {
      if (!d.projects.some((x) => projectId(x.path) === projectId(p))) d.projects.push({ path: p });
    });
    res.json(await summarize({ path: p }));
  });
  /** Take a project off the list; its folder stays as it is. */
  api.delete('/projects/:id', (req, res) => {
    entry(req.params.id!);
    home.update((d) => void (d.projects = d.projects.filter((x) => projectId(x.path) !== req.params.id)));
    res.json({ ok: true });
  });
  api.get('/projects/:id', async (req, res) => {
    const e = entry(req.params.id!);
    const summary = await summarize(e);
    res.json({
      ...summary,
      site: summary.found ? describeSite(summary.path) : null,
      hooks: summary.found ? hookNames(summary.path) : [],
      canvas: e.canvas ?? {},
    });
  });
  /** The project's production address (for its health) and its canvas layout. */
  api.patch('/projects/:id', (req, res) => {
    const e = entry(req.params.id!);
    const b = req.body ?? {};
    if (b.url !== undefined && b.url !== '' && !/^https?:\/\/[^\s]+$/.test(String(b.url)))
      throw new PlatformError(400, 'url_invalid');
    home.update((d) => {
      const x = d.projects.find((p) => p.path === e.path)!;
      if (b.url !== undefined) x.url = String(b.url) || undefined;
      if (b.canvas && typeof b.canvas === 'object') x.canvas = b.canvas;
    });
    res.json({ ok: true });
  });

  /**
   * A new client from the wizard (PLAN-phase-5 §3): generated in the projects folder, added to the
   * list, then optionally installed. Answers with a job to follow.
   */
  api.post('/projects/new', (req, res) => {
    const site = req.body?.site as SiteOptions;
    const frontend = String(req.body?.frontend ?? 'by-hand');
    const problems = site ? checkSiteOptions(site) : ['site is required'];
    if (!(FRONTENDS as readonly string[]).includes(frontend)) problems.push('frontend');
    if (problems.length) throw new PlatformError(400, 'site_invalid', { problems });
    const folder = path.join(home.read().projectsDir, projectName(site.name));
    if (fs.existsSync(folder) && fs.readdirSync(folder).length)
      throw new PlatformError(400, 'folder_exists', { folder });
    const install = req.body?.install !== false;
    const job = jobs.start('create', async (log) => {
      log(`Creating ${folder}`);
      const { root } = await create(folder, {
        site,
        stacks: { backend: 'express', frontend: frontend as (typeof FRONTENDS)[number] },
      });
      home.update((d) => void d.projects.push({ path: root }));
      log('Project created, core fingerprinted, git initialised.');
      if (install) await run('npm install --no-audit --no-fund', root, log);
      return { id: projectId(root), path: root };
    });
    res.json({ job: job.id, folder });
  });
  api.get('/jobs/:id/events', (req, res) => {
    const job = jobs.get(req.params.id!) ?? fail404();
    jobs.stream(job, req, res);
  });

  app.use('/api', api);

  if (uiDir && fs.existsSync(path.join(uiDir, 'index.html'))) {
    app.use(express.static(uiDir, { index: false }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(uiDir, 'index.html')));
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof PlatformError) return res.status(err.status).json({ error: err.code, ...err.details });
    console.error(err);
    res.status(500).json({ error: 'server_error', detail: String(err?.message ?? err) });
  });
  return Object.assign(app, { jobs });
}

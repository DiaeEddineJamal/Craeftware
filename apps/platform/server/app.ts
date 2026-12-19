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
import {
  applyUpgrade,
  BACKENDS,
  checkSiteOptions,
  CliError,
  create,
  frescokitVersion,
  FRONTENDS,
  generate,
  REPO,
  planUpgrade,
  projectName,
  type SiteOptions,
} from '@frescokit/cli';
import { AiError, createAi, type CliName } from './ai.js';
import { upgradeHistory } from './history.js';
import { FileError, listFiles, readFile, writeFile } from './files.js';
import { addShared, listModules, listShared, ModuleProblem, promote, removeModule, saveModule } from './modules.js';
import { createJobs, run } from './jobs.js';
import { spawn } from 'node:child_process';
import { describeSite, hookNames } from './describe.js';
import { zipProject } from './export.js';
import type { Home } from './home.js';
import { isProject, projectId, summarize } from './projects.js';

export const COOKIE = 'fk_platform';
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export type PlatformOptions = {
  home: Home;
  token: string;
  uiDir?: string;
  /** FrescoKit's shared modules (D55). Default: this checkout's modules/ folder. */
  libraryDir?: string;
  /** The environment the AI CLIs are looked up and run with (tests put fake ones first on PATH, D69). */
  aiEnv?: NodeJS.ProcessEnv;
};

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

export function createPlatform({
  home,
  token,
  uiDir,
  libraryDir = path.join(REPO, 'modules'),
  aiEnv,
}: PlatformOptions) {
  const app = express();
  const jobs = createJobs();
  const ai = createAi(aiEnv);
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

  /** The code tab: the tree, a file, saving one the client may change (files.ts). */
  const projectRoot = (id: string) => {
    const root = path.resolve(entry(id).path);
    if (!isProject(root)) throw new PlatformError(404, 'project_missing');
    return root;
  };
  api.get('/projects/:id/files', (req, res) => {
    res.json(listFiles(projectRoot(req.params.id!)));
  });
  api.get('/projects/:id/file', (req, res) => {
    res.json(readFile(projectRoot(req.params.id!), String(req.query.path ?? '')));
  });
  api.put('/projects/:id/file', (req, res) => {
    if (typeof req.body?.content !== 'string') throw new PlatformError(400, 'bad_request');
    res.json(writeFile(projectRoot(req.params.id!), String(req.body?.path ?? ''), req.body.content));
  });
  /** The whole project as a .zip (D101): what builds it, without node_modules, builds, git or .env. */
  api.get('/projects/:id/export', (req, res) => {
    const root = projectRoot(req.params.id!);
    const name = path.basename(root);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(name)}.zip"`);
    res.send(zipProject(root, name));
  });
  /** "Open in VS Code" (BRIEF §4.1): the `code` command, if it is installed. */
  api.post('/projects/:id/open', (req, res) => {
    const root = projectRoot(req.params.id!);
    const child = spawn('code', [root], { shell: process.platform === 'win32', detached: true, stdio: 'ignore' });
    let answered = false;
    const answer = (ok: boolean) => {
      if (answered) return;
      answered = true;
      if (ok) res.json({ ok: true });
      else res.status(400).json({ error: 'vscode_missing' });
    };
    child.on('error', () => answer(false));
    child.on('exit', (code) => answer(code === 0));
    // VS Code's launcher returns quickly; a still-running one is fine too
    setTimeout(() => answer(true), 3000).unref();
    child.unref();
  });

  /**
   * The upgrades view (BRIEF §2.3, §4.1): what this FrescoKit would change in the project's core,
   * with the diff and the upgrade notes; applying it as a job (upgrade, install, build, check); and
   * the project's past upgrades, from git.
   */
  api.get('/projects/:id/upgrade', async (req, res) => {
    const root = projectRoot(req.params.id!);
    try {
      res.json(await planUpgrade(root));
    } catch (e) {
      // the core was changed locally: the upgrade would lose it
      if (e instanceof CliError) throw new PlatformError(409, 'core_changed', { detail: e.message });
      throw e;
    }
  });
  api.post('/projects/:id/upgrade', (req, res) => {
    const root = projectRoot(req.params.id!);
    const install = req.body?.install !== false;
    const job = jobs.start('upgrade', async (log) => {
      log(`Upgrading ${root}`);
      const plan = await applyUpgrade(root);
      log(`FrescoKit ${plan.from} -> ${plan.to}: ${plan.changes.length} file(s) changed.`);
      if (install) {
        await run('npm install --no-audit --no-fund', root, log);
        await run('npm run build', root, log);
      }
      await run('node core/check.mjs', root, log);
      return { from: plan.from, to: plan.to, changes: plan.changes.length };
    });
    res.json({ job: job.id });
  });
  api.get('/projects/:id/history', (req, res) => {
    res.json(upgradeHistory(projectRoot(req.params.id!)));
  });

  /**
   * The module builder (BRIEF §2.4, D51–D56): a project's modules, saving and removing one, its
   * code slot; FrescoKit's shared modules, promoting one and adding one to a project.
   */
  /** The site's own collections (not its modules'), when the project can be read. */
  const siteCollections = (root: string) => {
    const d = describeSite(root);
    return d.ok ? d.site.collections.filter((c) => !c.module).map((c) => c.name) : undefined;
  };
  api.get('/projects/:id/modules', (req, res) => {
    res.json(listModules(projectRoot(req.params.id!)));
  });
  /* ---------- optional AI (BRIEF §6, D65–D69) */
  api.get('/ai', async (req, res) => {
    res.json(await ai.detect(req.query.refresh === '1'));
  });
  api.post('/projects/:id/ai', async (req, res) => {
    const root = projectRoot(req.params.id!);
    const cli = String(req.body?.cli ?? '');
    const prompt = String(req.body?.prompt ?? '');
    await ai.check(root, cli, prompt);
    // searching the web is a choice per request, and only Claude Code is given it (D104)
    const web = req.body?.web === true;
    const job = jobs.start('ai', (log) => ai.run(root, cli as CliName, prompt, log, { web }));
    res.json({ job: job.id });
  });
  api.post('/projects/:id/ai/:run/cancel', (req, res) => {
    projectRoot(req.params.id!);
    ai.cancel(req.params.run!);
    res.json({ ok: true });
  });
  api.post('/projects/:id/ai/:run/apply', (req, res) => {
    const files = Array.isArray(req.body?.files) ? req.body.files.map(String) : [];
    res.json(ai.apply(projectRoot(req.params.id!), req.params.run!, files));
  });
  api.delete('/projects/:id/ai/:run', (req, res) => {
    projectRoot(req.params.id!);
    ai.discard(req.params.run!);
    res.json({ ok: true });
  });

  // a Nest or Spring Boot project's modules are generated from their specs after every change (D63, D78)
  api.put('/projects/:id/modules/:name', async (req, res) => {
    const root = projectRoot(req.params.id!);
    const spec = { ...(req.body?.spec ?? {}), name: req.params.name };
    const saved = saveModule(root, spec, { slot: req.body?.slot === true, siteCollections: siteCollections(root) });
    await generate(root);
    res.json(saved);
  });
  api.delete('/projects/:id/modules/:name', async (req, res) => {
    const root = projectRoot(req.params.id!);
    const removed = removeModule(root, req.params.name!);
    // a removed module's service on Nest or Spring Boot is deleted, or set aside when it was changed (D80)
    const { retired } = await generate(root);
    res.json({ ...removed, retired });
  });
  api.post('/projects/:id/modules/:name/promote', (req, res) => {
    res.json(promote(projectRoot(req.params.id!), req.params.name!, libraryDir));
  });
  api.get('/library', (_req, res) => {
    res.json(listShared(libraryDir));
  });
  api.post('/projects/:id/modules/from-library', async (req, res) => {
    const root = projectRoot(req.params.id!);
    const added = addShared(root, String(req.body?.name ?? ''), libraryDir, siteCollections(root));
    await generate(root);
    res.json(added);
  });

  /**
   * A new client from the wizard (PLAN-phase-5 §3): generated in the projects folder, added to the
   * list, then optionally installed. Answers with a job to follow.
   */
  api.post('/projects/new', (req, res) => {
    const site = req.body?.site as SiteOptions;
    const frontend = String(req.body?.frontend ?? 'by-hand');
    const backend = String(req.body?.backend ?? 'express');
    const problems = site ? checkSiteOptions(site) : ['site is required'];
    if (!(FRONTENDS as readonly string[]).includes(frontend)) problems.push('frontend');
    if (!(BACKENDS as readonly string[]).includes(backend)) problems.push('backend');
    if (problems.length) throw new PlatformError(400, 'site_invalid', { problems });
    const folder = path.join(home.read().projectsDir, projectName(site.name));
    if (fs.existsSync(folder) && fs.readdirSync(folder).length)
      throw new PlatformError(400, 'folder_exists', { folder });
    const install = req.body?.install !== false;
    const job = jobs.start('create', async (log) => {
      log(`Creating ${folder}`);
      const { root } = await create(folder, {
        site,
        stacks: {
          backend: backend as (typeof BACKENDS)[number],
          frontend: frontend as (typeof FRONTENDS)[number],
        },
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
    if (err instanceof FileError || err instanceof AiError) return res.status(err.status).json({ error: err.code });
    if (err instanceof ModuleProblem)
      return res
        .status(err.status)
        .json({ error: err.code, ...(err.problems.length ? { problems: err.problems } : {}) });
    console.error(err);
    res.status(500).json({ error: 'server_error', detail: String(err?.message ?? err) });
  });
  return Object.assign(app, { jobs });
}

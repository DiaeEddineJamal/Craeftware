/*
 * What the dashboard shows about a project (PLAN-phase-5 §3): its Craeftware and package versions,
 * its stacks, git state, whether its core is intact, whether this Craeftware has newer packages,
 * and its production health. Only what is real (DECISIONS.md D47): "last deploy" waits for the
 * DevOps hand-off.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { checkModule, compareVersions, craeftwareVersion, readManifest, REPO, type Manifest } from '@craeftware/cli';
import { gitInfo, queue, type GitInfo } from './git-info.js';
import type { ProjectEntry } from './home.js';

export const projectId = (p: string) => crypto.createHash('sha1').update(path.resolve(p)).digest('hex').slice(0, 12);

export const isProject = (p: string) => fs.existsSync(path.join(p, 'core', 'manifest.json'));

export type Stacks = { backend: string; frontend: string };
export type ProjectSummary = {
  id: string;
  path: string;
  /** A Craeftware template project, or a project from scratch that only Forge works on (D126). */
  kind: 'template' | 'scratch';
  found: boolean;
  name: string;
  craeftware: string | null;
  packages: Record<string, string>;
  stacks: Stacks;
  installed: boolean;
  git: GitInfo | null;
  /** Git had not answered yet: `git` is what was last known, or null. */
  gitSlow?: true;
  core: { intact: boolean; problems: { file: string; problem: string }[] };
  /** Packages this Craeftware has in a newer version. */
  upgrade: { available: boolean; packages: Record<string, { from: string; to: string }> };
  health: {
    url: string;
    ok: boolean;
    status: number | null;
    /** What is deployed, from the project's health check (D84); null when it doesn't say. */
    version: { app?: string; craeftware?: string } | null;
  } | null;
};

/** This Craeftware's package versions, read from the checkout. */
export function currentVersions(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of ['schema', 'api', 'admin']) {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'packages', name, 'package.json'), 'utf8'));
    out[pkg.name] = pkg.version;
  }
  return out;
}

async function health(url: string): Promise<ProjectSummary['health']> {
  try {
    const r = await fetch(new URL('/api/health', url), { signal: AbortSignal.timeout(3000) });
    const body: any = await r.json().catch(() => null);
    const v = body?.version;
    const version =
      v && typeof v === 'object'
        ? {
            ...(typeof v.app === 'string' ? { app: v.app.slice(0, 40) } : {}),
            // `frescokit`: a site deployed before the name Craeftware (D218)
            ...(typeof (v.craeftware ?? v.frescokit) === 'string'
              ? { craeftware: (v.craeftware ?? v.frescokit).slice(0, 40) }
              : {}),
          }
        : null;
    return { url, ok: r.ok, status: r.status, version };
  } catch {
    return { url, ok: false, status: null, version: null };
  }
}

/** How long a summary waits for a project's git before it goes without. */
const GIT_WAIT = 3000;
const gitOf = async (root: string) => {
  const { git, slow } = await gitInfo(root, GIT_WAIT);
  return { git, ...(slow ? { gitSlow: true as const } : {}) };
};

/** A project whose folder is gone or cannot be read. */
const unreadable = (entry: ProjectEntry): ProjectSummary => {
  const root = path.resolve(entry.path);
  return {
    id: projectId(root),
    path: root,
    kind: entry.kind === 'scratch' ? 'scratch' : 'template',
    found: false,
    name: entry.name ?? path.basename(root),
    craeftware: null,
    packages: {},
    stacks: { backend: 'express', frontend: 'by-hand' },
    installed: false,
    git: null,
    core: { intact: false, problems: [] },
    upgrade: { available: false, packages: {} },
    health: null,
  };
};

/** Whether a package of the engine is installed in a project, under its name or the one it had (D218). */
export const engineInstalled = (root: string, name: string) =>
  ['@craeftware', '@frescokit'].some((s) => fs.existsSync(path.join(root, 'node_modules', s, name)));

export async function summarize(entry: ProjectEntry): Promise<ProjectSummary> {
  const root = path.resolve(entry.path);
  if (entry.kind === 'scratch') {
    // a project from scratch (D126): its folder and git, nothing of the template's
    const found = fs.existsSync(root) && fs.statSync(root).isDirectory();
    return {
      id: projectId(root),
      path: root,
      kind: 'scratch',
      found,
      name: entry.name ?? path.basename(root),
      craeftware: null,
      packages: {},
      stacks: { backend: 'express', frontend: 'by-hand' },
      installed: false,
      ...(found ? await gitOf(root) : { git: null }),
      core: { intact: true, problems: [] },
      upgrade: { available: false, packages: {} },
      health: null,
    };
  }
  const base = { id: projectId(root), path: root, kind: 'template' as const };
  if (!isProject(root)) return unreadable(entry);
  const manifest = readManifest(root) as Manifest & { stacks?: Stacks };
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const { checkCore } = await checkModule();
  const problems = checkCore(root);
  const current = currentVersions();
  const upgrades: ProjectSummary['upgrade']['packages'] = {};
  for (const [name, to] of Object.entries(current)) {
    const from = manifest.packages[name]?.version;
    if (!from || compareVersions(to, from) > 0) upgrades[name] = { from: from ?? '', to };
  }
  return {
    ...base,
    found: true,
    name: pkg.name,
    craeftware: manifest.craeftware,
    packages: Object.fromEntries(Object.entries(manifest.packages).map(([n, p]) => [n, p.version])),
    stacks: manifest.stacks ?? { backend: 'express', frontend: 'by-hand' },
    installed: engineInstalled(root, 'api'),
    ...(await gitOf(root)),
    core: { intact: !problems.length, problems },
    upgrade: {
      available: Object.keys(upgrades).length > 0 || compareVersions(craeftwareVersion(), manifest.craeftware) > 0,
      packages: upgrades,
    },
    health: entry.url ? await health(entry.url) : null,
  };
}

/**
 * Every project of the list, a few at a time: the server answers others between two of them. One that cannot
 * be read (a damaged package.json, a folder without rights) is shown as not found; the others stay.
 */
export async function summarizeAll(entries: ProjectEntry[]): Promise<ProjectSummary[]> {
  const turn = queue(4);
  return Promise.all(
    entries.map((entry) =>
      turn(async () => {
        await new Promise((r) => setImmediate(r));
        return summarize(entry).catch((e): ProjectSummary => {
          console.error(`${entry.path}:`, e);
          return unreadable(entry);
        });
      }),
    ),
  );
}

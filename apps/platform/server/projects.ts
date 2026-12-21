/*
 * What the dashboard shows about a project (PLAN-phase-5 §3): its FrescoKit and package versions,
 * its stacks, git state, whether its core is intact, whether this FrescoKit has newer packages,
 * and its production health. Only what is real (DECISIONS.md D47): "last deploy" waits for the
 * DevOps hand-off.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { checkModule, compareVersions, frescokitVersion, readManifest, REPO, type Manifest } from '@frescokit/cli';
import type { ProjectEntry } from './home.js';

export const projectId = (p: string) => crypto.createHash('sha1').update(path.resolve(p)).digest('hex').slice(0, 12);

export const isProject = (p: string) => fs.existsSync(path.join(p, 'core', 'manifest.json'));

export type Stacks = { backend: string; frontend: string };
export type ProjectSummary = {
  id: string;
  path: string;
  /** A FrescoKit template project, or a project from scratch that only Forge works on (D126). */
  kind: 'template' | 'scratch';
  found: boolean;
  name: string;
  frescokit: string | null;
  packages: Record<string, string>;
  stacks: Stacks;
  installed: boolean;
  git: { branch: string | null; changes: number; lastCommit: { date: string; subject: string } | null } | null;
  core: { intact: boolean; problems: { file: string; problem: string }[] };
  /** Packages this FrescoKit has in a newer version. */
  upgrade: { available: boolean; packages: Record<string, { from: string; to: string }> };
  health: {
    url: string;
    ok: boolean;
    status: number | null;
    /** What is deployed, from the project's health check (D84); null when it doesn't say. */
    version: { app?: string; frescokit?: string } | null;
  } | null;
};

/** This FrescoKit's package versions, read from the checkout. */
export function currentVersions(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of ['schema', 'api', 'admin']) {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'packages', name, 'package.json'), 'utf8'));
    out[pkg.name] = pkg.version;
  }
  return out;
}

function git(root: string) {
  const run = (...args: string[]) => {
    const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
  };
  if (run('rev-parse', '--is-inside-work-tree') !== 'true') return null;
  const last = run('log', '-1', '--format=%cI%x09%s');
  return {
    branch: run('rev-parse', '--abbrev-ref', 'HEAD'),
    changes: (run('status', '--porcelain') ?? '').split('\n').filter(Boolean).length,
    lastCommit: last ? { date: last.split('\t')[0]!, subject: last.split('\t').slice(1).join('\t') } : null,
  };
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
            ...(typeof v.frescokit === 'string' ? { frescokit: v.frescokit.slice(0, 40) } : {}),
          }
        : null;
    return { url, ok: r.ok, status: r.status, version };
  } catch {
    return { url, ok: false, status: null, version: null };
  }
}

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
      frescokit: null,
      packages: {},
      stacks: { backend: 'express', frontend: 'by-hand' },
      installed: false,
      git: found ? git(root) : null,
      core: { intact: true, problems: [] },
      upgrade: { available: false, packages: {} },
      health: null,
    };
  }
  const base = { id: projectId(root), path: root, kind: 'template' as const };
  if (!isProject(root))
    return {
      ...base,
      found: false,
      name: path.basename(root),
      frescokit: null,
      packages: {},
      stacks: { backend: 'express', frontend: 'by-hand' },
      installed: false,
      git: null,
      core: { intact: false, problems: [] },
      upgrade: { available: false, packages: {} },
      health: null,
    };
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
    frescokit: manifest.frescokit,
    packages: Object.fromEntries(Object.entries(manifest.packages).map(([n, p]) => [n, p.version])),
    stacks: manifest.stacks ?? { backend: 'express', frontend: 'by-hand' },
    installed: fs.existsSync(path.join(root, 'node_modules', '@frescokit', 'api')),
    git: git(root),
    core: { intact: !problems.length, problems },
    upgrade: {
      available: Object.keys(upgrades).length > 0 || compareVersions(frescokitVersion(), manifest.frescokit) > 0,
      packages: upgrades,
    },
    health: entry.url ? await health(entry.url) : null,
  };
}

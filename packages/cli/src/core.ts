/*
 * What Craeftware owns in a client project (DECISIONS.md D38, D39): `core/` (the vendored engine
 * packages, the server, the Dockerfile, the core check, the hooks guide) and three generated files
 * outside it (CLAUDE.md, the CI workflow, the pre-commit hook). core/ also carries the hand-off,
 * deploy.json and DEPLOY.md (D83). `create` and `upgrade` both write
 * them with `writeCore`, then fingerprint them in core/manifest.json.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deployGuide, deployManifest } from './deploy.js';

/** This Craeftware checkout: the CLI runs from it (`packages/cli`). */
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TEMPLATES = path.join(REPO, 'packages', 'cli', 'templates');
export const PACKAGES = ['@craeftware/schema', '@craeftware/api', '@craeftware/admin'] as const;

/** The CLI's version is the Craeftware version recorded in a project's manifest. */
export const craeftwareVersion = (): string =>
  JSON.parse(fs.readFileSync(path.join(REPO, 'packages', 'cli', 'package.json'), 'utf8')).version;

/**
 * The client's files a project starts with (custom/): created when missing, by create and by
 * upgrade (an older project gets what a newer Craeftware expects), never overwritten.
 */
export const CUSTOM_SCAFFOLD = ['custom/hooks.ts', 'custom/routes.ts', 'custom/modules/index.ts'] as const;

/** Files outside core/ that Craeftware generates and fingerprints. */
export const GENERATED = ['CLAUDE.md', '.github/workflows/craeftware.yml', '.githooks/pre-commit'] as const;

export const BACKENDS = ['express', 'nest', 'spring'] as const;
export type Stacks = { backend: (typeof BACKENDS)[number]; frontend: 'by-hand' | 'nextjs' | 'react' | 'html' };

export type Manifest = {
  craeftware: string;
  /** The project's stacks; the front end is the intended one, built by hand for now (D46). */
  stacks?: Stacks;
  /** Each engine package's version, and its file in core/vendor. */
  packages: Record<string, { version: string; file: string }>;
  /** Every core file, project-relative with `/`, and its fingerprint. */
  files: Record<string, string>;
};

export class CliError extends Error {}

const pkgDir = (name: string) => path.join(REPO, 'packages', name.split('/')[1]!);

/** The engine packages, built, packed as .tgz files into `dest`. */
export function packEngine(dest: string): Manifest['packages'] {
  for (const name of ['@craeftware/schema', '@craeftware/api'])
    if (!fs.existsSync(path.join(pkgDir(name), 'dist', 'index.js')))
      throw new CliError(`${name} is not built: run \`npm run build\` in Craeftware first.`);
  if (!fs.existsSync(path.join(pkgDir('@craeftware/admin'), 'dist', 'index.html')))
    console.warn('The back office is not built (`npm run build` in Craeftware): the project will have no /admin.');
  fs.mkdirSync(dest, { recursive: true });
  const ws = PACKAGES.map((p) => `--workspace ${p}`).join(' ');
  const out = execSync(`npm pack ${ws} --pack-destination "${dest}" --json --silent`, {
    cwd: REPO,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return readPackOutput(out);
}

/** `npm pack --json`'s output as the manifest's packages: npm 11 and before print a list, npm 12 an object keyed by name. */
export function readPackOutput(json: string): Manifest['packages'] {
  type Packed = { name: string; version: string; filename: string };
  const parsed = JSON.parse(json) as Packed[] | Record<string, Packed>;
  const packed = Array.isArray(parsed) ? parsed : Object.values(parsed);
  return Object.fromEntries(packed.map((p) => [p.name, { version: p.version, file: path.basename(p.filename) }]));
}

/** A template with its placeholders filled. */
const fill = (text: string, vars: Record<string, string>) => text.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] ?? m);

function copyTemplate(from: string, to: string, vars: Record<string, string>) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, fill(fs.readFileSync(from, 'utf8'), vars));
}

/** The Nest core's files, over the Express ones (templates/core-nest, D59). */
const NEST_CORE = ['server.ts', 'nest.ts', 'app.module.ts', 'tsconfig.json'] as const;

/** The Spring Boot core's files, over the Express ones (templates/core-spring, D72): the Node host and its Spring app. */
const SPRING_CORE = ['server.ts', 'spring.ts', 'build-spring.mjs', 'Dockerfile'] as const;

/** Copy a template folder as it is, executable scripts kept executable. */
function copyTree(from: string, to: string, vars: Record<string, string>) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, e.name);
    const dest = path.join(to, e.name);
    if (e.isDirectory()) copyTree(src, dest, vars);
    else {
      copyTemplate(src, dest, vars);
      if (e.name === 'mvnw') fs.chmodSync(dest, 0o755);
    }
  }
}

/** What a Nest project adds to its dependencies: Nest and its peers, and express for the host app. */
export function nestDependencies(): Record<string, string> {
  const { '//': _, ...deps } = JSON.parse(
    fs.readFileSync(path.join(TEMPLATES, 'core-nest', 'dependencies.json'), 'utf8'),
  );
  const apiPkg = JSON.parse(fs.readFileSync(path.join(REPO, 'packages', 'api', 'package.json'), 'utf8'));
  return { ...deps, express: apiPkg.dependencies.express };
}

/**
 * Write Craeftware's part of a project in `root`: core/ (replaced as a whole) and the generated
 * files. Returns the packages it vendored. A Nest or Spring Boot project's modules are generated afterwards
 * (generate.ts), from its specs.
 */
export function writeCore(
  root: string,
  vars: { name: string },
  backend: Stacks['backend'] = 'express',
): Manifest['packages'] {
  const core = path.join(root, 'core');
  fs.rmSync(core, { recursive: true, force: true });
  const packages = packEngine(path.join(core, 'vendor'));
  const all = { ...vars, craeftware: craeftwareVersion() };
  for (const f of ['server.ts', 'check.mjs', 'tsconfig.json', 'Dockerfile'])
    copyTemplate(path.join(TEMPLATES, 'core', f), path.join(core, f), all);
  if (backend === 'nest')
    for (const f of NEST_CORE) copyTemplate(path.join(TEMPLATES, 'core-nest', f), path.join(core, f), all);
  if (backend === 'spring') {
    for (const f of SPRING_CORE) copyTemplate(path.join(TEMPLATES, 'core-spring', f), path.join(core, f), all);
    copyTree(path.join(TEMPLATES, 'core-spring', 'spring'), path.join(core, 'spring'), all);
  }
  copyTemplate(path.join(REPO, 'docs', 'hooks.md'), path.join(core, 'HOOKS.md'), {});
  // the hand-off (D83): what the app needs to run, for a platform and for a person
  const envExample = fill(fs.readFileSync(path.join(TEMPLATES, 'root', 'env.example'), 'utf8'), {
    ...all,
    dbname: vars.name.replace(/-/g, '_'),
  });
  const deploy = deployManifest({ name: vars.name, craeftware: all.craeftware, backend, envExample });
  fs.writeFileSync(path.join(core, 'deploy.json'), JSON.stringify(deploy, null, 2) + '\n');
  fs.writeFileSync(path.join(core, 'DEPLOY.md'), deployGuide(deploy));
  for (const f of GENERATED) copyTemplate(path.join(TEMPLATES, 'root', f), path.join(root, f), all);
  fs.chmodSync(path.join(root, '.githooks', 'pre-commit'), 0o755);
  return packages;
}

/**
 * Fingerprint every core file and the generated ones into core/manifest.json, recording
 * `craeftware` as the project's Craeftware (this one by default).
 */
export async function writeManifest(
  root: string,
  packages: Manifest['packages'],
  stacks?: Stacks,
  craeftware = craeftwareVersion(),
): Promise<Manifest> {
  const { fingerprint } = await checkModule();
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      return e.isDirectory() ? walk(p) : [p];
    });
  const files: Record<string, string> = {};
  for (const abs of [...walk(path.join(root, 'core')), ...GENERATED.map((f) => path.join(root, f))].sort()) {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (rel !== 'core/manifest.json') files[rel] = fingerprint(abs);
  }
  const manifest: Manifest = { craeftware, ...(stacks ? { stacks } : {}), packages, files };
  fs.writeFileSync(path.join(root, 'core', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

/** A manifest's text, read with today's names: until 0.9.0 this was all called FrescoKit (DECISIONS.md D218). */
export function parseManifest(text: string): Manifest {
  const { frescokit, ...m } = JSON.parse(text) as Manifest & { frescokit?: string };
  const packages = Object.entries(m.packages ?? {}).map(([n, p]) => [n.replace(/^@frescokit\//, '@craeftware/'), p]);
  return { ...m, craeftware: m.craeftware ?? frescokit, packages: Object.fromEntries(packages) };
}

const manifestText = (root: string) => fs.readFileSync(path.join(root, 'core', 'manifest.json'), 'utf8');
export const readManifest = (root: string): Manifest => parseManifest(manifestText(root));

/** Whether a project's core is from before the name Craeftware: its code uses the old names until it is upgraded. */
export const hasOldNames = (root: string): boolean => 'frescokit' in JSON.parse(manifestText(root));

const OLD_NAMES: [RegExp, string][] = [
  [/@frescokit\//g, '@craeftware/'],
  [/\bfrescokit\.(core|modules|custom)\b/g, 'craeftware.$1'],
  [/\bFRESCOKIT_/g, 'CRAEFTWARE_'],
];
const SOURCE = /(\.(ts|tsx|js|jsx|mjs|cjs|java|json|ya?ml|md|xml|properties)|Dockerfile|\.env\.example)$/;
const NOT_SOURCE = new Set(['node_modules', 'dist', '.git', 'uploads', '.next']);

/**
 * The client's files that name the core's packages (its imports), with the new names. The one time an upgrade
 * changes custom/ (D218): under the old names nothing there would build. package.json is the upgrade's own.
 */
export function withNewNames(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string, prefix: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix + e.name;
      if (e.isDirectory()) {
        if (!NOT_SOURCE.has(e.name) && rel !== 'core') walk(path.join(dir, e.name), `${rel}/`);
      } else if (e.isFile() && SOURCE.test(e.name) && !/^package(-lock)?\.json$/.test(rel) && !isGenerated(rel)) {
        const text = fs.readFileSync(path.join(dir, e.name), 'utf8');
        const next = OLD_NAMES.reduce((t, [from, to]) => t.replace(from, to), text);
        if (next !== text) out[rel] = next;
      }
    }
  };
  walk(root, '');
  return out;
}
const isGenerated = (rel: string) =>
  (GENERATED as readonly string[]).includes(rel) || rel === '.github/workflows/frescokit.yml';

/** The project's dependencies on the vendored engine, and the overrides that keep every copy on them. */
export function pointAtVendor(pkg: any, packages: Manifest['packages']) {
  pkg.dependencies ??= {};
  pkg.overrides ??= {};
  for (const [name, p] of Object.entries(packages)) {
    pkg.dependencies[name] = `file:core/vendor/${p.file}`;
    // the engine's packages depend on each other by version: point those at the vendored files too
    pkg.overrides[name] = `$${name}`;
  }
  return pkg;
}

type CheckModule = {
  fingerprint(file: string): string;
  checkCore(root: string): { file: string; problem: 'changed' | 'missing' | 'added' }[];
  MESSAGE: string;
  main(root: string): number;
};
/** The same check a project runs (templates/core/check.mjs), so they can never disagree. */
export const checkModule = (): Promise<CheckModule> =>
  import(pathToFileURL(path.join(TEMPLATES, 'core', 'check.mjs')).href);

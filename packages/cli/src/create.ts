/*
 * `craeftware create <folder> --from <starter|path>`: a new client project (PLAN-phase-4 §4).
 *
 *   core/      Craeftware's: the vendored engine, server, Dockerfile, check, hooks guide, manifest
 *   custom/    the client's: the site definition (from the starter or a given site), hooks, routes
 *   CLAUDE.md, .github/workflows/craeftware.yml, .githooks/pre-commit   Craeftware's, fingerprinted
 *   package.json, .env.example, .gitignore   the client's
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  CliError,
  CUSTOM_SCAFFOLD,
  nestDependencies,
  pointAtVendor,
  REPO,
  TEMPLATES,
  writeCore,
  writeManifest,
  type Manifest,
  type Stacks,
} from './core.js';
import { BrandError, checkBrand } from './brand.js';
import { generatorFor, writeFiles } from './generate.js';
import { brandSource, siteSource, type SiteOptions } from './site-template.js';

export type CreateOptions = {
  /** `starter`, or the path to a site definition: a folder with index.ts, or one .ts file. */
  from?: string;
  /** Or a new site definition from the wizard's choices (site-template.ts). */
  site?: SiteOptions;
  /** Default: Express, front end built by hand. */
  stacks?: Stacks;
  /** Run `git init` and stage the files (default true). */
  git?: boolean;
  /** Run `npm install` (default false). */
  install?: boolean;
  /** Files for custom/assets, served at /assets (the wizard's logo, D108): plain names only. */
  assets?: Record<string, Uint8Array>;
};

/** A package name from the folder name: my-client. */
export const projectName = (folder: string) =>
  path
    .basename(path.resolve(folder))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'client';

/** Copy the site definition into custom/site/, its entry as index.ts. */
function copySite(from: string, dest: string) {
  const src = from === 'starter' ? path.join(REPO, 'examples', 'starter', 'src', 'site.ts') : path.resolve(from);
  if (!fs.existsSync(src)) throw new CliError(`No site definition at ${src}.`);
  fs.mkdirSync(dest, { recursive: true });
  if (fs.statSync(src).isDirectory()) {
    fs.cpSync(src, dest, { recursive: true, filter: (f) => !/\.test\.ts$/.test(f) && !f.includes('node_modules') });
  } else {
    fs.copyFileSync(src, path.join(dest, 'index.ts'));
  }
  const index = path.join(dest, 'index.ts');
  if (!fs.existsSync(index) || !/export\s+const\s+site\b|export\s*\{[^}]*\bsite\b/.test(fs.readFileSync(index, 'utf8')))
    throw new CliError(`The site definition must have an index.ts that exports \`site\` (from ${src}).`);
}

export async function create(folder: string, o: CreateOptions): Promise<{ root: string; manifest: Manifest }> {
  const root = path.resolve(folder);
  if (fs.existsSync(root) && fs.readdirSync(root).length) throw new CliError(`${root} is not empty.`);
  if (o.site) siteSource(o.site); // throws on invalid options, before anything is written
  const name = projectName(root);
  fs.mkdirSync(root, { recursive: true });

  try {
    if (o.site) {
      fs.mkdirSync(path.join(root, 'custom', 'site'), { recursive: true });
      fs.writeFileSync(path.join(root, 'custom', 'site', 'index.ts'), siteSource(o.site));
      fs.writeFileSync(path.join(root, 'custom', 'brand.json'), brandSource(o.site));
    } else if (o.from) copySite(o.from, path.join(root, 'custom', 'site'));
    else throw new CliError('Give a site: --from starter, a path, or the site options.');
    for (const f of CUSTOM_SCAFFOLD) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.copyFileSync(path.join(TEMPLATES, f), path.join(root, f));
    }
    fs.mkdirSync(path.join(root, 'custom', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(root, 'custom', 'assets', '.gitkeep'), '');
    for (const [file, bytes] of Object.entries(o.assets ?? {})) {
      if (!/^[\w.-]+$/.test(file) || file.startsWith('.')) throw new CliError(`Not an asset name: ${file}`);
      fs.writeFileSync(path.join(root, 'custom', 'assets', file), bytes);
    }

    // the wizard's identity passes the same checks as one saved later: its logo is a picture and nothing else
    if (o.site) {
      const problems = checkBrand(root, JSON.parse(brandSource(o.site)));
      if (problems.length) throw new BrandError(problems);
    }

    const stacks = o.stacks ?? { backend: 'express', frontend: 'by-hand' };
    const packages = writeCore(root, { name }, stacks.backend);
    const generator = generatorFor(stacks.backend);
    if (generator) writeFiles(root, generator(root, root).missing);
    const vars: Record<string, string> = { name, dbname: name.replace(/-/g, '_') };
    const fill = (t: string) => t.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] ?? m);
    fs.writeFileSync(
      path.join(root, '.env.example'),
      fill(fs.readFileSync(path.join(TEMPLATES, 'root', 'env.example'), 'utf8')),
    );
    fs.copyFileSync(path.join(TEMPLATES, 'root', 'gitignore'), path.join(root, '.gitignore'));
    // the Maven wrapper: its shell script needs LF line endings, its Windows script CRLF
    if (stacks.backend === 'spring')
      fs.writeFileSync(
        path.join(root, '.gitattributes'),
        'core/spring/mvnw text eol=lf\ncore/spring/mvnw.cmd text eol=crlf\n',
      );

    const rootPkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    const apiPkg = JSON.parse(fs.readFileSync(path.join(REPO, 'packages', 'api', 'package.json'), 'utf8'));
    const pkg = pointAtVendor(
      {
        name,
        version: '0.1.0',
        private: true,
        type: 'module',
        engines: { node: '>=22' },
        scripts: {
          // turns on .githooks/pre-commit; harmless outside a git repository (Docker builds)
          prepare: 'git config core.hooksPath .githooks || exit 0',
          build:
            stacks.backend === 'spring'
              ? 'tsc -p core/tsconfig.json && node core/build-spring.mjs'
              : 'tsc -p core/tsconfig.json',
          start: 'node dist/core/server.js',
          check: 'node core/check.mjs',
        },
        dependencies: stacks.backend === 'nest' ? nestDependencies() : {},
        devDependencies: {
          // custom/routes.ts writes Express handlers: the engine's Express types
          '@types/express': apiPkg.devDependencies['@types/express'],
          '@types/node': rootPkg.devDependencies['@types/node'],
          typescript: rootPkg.devDependencies.typescript,
        },
      },
      packages,
    );
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
    const manifest = await writeManifest(root, packages, stacks);

    if (o.git !== false) {
      const git = (cmd: string) => execSync(`git ${cmd}`, { cwd: root, stdio: 'ignore' });
      git('init --quiet');
      git('add -A');
      // the hook must stay executable on systems that track the mode
      git('update-index --chmod=+x .githooks/pre-commit');
    }
    if (o.install) execSync('npm install --no-audit --no-fund', { cwd: root, stdio: 'inherit' });
    return { root, manifest };
  } catch (e) {
    // a half-made project is worse than none
    fs.rmSync(root, { recursive: true, force: true });
    throw e;
  }
}

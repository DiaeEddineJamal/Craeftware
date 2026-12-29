/*
 * Prepares what the desktop app carries (DECISIONS.md D111), in desktop/build/runtime:
 *   - the platform as built (apps/platform/dist: its server and the very screens the browser shows),
 *   - the engine packages it packs into new projects (schema, api, admin, cli: dist, templates,
 *     UPGRADE.md), the module library, the starter site and docs/hooks.md, in the repository's own
 *     layout (the platform finds them from @craeftware/cli's place, and runs `npm pack --workspace`),
 *   - their production dependencies only (`npm install --omit=dev`): the screens are already built.
 * And the Node.js the app runs its server on: this machine's node, as the sidecar Tauri expects
 * (desktop/src-tauri/binaries/node-<target triple>.exe).
 * Run after `npm run build` at the root; `npm run build -w @craeftware/desktop` runs it before Tauri.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(desktop, '..');
const out = path.join(desktop, 'build', 'runtime');
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, npm_config_fund: 'false' } });

const need = [
  'apps/platform/dist/server/main.js',
  'apps/platform/dist/ui/index.html',
  'packages/api/dist/index.js',
  'packages/schema/dist/index.js',
  'packages/cli/dist/index.js',
  'packages/admin/dist/index.html',
];
const missing = need.filter((f) => !fs.existsSync(path.join(repo, f)));
if (missing.length) {
  console.log(`Not built yet (${missing.join(', ')}): npm run build`);
  run('npm run build', repo);
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const copy = (rel, to = rel) => {
  const from = path.join(repo, rel);
  if (!fs.existsSync(from)) return;
  fs.cpSync(from, path.join(out, to), {
    recursive: true,
    // source maps and type declarations are of no use to the app
    filter: (src) => !/\.(map|tsbuildinfo)$/.test(src) && !src.endsWith('.d.ts.map'),
  });
};

// the workspaces the platform needs, in the repository's layout
const workspaces = ['packages/schema', 'packages/api', 'packages/admin', 'packages/cli', 'apps/platform'];
for (const ws of workspaces) {
  const pkg = JSON.parse(fs.readFileSync(path.join(repo, ws, 'package.json'), 'utf8'));
  for (const f of ['package.json', ...(pkg.files ?? []), 'README.md', 'UPGRADE.md']) copy(path.join(ws, f));
}
// Craeftware's own packages that are not staged (ui, spec-tests…) are not published either: their
// build-time entries go (ui is inside the built screens already)
const staged = new Set(
  workspaces.map((ws) => JSON.parse(fs.readFileSync(path.join(repo, ws, 'package.json'), 'utf8')).name),
);
for (const ws of workspaces) {
  const file = path.join(out, ws, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const field of ['dependencies', 'devDependencies'])
    for (const name of Object.keys(pkg[field] ?? {}))
      if (name.startsWith('@craeftware/') && !staged.has(name)) delete pkg[field][name];
  fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
}
copy('apps/platform/dist');
copy('examples/starter/src');
copy('examples/starter/package.json');
copy('modules');
copy('docs/hooks.md');

// the root: the same workspaces, no scripts or tooling
const root = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
fs.writeFileSync(
  path.join(out, 'package.json'),
  JSON.stringify(
    {
      name: 'craeftware-runtime',
      private: true,
      type: root.type,
      version: JSON.parse(fs.readFileSync(path.join(repo, 'packages/cli/package.json'), 'utf8')).version,
      workspaces,
      // the engine's TypeScript and Node types, which new projects also get (create.ts reads them here)
      devDependencies: {
        typescript: root.devDependencies.typescript,
        '@types/node': root.devDependencies['@types/node'],
      },
    },
    null,
    2,
  ) + '\n',
);
run('npm install --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error', out);

// npm links the workspaces into node_modules/@craeftware, but the installer keeps no links: each
// becomes a small real package that re-exports the staged one, so the packages keep running from the
// repository's layout (the platform finds templates, modules and the starter from @craeftware/cli's place)
const scope = path.join(out, 'node_modules', '@craeftware');
for (const ws of workspaces) {
  const pkg = JSON.parse(fs.readFileSync(path.join(out, ws, 'package.json'), 'utf8'));
  const link = path.join(scope, pkg.name.split('/')[1]);
  fs.rmSync(link, { recursive: true, force: true });
  const entry = pkg.exports?.['.']?.default ?? pkg.exports?.['.'] ?? pkg.main;
  if (typeof entry !== 'string') continue; // the platform itself: nothing imports it
  const target = path.join(out, ws, entry);
  const mod = await import(pathToFileURL(target).href);
  const spec = path.relative(link, target).split(path.sep).join('/');
  fs.mkdirSync(link, { recursive: true });
  fs.writeFileSync(
    path.join(link, 'package.json'),
    JSON.stringify({ name: pkg.name, version: pkg.version, type: 'module', exports: { '.': './index.js' } }, null, 2) +
      '\n',
  );
  fs.writeFileSync(
    path.join(link, 'index.js'),
    `// the staged ${ws} (desktop/scripts/stage.mjs)\nexport * from '${spec}';\n` +
      ('default' in mod ? `export { default } from '${spec}';\n` : ''),
  );
}
// nothing the installer would drop may remain
const links = fs
  .readdirSync(out, { withFileTypes: true, recursive: true })
  .filter((e) => e.isSymbolicLink())
  .map((e) => path.relative(out, path.join(e.parentPath ?? e.path, e.name)));
if (links.length) throw new Error(`Links left in the runtime, which the installer drops: ${links.join(', ')}`);

// the app's Node.js, named as Tauri wants its sidecars
const triple = execSync('rustc -vV', { encoding: 'utf8' }).match(/host: (\S+)/)?.[1];
if (!triple) throw new Error('rustc not found: install Rust (rustup) first.');
const binDir = path.join(desktop, 'src-tauri', 'binaries');
fs.mkdirSync(binDir, { recursive: true });
const ext = process.platform === 'win32' ? '.exe' : '';
fs.copyFileSync(process.execPath, path.join(binDir, `node-${triple}${ext}`));

const size = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true, recursive: true }).reduce((n, e) => {
    if (!e.isFile()) return n;
    return n + fs.statSync(path.join(e.parentPath ?? e.path, e.name)).size;
  }, 0);
console.log(
  `Staged ${(size(out) / 1048576).toFixed(0)} MB in ${path.relative(repo, out)}; Node ${process.version} as the sidecar.`,
);

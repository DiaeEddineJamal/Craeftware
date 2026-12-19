/*
 * A project's modules for the module builder (BRIEF §2.4, DECISIONS.md D51–D56): specs in
 * custom/modules/<name>.module.json, optional code slots in custom/modules/<name>/slot.ts, and
 * custom/modules/index.ts listing both for the core server (regenerated on every change). Shared
 * modules live in FrescoKit's modules/ folder: promoted from a project, added to another.
 */
import fs from 'node:fs';
import path from 'node:path';
import { checkModuleSpec, type ModuleSpec } from '@frescokit/schema';

export class ModuleProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly problems: string[] = [],
  ) {
    super(code);
  }
}

export type ProjectModule = { spec: ModuleSpec; slot: boolean };

const dir = (root: string) => path.join(root, 'custom', 'modules');
const specFile = (root: string, name: string) => path.join(dir(root), `${name}.module.json`);
const slotFile = (root: string, name: string) => path.join(dir(root), name, 'slot.ts');
const NAME = /^[a-z][a-z0-9-]{0,39}$/;
const ident = (name: string) => name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

export function listModules(root: string): ProjectModule[] {
  if (!fs.existsSync(dir(root))) return [];
  return fs
    .readdirSync(dir(root))
    .filter((f) => f.endsWith('.module.json'))
    .sort()
    .map((f) => {
      const spec = JSON.parse(fs.readFileSync(path.join(dir(root), f), 'utf8')) as ModuleSpec;
      return { spec, slot: fs.existsSync(slotFile(root, spec.name)) };
    });
}

/** custom/modules/index.ts: every spec, and every slot, for the core server. */
export function writeIndex(root: string) {
  const mods = listModules(root);
  const lines = [
    '/*',
    " * The project's modules and their code slots, for the core server (DECISIONS.md D52, D54).",
    " * Written by the platform's module builder: a change made here by hand is replaced the next",
    ' * time a module is saved there.',
    ' */',
    "import type { ModuleSlot } from '@frescokit/api';",
    "import type { ModuleSpec } from '@frescokit/schema';",
    ...mods.flatMap((m) => [
      `import ${ident(m.spec.name)}Spec from './${m.spec.name}.module.json' with { type: 'json' };`,
      ...(m.slot ? [`import ${ident(m.spec.name)}Slot from './${m.spec.name}/slot.js';`] : []),
    ]),
    '',
    `export const modules: ModuleSpec[] = [${mods.map((m) => `${ident(m.spec.name)}Spec as ModuleSpec`).join(', ')}];`,
    `export const slots: { name: string; slot: ModuleSlot }[] = [${mods
      .filter((m) => m.slot)
      .map((m) => `{ name: '${m.spec.name}', slot: ${ident(m.spec.name)}Slot }`)
      .join(', ')}];`,
    '',
  ];
  fs.mkdirSync(dir(root), { recursive: true });
  fs.writeFileSync(path.join(dir(root), 'index.ts'), lines.join('\n'));
}

const SLOT = (spec: ModuleSpec) => `/*
 * The ${spec.name} module's code slot (DECISIONS.md D54): logic no form can capture. Its routes
 * answer under /api/custom/${spec.name}/, its hooks run after custom/hooks.ts's. See core/HOOKS.md.
 */
import { defineSlot } from '@frescokit/api';

export default defineSlot({
  hooks: {
    // 'entry.afterSave': async ({ collection, data }) => {
    //   if (collection === '${spec.name}') await tellTheTeam(data);
    // },
  },
  routes: () => {
    // A payment provider's callback (CMI, for example): check its signature before trusting it.
    // r.post('/callback', async (req, res) => {
    //   res.send('ACTION=POSTAUTH');
    // });
  },
});
`;

/** The next version: major when a field went away or changed type, minor when one was added. */
export function nextVersion(old: ModuleSpec | undefined, spec: ModuleSpec): string {
  if (!old) return '1.0.0';
  const [maj, min, pat] = old.version.split('.').map(Number) as [number, number, number];
  const shape = (s: ModuleSpec) => new Map(s.fields.map((f) => [f.name, f.type]));
  const before = shape(old);
  const after = shape(spec);
  if ([...before].some(([n, t]) => after.get(n) !== t)) return `${maj + 1}.0.0`;
  if ([...after.keys()].some((n) => !before.has(n))) return `${maj}.${min + 1}.0`;
  const same = JSON.stringify({ ...old, version: '' }) === JSON.stringify({ ...spec, version: '' });
  return same ? old.version : `${maj}.${min}.${pat + 1}`;
}

/**
 * Save a module: checked (its own rules, a name the site's own collections don't use, references
 * to collections that exist), versioned, its slot written when asked, the index regenerated.
 */
export function saveModule(
  root: string,
  input: ModuleSpec,
  o: { slot?: boolean; siteCollections?: string[] } = {},
): ProjectModule {
  if (!NAME.test(input?.name ?? '')) throw new ModuleProblem(400, 'module_invalid', ['name']);
  const old = fs.existsSync(specFile(root, input.name))
    ? (JSON.parse(fs.readFileSync(specFile(root, input.name), 'utf8')) as ModuleSpec)
    : undefined;
  const spec: ModuleSpec = { ...input, spec: 1, version: old?.version ?? '1.0.0' };
  spec.version = nextVersion(old, spec);
  const problems = checkModuleSpec(spec);
  const site = o.siteCollections ?? [];
  if (!old && site.includes(spec.name)) problems.push(`the site already has a collection named "${spec.name}"`);
  const known = new Set([...site, ...listModules(root).map((m) => m.spec.name), spec.name]);
  const refs = (fields: ModuleSpec['fields']): string[] =>
    fields.flatMap((f) => [
      ...(f.type === 'reference' ? [f.collection] : []),
      ...('fields' in f ? refs(f.fields) : []),
    ]);
  for (const c of refs(spec.fields)) if (o.siteCollections && !known.has(c)) problems.push(`no collection "${c}"`);
  if (problems.length) throw new ModuleProblem(400, 'module_invalid', problems);
  fs.mkdirSync(dir(root), { recursive: true });
  fs.writeFileSync(specFile(root, spec.name), JSON.stringify(spec, null, 2) + '\n');
  if (o.slot && !fs.existsSync(slotFile(root, spec.name))) {
    fs.mkdirSync(path.dirname(slotFile(root, spec.name)), { recursive: true });
    fs.writeFileSync(slotFile(root, spec.name), SLOT(spec));
  }
  writeIndex(root);
  return { spec, slot: fs.existsSync(slotFile(root, spec.name)) };
}

/** Take a module out of the project. Its slot's code is the client's: it stays, unlisted. */
export function removeModule(root: string, name: string) {
  if (!NAME.test(name) || !fs.existsSync(specFile(root, name))) throw new ModuleProblem(404, 'module_unknown');
  fs.rmSync(specFile(root, name));
  const slot = fs.existsSync(slotFile(root, name));
  // TODO(frescokit): on Nest and Spring Boot the client's service in custom/modules/<name>/ is kept and
  // then refers to generated code that is gone, so the project stops building until it is removed.
  writeIndex(root);
  return { slotKept: slot };
}

/* ---------- shared modules: FrescoKit's modules/ folder (D55) */

export type SharedModule = { spec: ModuleSpec; slot: boolean };

export function listShared(library: string): SharedModule[] {
  if (!fs.existsSync(library)) return [];
  return fs
    .readdirSync(library, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(library, e.name, 'module.json')))
    .map((e) => ({
      spec: JSON.parse(fs.readFileSync(path.join(library, e.name, 'module.json'), 'utf8')) as ModuleSpec,
      slot: fs.existsSync(path.join(library, e.name, 'slot.ts')),
    }));
}

/** Copy a project's module into FrescoKit's modules/ (the working tree; nothing committed). */
export function promote(root: string, name: string, library: string) {
  const mod = listModules(root).find((m) => m.spec.name === name);
  if (!mod) throw new ModuleProblem(404, 'module_unknown');
  const to = path.join(library, name);
  if (fs.existsSync(to)) throw new ModuleProblem(409, 'module_shared_exists');
  fs.mkdirSync(to, { recursive: true });
  const { shared: _shared, ...spec } = mod.spec;
  fs.writeFileSync(path.join(to, 'module.json'), JSON.stringify(spec, null, 2) + '\n');
  if (mod.slot) fs.copyFileSync(slotFile(root, name), path.join(to, 'slot.ts'));
  return { path: to };
}

/** Copy a shared module into a project, marked as coming from FrescoKit. */
export function addShared(root: string, name: string, library: string, siteCollections?: string[]) {
  const shared = listShared(library).find((m) => m.spec.name === name);
  if (!shared) throw new ModuleProblem(404, 'module_unknown');
  if (fs.existsSync(specFile(root, name))) throw new ModuleProblem(409, 'module_exists');
  const spec: ModuleSpec = { ...shared.spec, shared: { name, version: shared.spec.version } };
  const problems = checkModuleSpec(spec);
  if (siteCollections?.includes(name)) problems.push(`the site already has a collection named "${name}"`);
  if (problems.length) throw new ModuleProblem(400, 'module_invalid', problems);
  // the shared version as it is
  fs.mkdirSync(dir(root), { recursive: true });
  fs.writeFileSync(specFile(root, name), JSON.stringify(spec, null, 2) + '\n');
  if (shared.slot && !fs.existsSync(slotFile(root, name))) {
    fs.mkdirSync(path.dirname(slotFile(root, name)), { recursive: true });
    fs.copyFileSync(path.join(library, name, 'slot.ts'), slotFile(root, name));
  }
  writeIndex(root);
  return { spec, slot: fs.existsSync(slotFile(root, name)) };
}

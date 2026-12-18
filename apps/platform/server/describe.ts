/*
 * What a project's site definition declares, for the dashboard and the canvas (DECISIONS.md D47).
 * Read through the project's own build and engine (PLAN-phase-5 §3): build when custom/ changed,
 * then a child Node process in the project imports dist/custom/site/index.js and prints a summary.
 * Each project is read with its own engine version, and nothing of the client's runs in this process.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

type Label = string | Record<string, string>;
export type FieldSummary = {
  name: string;
  type: string;
  label: Label;
  /** For a reference: the collection it points at. */
  collection?: string;
  multiple?: boolean;
  fields?: FieldSummary[];
};
export type SiteSummary = {
  name: string;
  locales: { code: string; label: string; dir: 'ltr' | 'rtl' }[];
  defaultLocale: string;
  brand: { name: string; logo?: string; colors?: Record<string, string>; font?: string };
  pages: {
    slug: string;
    label: Label;
    route: string;
    blocks: boolean;
    sections: { key: string; label: Label; fields: FieldSummary[] }[];
  }[];
  collections: { name: string; label: Label; singular: Label; titleField: string; fields: FieldSummary[] }[];
  settings: { key: string; label: Label; fields: FieldSummary[] }[];
  forms: { type: string; label: Label; fields: { name: string; label: Label; required: boolean }[] }[];
  builder: { blocks: number; templates: number };
};
export type Description =
  | { ok: true; site: SiteSummary }
  | { ok: false; reason: 'not-installed' | 'build-failed' | 'read-failed'; output: string };

// Runs inside the project (its node_modules, its engine). Prints one JSON line.
const SCRIPT = `
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { site } = await import(pathToFileURL(path.resolve('dist/custom/site/index.js')).href);
const fields = (list = []) => list.map((f) => ({
  name: f.name, type: f.type, label: f.label,
  ...(f.collection ? { collection: f.collection } : {}),
  ...(f.multiple ? { multiple: true } : {}),
  ...(f.fields ? { fields: fields(f.fields) } : {}),
}));
process.stdout.write(JSON.stringify({
  name: site.name,
  locales: site.locales,
  defaultLocale: site.defaultLocale,
  brand: site.brand,
  pages: site.pages.map((p) => ({ slug: p.slug, label: p.label, route: p.route, blocks: p.blocks !== false,
    sections: p.sections.map((s) => ({ key: s.key, label: s.label, fields: fields(s.fields) })) })),
  collections: site.collections.map((c) => ({ name: c.name, label: c.label, singular: c.singular, titleField: c.titleField, fields: fields(c.fields) })),
  settings: site.settings.map((s) => ({ key: s.key, label: s.label, fields: fields(s.fields) })),
  forms: site.forms.map((f) => ({ type: f.type, label: f.label, fields: f.fields.map((x) => ({ name: x.name, label: x.label, required: !!x.required })) })),
  builder: { blocks: site.builder?.blocks?.length ?? 0, templates: site.builder?.templates?.length ?? 0 },
}));
`;

const newest = (dir: string): number =>
  fs.existsSync(dir)
    ? Math.max(
        0,
        ...fs.readdirSync(dir, { withFileTypes: true }).map((e) => {
          const p = path.join(dir, e.name);
          return e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs;
        }),
      )
    : 0;

const cache = new Map<string, { stamp: number; result: Description }>();

export function describeSite(root: string): Description {
  if (!fs.existsSync(path.join(root, 'node_modules', '@frescokit', 'schema')))
    return { ok: false, reason: 'not-installed', output: '' };
  const built = path.join(root, 'dist', 'custom', 'site', 'index.js');
  const stamp = Math.max(newest(path.join(root, 'custom')), newest(path.join(root, 'core')));
  const hit = cache.get(root);
  if (hit && hit.stamp === stamp && fs.existsSync(built)) return hit.result;

  if (!fs.existsSync(built) || fs.statSync(built).mtimeMs < stamp) {
    const b = spawnSync('npm run build', { cwd: root, shell: true, encoding: 'utf8', timeout: 180_000 });
    if (b.status !== 0) return { ok: false, reason: 'build-failed', output: `${b.stdout ?? ''}${b.stderr ?? ''}` };
  }
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', SCRIPT], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
  });
  let result: Description;
  try {
    if (r.status !== 0) throw new Error();
    result = { ok: true, site: JSON.parse(r.stdout) };
  } catch {
    result = { ok: false, reason: 'read-failed', output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  }
  if (result.ok) cache.set(root, { stamp, result });
  return result;
}

/** The hooks the client wrote, by name, read from custom/hooks.ts without running it. */
export function hookNames(root: string): string[] {
  const file = path.join(root, 'custom', 'hooks.ts');
  if (!fs.existsSync(file)) return [];
  // comments are not hooks
  const code = fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  return [...new Set([...code.matchAll(/['"]([a-zA-Z]+\.[a-zA-Z]+)['"]\s*:/g)].map((m) => m[1]!))];
}

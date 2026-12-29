/*
 * What a project's site definition declares, for the dashboard and the canvas (DECISIONS.md D47).
 * Read through the project's own build and engine (PLAN-phase-5 §3): build when custom/ changed,
 * then a child Node process in the project imports dist/custom/site/index.js and prints a summary.
 * Each project is read with its own engine version, and nothing of the client's runs in this process.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readBrand, type BrandSite } from '@craeftware/cli';
import type { Brand } from '@craeftware/schema';
import { engineInstalled } from './projects.js';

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
  brand: Brand;
  pages: {
    slug: string;
    label: Label;
    route: string;
    blocks: boolean;
    sections: { key: string; label: Label; fields: FieldSummary[] }[];
  }[];
  collections: {
    name: string;
    label: Label;
    singular: Label;
    titleField: string;
    fields: FieldSummary[];
    /** Set when the collection comes from a module spec. */
    module?: { version: string; shared?: { name: string; version: string } };
    editors?: false;
  }[];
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
import fs from 'node:fs';
let { site } = await import(pathToFileURL(path.resolve('dist/custom/site/index.js')).href);
// the project's modules (custom/modules), as the core server merges them
if (fs.existsSync('dist/custom/modules/index.js')) {
  const { modules } = await import(pathToFileURL(path.resolve('dist/custom/modules/index.js')).href);
  const { withModules } = await import('@craeftware/schema');
  if (withModules && modules?.length) site = withModules(site, modules);
}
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
  collections: site.collections.map((c) => ({ name: c.name, label: c.label, singular: c.singular, titleField: c.titleField, fields: fields(c.fields),
    ...(c.module ? { module: c.module } : {}), ...(c.editors === false ? { editors: false } : {}) })),
  settings: site.settings.map((s) => ({ key: s.key, label: s.label, fields: fields(s.fields) })),
  forms: site.forms.map((f) => ({ type: f.type, label: f.label, fields: f.fields.map((x) => ({ name: x.name, label: x.label, required: !!x.required })) })),
  builder: { blocks: site.builder?.blocks?.length ?? 0, templates: site.builder?.templates?.length ?? 0 },
}));
`;

const newest = (dir: string, except: readonly string[] = []): number =>
  fs.existsSync(dir)
    ? Math.max(
        0,
        ...fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((e) => !except.includes(e.name))
          .map((e) => {
            const p = path.join(dir, e.name);
            return e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs;
          }),
      )
    : 0;
/**
 * When the project's code last changed. Its identity is not code (D167): the server reads custom/brand.json
 * and custom/assets as they are when it starts, so changing them asks for no build.
 */
const stampOf = (root: string) =>
  Math.max(newest(path.join(root, 'custom'), ['brand.json', 'assets']), newest(path.join(root, 'core')));

const cache = new Map<string, { stamp: number; result: Description }>();
/** The last reading of each project, failed ones too, and the last one that worked: for its identity (D167). */
const latest = new Map<string, { stamp: number; result: Description }>();
const good = new Map<string, SiteSummary>();
/** A read in progress per project: requests that arrive meanwhile share it (D129). */
const reading = new Map<string, Promise<Description>>();

/**
 * Runs a command without holding up the server (D129): building a client project can take a while, and
 * a blocking build froze every other request, the conversation's included, until it ended.
 */
function run(
  file: string,
  args: string[],
  opts: { cwd: string; shell?: boolean; timeout: number },
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd: opts.cwd, shell: opts.shell, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')));
    const timer = setTimeout(() => child.kill(), opts.timeout);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ status: null, stdout, stderr: stderr + String(e) });
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

export function describeSite(root: string): Promise<Description> {
  const going = reading.get(root);
  if (going) return going;
  // before reading: a change made meanwhile is read again
  const stamp = stampOf(root);
  const p = read(root)
    .then((result) => {
      latest.set(root, { stamp, result });
      if (result.ok) good.set(root, result.site);
      return result;
    })
    .finally(() => reading.delete(root));
  reading.set(root, p);
  return p;
}

async function read(root: string): Promise<Description> {
  if (!engineInstalled(root, 'schema')) return { ok: false, reason: 'not-installed', output: '' };
  const built = path.join(root, 'dist', 'custom', 'site', 'index.js');
  const stamp = stampOf(root);
  const hit = cache.get(root);
  if (hit && hit.stamp === stamp && fs.existsSync(built)) return hit.result;

  if (!fs.existsSync(built) || fs.statSync(built).mtimeMs < stamp) {
    const b = await run('npm run build', [], { cwd: root, shell: true, timeout: 180_000 });
    if (b.status !== 0) return { ok: false, reason: 'build-failed', output: `${b.stdout ?? ''}${b.stderr ?? ''}` };
  }
  const r = await run(process.execPath, ['--input-type=module', '-e', SCRIPT], { cwd: root, timeout: 60_000 });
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

const HEX = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i;

export type Reading = 'ok' | Extract<Description, { ok: false }>['reason'];

/**
 * What a project's site definition says of its identity and menu (D167). `known` is false when it was never
 * read in this launch (not installed, or it does not build): then the colour written in custom/site/index.ts,
 * found without running it, and the folder's name, with no collections or settings.
 * `how`: 'read' reads when the code changed since the last reading, whatever that one gave; 'fresh' again in
 * any case; 'last' never runs anything.
 */
export async function brandSite(
  root: string,
  how: 'read' | 'fresh' | 'last',
): Promise<{ site: BrandSite; summary: SiteSummary | null; known: boolean; reading: Reading }> {
  let l = latest.get(root);
  if (
    how !== 'last' &&
    (how === 'fresh' ||
      !l ||
      l.stamp !== stampOf(root) ||
      // cheap to ask again, and an install changes the answer
      (!l.result.ok && l.result.reason === 'not-installed'))
  ) {
    await describeSite(root);
    l = latest.get(root);
  }
  const reading: Reading = !l ? 'not-installed' : l.result.ok ? 'ok' : l.result.reason;
  const summary = good.get(root) ?? null;
  if (summary) return { site: summary, summary, known: true, reading };
  const file = path.join(root, 'custom', 'site', 'index.ts');
  const code = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const primary = /colors\s*:\s*\{[^}]*?\bprimary\s*:\s*['"](#[0-9a-f]{3,6})['"]/i.exec(code)?.[1];
  const name = path.basename(root);
  return {
    site: { name, brand: { name, ...(primary ? { colors: { primary } } : {}) } },
    summary: null,
    known: false,
    reading,
  };
}

/**
 * The project's own colour (D125): the identity in effect, custom/brand.json over the site definition
 * (D159). Only a hex colour is returned, so the value can go into a style as it is; anything else (a
 * variable, oklch()) gives null.
 */
export async function siteBrand(root: string): Promise<{ primary: string | null }> {
  const { site } = await brandSite(root, 'read');
  let brand = site.brand;
  try {
    brand = readBrand(root, site).brand;
  } catch {
    // a file that can't be read: the Brand tab says so, the card keeps the site definition's colour
  }
  const primary = brand?.colors?.primary;
  return { primary: typeof primary === 'string' && HEX.test(primary) ? primary.toLowerCase() : null };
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

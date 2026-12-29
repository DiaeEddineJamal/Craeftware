/*
 * `craeftware upgrade [folder] [--yes]`: move a project's core to this Craeftware (PLAN-phase-4 §4,
 * BRIEF §2.3). Without --yes it only shows what would change: the core files added, removed or
 * changed (with a diff of the text ones) and the packages' upgrade notes between the two versions.
 * With --yes it replaces core/ and the generated files, points package.json at the new vendored
 * packages and rewrites the manifest. custom/ is never touched.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  checkModule,
  CUSTOM_SCAFFOLD,
  TEMPLATES,
  CliError,
  GENERATED,
  hasOldNames,
  pointAtVendor,
  readManifest,
  REPO,
  writeCore,
  withNewNames,
  writeManifest,
  type Manifest,
} from './core.js';
import { generatorFor, writeFiles } from './generate.js';

export type FileChange = { file: string; kind: 'added' | 'removed' | 'changed' };
export type UpgradeNote = { package: string; from: string | null; to: string; text: string };
export type UpgradePlan = {
  from: string;
  to: string;
  changes: FileChange[];
  notes: UpgradeNote[];
  /** `git diff` of the changed and added text files. */
  diff: string;
  /** The client's files the project lacks (an older project): created, never overwritten. */
  scaffold: string[];
};

const parts = (v: string) => v.split(/[.-]/).map((x) => Number(x) || 0);
/** -1, 0 or 1, comparing two versions number by number. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** The sections of a package's UPGRADE.md after `from`, up to and including `to`. */
export function notesBetween(markdown: string, from: string | null, to: string): string {
  const sections = markdown.split(/^(?=## )/m).filter((s) => s.startsWith('## '));
  return sections
    .filter((s) => {
      const v = /^## v?(\S+)/.exec(s)?.[1] ?? '';
      return (from === null || compareVersions(v, from) > 0) && compareVersions(v, to) <= 0;
    })
    .join('')
    .trim();
}

const isText = (f: string) => !/\.(tgz|gz|zip|png|jpe?g|gif|webp|ico|woff2?)$/i.test(f);

function gitDiff(a: string | null, b: string, label: string): string {
  const empty = path.join(os.tmpdir(), 'craeftware-empty');
  if (!a) fs.writeFileSync(empty, '');
  const r = spawnSync('git', ['diff', '--no-index', '--no-color', '--', a ?? empty, b], { encoding: 'utf8' });
  // git names the files by their temporary paths: name them by the project's path instead
  return (r.stdout ?? '')
    .split('\n')
    .map((l) =>
      /^(diff --git|--- |\+\+\+ )/.test(l)
        ? l.startsWith('diff')
          ? `diff --git a/${label} b/${label}`
          : l.startsWith('---')
            ? `--- ${a ? 'a/' + label : '/dev/null'}`
            : `+++ b/${label}`
        : l,
    )
    .join('\n');
}

/** Build the new core in a temporary folder and compare it with the project's. */
async function prepare(root: string) {
  if (!fs.existsSync(path.join(root, 'core', 'manifest.json')))
    throw new CliError(`${root} is not a Craeftware project (no core/manifest.json).`);
  const { checkCore } = await checkModule();
  const problems = checkCore(root);
  if (problems.length)
    throw new CliError(
      'The core was changed in this project, so an upgrade would lose those changes:\n' +
        problems.map((p) => `  ${p.file}: ${p.problem}`).join('\n') +
        '\nMove the change into custom/ (a hook), or restore the file from git, then upgrade.',
    );
  const old = readManifest(root);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-upgrade-'));
  const backend = old.stacks?.backend ?? 'express';
  const packages = writeCore(tmp, { name: pkg.name }, backend);
  // a Nest or Spring Boot project's modules, generated again from its specs by this Craeftware
  const services = generatorFor(backend)?.(root, tmp).missing ?? {};
  const next = await writeManifest(tmp, packages, old.stacks);
  return { old, next, tmp, pkg, services };
}

function plan(root: string, old: Manifest, next: Manifest, tmp: string, services: Record<string, string>): UpgradePlan {
  const changes: FileChange[] = [];
  const diffs: string[] = [];
  for (const [file, hash] of Object.entries(next.files)) {
    if (!(file in old.files)) changes.push({ file, kind: 'added' });
    else if (old.files[file] !== hash) changes.push({ file, kind: 'changed' });
    else continue;
    if (isText(file)) diffs.push(gitDiff(file in old.files ? path.join(root, file) : null, path.join(tmp, file), file));
  }
  for (const file of Object.keys(old.files)) if (!(file in next.files)) changes.push({ file, kind: 'removed' });

  const notes: UpgradeNote[] = [];
  const note = (name: string, from: string | null, to: string) => {
    if (from !== null && compareVersions(to, from) <= 0) return;
    const file = path.join(REPO, 'packages', name.split('/')[1]!, 'UPGRADE.md');
    const text = fs.existsSync(file) ? notesBetween(fs.readFileSync(file, 'utf8'), from, to) : '';
    notes.push({ package: name, from, to, text });
  };
  // Craeftware's own first: its version is the CLI's, and it says what changes around the engine
  note('@craeftware/cli', old.craeftware, next.craeftware);
  for (const [name, p] of Object.entries(next.packages)) note(name, old.packages[name]?.version ?? null, p.version);
  const renamed = hasOldNames(root) ? Object.keys(withNewNames(root)) : [];
  if (renamed.length && notes[0])
    notes[0].text += `\n\nFiles of yours in which only the core's names change:\n${renamed.map((f) => `- \`${f}\``).join('\n')}`;
  const scaffold = [...CUSTOM_SCAFFOLD.filter((f) => !fs.existsSync(path.join(root, f))), ...Object.keys(services)];
  return { from: old.craeftware, to: next.craeftware, changes, notes, diff: diffs.join('\n').trim(), scaffold };
}

/** What `upgrade` would change, without changing anything. */
export async function planUpgrade(folder: string): Promise<UpgradePlan> {
  const root = path.resolve(folder);
  const { old, next, tmp, services } = await prepare(root);
  try {
    return plan(root, old, next, tmp, services);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Upgrade the project's core and generated files; custom/ is not touched. */
export async function applyUpgrade(folder: string): Promise<UpgradePlan> {
  const root = path.resolve(folder);
  const { old, next, tmp, pkg, services } = await prepare(root);
  try {
    const result = plan(root, old, next, tmp, services);
    writeFiles(root, services);
    if (hasOldNames(root)) {
      writeFiles(root, withNewNames(root));
      for (const deps of [pkg.dependencies, pkg.overrides])
        for (const name of Object.keys(deps ?? {})) if (name.startsWith('@frescokit/')) delete deps[name];
    }
    // a generated file outside core/ that has another name now
    for (const f of Object.keys(old.files))
      if (!f.startsWith('core/') && !(f in next.files)) fs.rmSync(path.join(root, f), { force: true });
    fs.rmSync(path.join(root, 'core'), { recursive: true, force: true });
    fs.cpSync(path.join(tmp, 'core'), path.join(root, 'core'), { recursive: true });
    for (const f of GENERATED) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.copyFileSync(path.join(tmp, f), path.join(root, f));
    }
    fs.chmodSync(path.join(root, '.githooks', 'pre-commit'), 0o755);
    for (const f of result.scaffold.filter((x) => !(x in services))) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.copyFileSync(path.join(TEMPLATES, f), path.join(root, f));
    }
    // TODO(craeftware): move a Nest project's Nest dependencies (templates/core-nest/dependencies.json)
    // when Craeftware's change; today an upgrade only moves the vendored engine.
    // engine packages no longer shipped stop being dependencies
    for (const name of Object.keys(old.packages))
      if (!(name in next.packages)) {
        delete pkg.dependencies?.[name];
        delete pkg.overrides?.[name];
      }
    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify(pointAtVendor(pkg, next.packages), null, 2) + '\n',
    );
    return result;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The plan as text, for the terminal. */
export function formatPlan(p: UpgradePlan): string {
  const lines = [`Craeftware ${p.from} -> ${p.to}`, ''];
  if (!p.changes.length && !p.scaffold.length) lines.push('The core is already up to date.');
  for (const f of p.scaffold) lines.push(`  create   ${f} (the client's, missing)`);
  for (const c of p.changes) lines.push(`  ${c.kind.padEnd(8)} ${c.file}`);
  for (const n of p.notes) {
    lines.push('', `${n.package} ${n.from ?? '(new)'} -> ${n.to}`);
    lines.push(n.text ? n.text.replace(/^/gm, '  ') : '  (no upgrade notes)');
  }
  if (p.diff) lines.push('', p.diff);
  return lines.join('\n');
}

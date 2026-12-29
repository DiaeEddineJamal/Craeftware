/*
 * The code tab's files (BRIEF §4.1, §2.2): a project's tree, reading a file, and writing one only
 * where the client may. core/ and the fingerprinted files (CLAUDE.md, the CI workflow, the
 * pre-commit hook) are read-only here, whatever the UI asks; nothing leaves the project folder.
 */
import fs from 'node:fs';
import path from 'node:path';
import { readManifest } from '@craeftware/cli';

const SKIP = new Set(['node_modules', 'dist', '.git', 'uploads']);
const MAX_READ = 1024 * 1024;

export type FileEntry = { path: string; dir: boolean; readOnly: boolean };

export class FileError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** The project-relative path, with `/`, if it stays inside the project. */
export function inside(root: string, rel: string): string {
  const abs = path.resolve(root, rel);
  const back = path.relative(root, abs);
  if (!rel || back.startsWith('..') || path.isAbsolute(back)) throw new FileError(400, 'path_outside');
  return back.split(path.sep).join('/');
}

export function isReadOnly(root: string, rel: string): boolean {
  // a folder without Craeftware's manifest (a project from scratch, D126) has no core: nothing is read-only
  if (!fs.existsSync(path.join(root, 'core', 'manifest.json'))) return false;
  if (rel === 'core' || rel.startsWith('core/')) return true;
  return rel in readManifest(root).files;
}

export function listFiles(root: string): FileEntry[] {
  const out: FileEntry[] = [];
  const walk = (dir: string) => {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
    for (const e of entries) {
      if (SKIP.has(e.name) || e.name === '.env') continue;
      const abs = path.join(dir, e.name);
      const rel = path.relative(root, abs).split(path.sep).join('/');
      out.push({ path: rel, dir: e.isDirectory(), readOnly: isReadOnly(root, rel) });
      if (e.isDirectory()) walk(abs);
    }
  };
  walk(root);
  return out;
}

export function readFile(root: string, relInput: string) {
  const rel = inside(root, relInput);
  const abs = path.join(root, rel);
  if (rel.split('/').some((p) => SKIP.has(p)) || path.basename(rel) === '.env' || !fs.existsSync(abs))
    throw new FileError(404, 'file_unknown');
  const stat = fs.statSync(abs);
  if (stat.isDirectory()) throw new FileError(400, 'file_is_folder');
  const bytes = fs.readFileSync(abs);
  const binary = stat.size > MAX_READ || bytes.subarray(0, 8000).includes(0);
  return { path: rel, readOnly: isReadOnly(root, rel), binary, content: binary ? '' : bytes.toString('utf8') };
}

/** Write a file the client may change: never core, never a fingerprinted file; new files only in custom/. */
export function writeFile(root: string, relInput: string, content: string) {
  const rel = inside(root, relInput);
  if (isReadOnly(root, rel)) throw new FileError(403, 'file_core');
  if (rel.split('/').some((p) => SKIP.has(p)) || path.basename(rel) === '.env')
    throw new FileError(403, 'file_forbidden');
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs) && !rel.startsWith('custom/')) throw new FileError(403, 'file_new_outside_custom');
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) throw new FileError(400, 'file_is_folder');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return { path: rel };
}

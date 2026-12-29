/*
 * The files an answer names, opened beside its conversation (DECISIONS.md D188): the AI's copy when the
 * conversation has one, the project otherwise. A name is found as an AI writes it (whole, a part of its path, with
 * its line), and nothing outside that folder is ever read or written, whatever a link in it points at.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FileError, isReadOnly } from './files.js';
import { isSecretFile } from './mentions.js';

const MAX_READ = 1024 * 1024;
/** Pictures the page can show, by their ending. An SVG is a text, and a page of its own: shown as code. */
const PICTURES: Record<string, string> = {
  ...{ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' },
  ...{ gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' },
};
const MAX_PICTURE = 8 * 1024 * 1024;
const BOM = '\uFEFF';

export type OpenedFile = {
  path: string;
  /** Why it cannot be changed here: the AI is at work in the copy, Craeftware's core, or not a plain text. */
  locked: 'busy' | 'core' | 'text' | null;
  /** What it is of; `picture` holds one as a data address. */
  kind: 'text' | 'picture' | 'other';
  content: string;
  picture?: string;
  /** Marks this very content: a save says what it was made on. */
  version: string;
};

const versionOf = (b: Buffer) => crypto.createHash('sha1').update(b).digest('hex');

/** A name as an AI writes it, without its line and the folder it stands in. */
export function named(text: string, roots: string[]): { path: string; line?: number } {
  const m = /^(.*?)(?::(\d+)(?:[-:–]\d+)*)?$/.exec(text.trim())!;
  let name = m[1]!.replace(/\\/g, '/');
  for (const root of roots) {
    const r = root.replace(/\\/g, '/').replace(/\/$/, '');
    if (name.toLowerCase().startsWith(`${r.toLowerCase()}/`)) name = name.slice(r.length + 1);
  }
  name = name.replace(/^(\.\/)+/, '');
  return { path: name, ...(m[2] ? { line: Number(m[2]) } : {}) };
}

/** The real place of a file of the folder, or null: outside it, behind a link, a folder, not there. */
export function placeOf(root: string, rel: string): string | null {
  if (!rel || path.isAbsolute(rel) || /^[a-z]:/i.test(rel)) return null;
  const at = path.resolve(root, rel);
  const back = path.relative(root, at);
  if (!back || back.startsWith('..') || path.isAbsolute(back)) return null;
  if (back.split(path.sep).some((p) => p.toLowerCase() === '.git')) return null;
  try {
    if (!fs.lstatSync(at).isFile()) return null;
    const real = path.relative(fs.realpathSync.native(root), fs.realpathSync.native(at));
    return real.startsWith('..') || path.isAbsolute(real) ? null : at;
  } catch {
    return null;
  }
}

/** Which file is meant: the one there, or those whose path ends that way. Secrets are not opened here. */
export function meant(root: string, name: string, files: () => string[]): string[] {
  if (isSecretFile(name)) return [];
  if (placeOf(root, name)) return [path.relative(root, path.resolve(root, name)).split(path.sep).join('/')];
  const tail = `/${name.toLowerCase()}`;
  return files()
    .filter((f) => `/${f.toLowerCase()}`.endsWith(tail))
    .slice(0, 20);
}

export function openFile(root: string, rel: string, busy: boolean): OpenedFile {
  const at = placeOf(root, rel);
  if (!at || isSecretFile(rel)) throw new FileError(404, 'file_unknown');
  const { size } = fs.statSync(at);
  const ending = path.extname(rel).slice(1).toLowerCase();
  const type = PICTURES[ending];
  const base = { path: rel, content: '', version: '' };
  if (size > (type ? MAX_PICTURE : MAX_READ)) return { ...base, locked: 'text', kind: 'other' };
  const bytes = fs.readFileSync(at);
  const version = versionOf(bytes);
  if (type)
    return {
      ...{ ...base, version, locked: 'text', kind: 'picture' },
      picture: `data:${type};base64,${bytes.toString('base64')}`,
    };
  const text = bytes.toString('utf8');
  // written in another encoding, a save would spoil it
  if (bytes.includes(0) || !Buffer.from(text, 'utf8').equals(bytes))
    return { ...base, version, locked: 'text', kind: 'other' };
  const locked = busy ? 'busy' : isReadOnly(root, rel) ? 'core' : null;
  return { ...base, version, locked, kind: 'text', content: text.replace(BOM, '') };
}

/** Saves over the content the person had before them, never over another. */
export function saveFile(root: string, rel: string, content: string, version: string): OpenedFile {
  const now = openFile(root, rel, false);
  if (now.locked === 'core') throw new FileError(403, 'file_core');
  if (now.locked) throw new FileError(403, 'file_forbidden');
  if (now.version !== version) throw new FileError(409, 'file_changed');
  const at = placeOf(root, rel)!;
  const marked = fs.readFileSync(at, 'utf8').startsWith(BOM) && !content.startsWith(BOM);
  fs.writeFileSync(at, marked ? BOM + content : content);
  return openFile(root, rel, false);
}

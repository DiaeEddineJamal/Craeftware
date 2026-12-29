/*
 * A project's instructions for everyone (DECISIONS.md D197): AGENTS.md, a file of the project that is committed with
 * it. Codex reads it by itself; Claude Code reads CLAUDE.md, which a line sends there. In a template project CLAUDE.md
 * is Craeftware's and fingerprinted, so it is never written: until it has that line, Sinopis tells Claude Code itself.
 * With it, the notes Claude Code keeps in its own folder: shown, never changed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { claudeFolderName } from './ai-import.js';
import { hash, MemoryError } from './memory.js';
import { replaceFile } from './replace.js';

const FILE = 'AGENTS.md';
const MAX = 20_000;
const POINTS = /(?:^|\s)@(?:\.\/)?AGENTS\.md(?![\w./-])/m;

/** A file of the project as text, '' when it has none; `at`: the file itself, wherever a link leads. */
function own(root: string, name: string): { at: string; text: string; there: boolean } {
  const file = path.join(root, name);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })) return { at: file, text: '', there: false };
  let at: string;
  try {
    at = fs.realpathSync(file);
  } catch {
    throw new MemoryError(409, 'everyone_link');
  }
  const inside = path.relative(fs.realpathSync(root), at);
  // a link that leaves the project: what it leads to is not the project's
  if (inside.startsWith('..') || path.isAbsolute(inside) || !fs.statSync(at).isFile())
    throw new MemoryError(409, 'everyone_link');
  return { at, text: fs.readFileSync(at, 'utf8'), there: true };
}

export type Everyone = {
  text: string;
  /** What it was read as, to say that it changed since. */
  version: string;
  /** Whether Claude Code reads it by itself. */
  claude: boolean;
};

export function readEveryone(root: string): Everyone {
  const agents = own(root, FILE);
  let claude = false;
  try {
    const c = own(root, 'CLAUDE.md');
    claude = c.there && (c.at === agents.at || POINTS.test(c.text));
  } catch {
    /* a link out of the project: not ours to follow */
  }
  return { text: agents.text, version: hash(agents.text), claude };
}

/** Saves them; `template`: CLAUDE.md is Craeftware's there. Refused when the file changed since it was read. */
export function saveEveryone(root: string, text: unknown, version: unknown, template: boolean): Everyone {
  const t = String(text ?? '');
  if (t.length > MAX) throw new MemoryError(400, 'everyone_too_long');
  const now = readEveryone(root);
  if (version !== now.version) throw new MemoryError(409, 'everyone_changed');
  const agents = own(root, FILE);
  // the file's own line endings
  const eol = (was: string, s: string) => (was.includes('\r\n') ? s.replace(/\r?\n/g, '\r\n') : s);
  if (t !== agents.text) replaceFile(agents.at, eol(agents.text, t));
  if (t.trim() && !now.claude && !template) {
    const c = own(root, 'CLAUDE.md');
    const line = `@${FILE}\n`;
    replaceFile(c.at, eol(c.text, c.text.trim() ? `${c.text.trimEnd()}\n\n${line}` : line));
  }
  return readEveryone(root);
}

/** What Claude Code has to be told of them: nothing when it reads them by itself. */
export function toldToClaude(root: string): string {
  try {
    const e = readEveryone(root);
    return e.claude ? '' : e.text.trim();
  } catch {
    return '';
  }
}

export type OwnNote = { name: string; text: string };
/** Claude Code's own files: what the person wrote for all their projects, and what it noted of this one. */
export function claudeNotes(root: string, home: string): OwnNote[] {
  const out: OwnNote[] = [];
  const add = (name: string, file: string) => {
    try {
      const text = fs.readFileSync(file, 'utf8').slice(0, MAX);
      if (text.trim()) out.push({ name, text });
    } catch {
      /* not there */
    }
  };
  add('CLAUDE.md', path.join(home, 'CLAUDE.md'));
  const folder = path.join(home, 'projects', claudeFolderName(root), 'memory');
  let names: string[] = [];
  try {
    names = fs.readdirSync(folder).filter((f) => /\.md$/i.test(f));
  } catch {
    /* none for this project */
  }
  // its index first, then each note
  names.sort((a, b) => Number(b === 'MEMORY.md') - Number(a === 'MEMORY.md') || a.localeCompare(b));
  for (const f of names.slice(0, 100)) add(f, path.join(folder, f));
  return out;
}

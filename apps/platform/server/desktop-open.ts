/*
 * A file or a folder opened in the person's own programs (DECISIONS.md D188): the code editor this computer has, at
 * a line, or its file manager. No shell in between: a file of somebody else's branch can have any name.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export type Editor = { name: string; exe: string; first?: string[] };
/** The editors that take `--goto file:line`, by their command and their Windows program. */
const EDITORS = [
  { name: 'VS Code', command: 'code', exe: 'Code.exe' },
  // it opens its agents' window otherwise, without the file; a window of its own, since that one cannot show it. Never
  // the file's folder with it: Cursor runs what a folder asks for, and nobody has read an AI's copy yet
  { name: 'Cursor', command: 'cursor', exe: 'Cursor.exe', first: ['--classic', '--new-window'] },
  { name: 'Windsurf', command: 'windsurf', exe: 'Windsurf.exe' },
];

/** On Windows the command is a script beside the program: the program itself is started. */
export function editorIn(found: string[], exe: string, windows = process.platform === 'win32'): string | null {
  if (!windows) return found[0] ?? null;
  for (const at of found)
    for (const up of ['..', path.join('..', '..'), path.join('..', '..', '..')]) {
      const program = path.resolve(path.dirname(at), up, exe);
      if (fs.existsSync(program)) return program;
    }
  return null;
}

let known: { at: number; editor: Editor | null } | null = null;
/** The first editor this computer has; looked for again after a minute. */
export function editor(): Editor | null {
  if (known && Date.now() - known.at < 60_000) return known.editor;
  let editor: Editor | null = null;
  for (const e of EDITORS) {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [e.command], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const exe = editorIn((r.stdout ?? '').split(/\r?\n/).filter(Boolean), e.exe);
    if (r.status === 0 && exe) {
      editor = { name: e.name, exe, ...(e.first ? { first: e.first } : {}) };
      break;
    }
  }
  known = { at: Date.now(), editor };
  return editor;
}

/** Starts a program that goes on by itself; false when it cannot be. */
const start = (exe: string, args: string[], verbatim = false) =>
  new Promise<boolean>((resolve) => {
    const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: verbatim });
    child.on('error', () => resolve(false));
    child.on('spawn', () => {
      child.unref();
      resolve(true);
    });
  });

export const editorArgs = (e: Pick<Editor, 'first'>, file: string, line?: number) => [
  ...(e.first ?? []),
  ...['--goto', line ? `${file}:${line}` : file],
];
export const openInEditor = async (file: string, line?: number) => {
  const e = editor();
  return !!e && start(e.exe, editorArgs(e, file, line));
};

export const showInFolder = (file: string) =>
  process.platform === 'win32'
    ? // Explorer reads its own command line: the name in quotes, which none can hold
      start('explorer.exe', [`/select,"${file}"`], true)
    : process.platform === 'darwin'
      ? start('open', ['-R', file])
      : start('xdg-open', [path.dirname(file)]);

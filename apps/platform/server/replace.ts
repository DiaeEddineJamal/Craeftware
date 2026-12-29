/*
 * What the platform keeps in files of its own. Written whole, then put in place (DECISIONS.md D157): a reader sees
 * the old text or the new one. On Windows the second step is refused (EPERM) while anything has the file open,
 * another platform on the same home folder or an antivirus for example, for an instant: it is tried again for up to
 * two seconds. Reading is as careful (D202): a file that cannot be read is never taken for one that is not there,
 * or the next save would write the empty version over it.
 */
import fs from 'node:fs';

const pause = new Int32Array(new SharedArrayBuffer(4));
const HELD = ['EPERM', 'EACCES', 'EBUSY'];
const codeOf = (e: unknown) => (e as NodeJS.ErrnoException).code ?? '';

/** Something another program may refuse for an instant, tried again for up to two seconds. */
function insist<T>(what: () => T): T {
  for (const end = Date.now() + 2000; ;)
    try {
      return what();
    } catch (e) {
      if (!HELD.includes(codeOf(e)) || Date.now() > end) throw e;
      Atomics.wait(pause, 0, 0, 5);
      // Windows ends every wait on the same clock tick, so another program that waits too would have the file open at
      // each try: a moment more, never the same, tries between two ticks
      for (const past = performance.now() + Math.random() * 8; performance.now() < past;);
    }
}

export function replaceFile(file: string, text: string, options: { mode?: number } = {}) {
  const part = `${file}.tmp`;
  const to = fs.openSync(part, 'w', options.mode);
  try {
    fs.writeFileSync(to, text);
    // on the disk before it takes the place of the good one: a power cut could leave it empty (D202)
    fs.fsyncSync(to);
  } finally {
    fs.closeSync(to);
  }
  insist(() => fs.renameSync(part, file));
}

/** A file's text; it throws when the file is not there, or stays out of reach. */
export const readText = (file: string): string => insist(() => fs.readFileSync(file, 'utf8'));

/** The copy `keepLast` makes of a file. */
const lastOf = (file: string) => `${file}.last`;

/** Keeps the file as it is now beside it, before it changes: what `readSaved` goes back to if it is damaged. */
export function keepLast(file: string) {
  try {
    fs.copyFileSync(file, lastOf(file));
  } catch {
    // the first save, or a disk that refuses a second file: the save itself says so
  }
}

/** Removes a file and the copy `keepLast` made of it. */
export function dropSaved(file: string) {
  fs.rmSync(file, { force: true });
  fs.rmSync(lastOf(file), { force: true });
}

/**
 * What a JSON file of ours holds (D202): `none` only when it is not there. One that cannot be read throws, and
 * nothing is saved over it. One that is damaged is set aside under another name, and its last good copy, when there
 * is one, takes its place.
 */
export function readSaved<T>(file: string, none: T): T {
  let text: string;
  try {
    text = readText(file);
  } catch (e) {
    if (codeOf(e) === 'ENOENT') return none;
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch {
    insist(() => fs.renameSync(file, `${file}.damaged-${Date.now()}`));
    console.error(`${file} was damaged: it is kept beside, under another name.`);
  }
  try {
    const last = readText(lastOf(file));
    const saved: T = JSON.parse(last);
    replaceFile(file, last);
    return saved;
  } catch {
    return none;
  }
}

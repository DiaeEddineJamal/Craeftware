/*
 * Writes a file whole, then puts it in place (DECISIONS.md D157): a reader sees the old text or the new one.
 * On Windows the second step is refused (EPERM) while anything has the file open, another platform on the same
 * home folder or an antivirus for example, for an instant: it is tried again for up to two seconds.
 */
import fs from 'node:fs';

const pause = new Int32Array(new SharedArrayBuffer(4));

export function replaceFile(file: string, text: string, options: fs.WriteFileOptions = {}) {
  const part = `${file}.tmp`;
  fs.writeFileSync(part, text, options);
  for (const end = Date.now() + 2000; ;)
    try {
      return fs.renameSync(part, file);
    } catch (e) {
      const { code } = e as NodeJS.ErrnoException;
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '') || Date.now() > end) throw e;
      Atomics.wait(pause, 0, 0, 5);
    }
}

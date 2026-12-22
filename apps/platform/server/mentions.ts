/*
 * Naming a file in a message with @ (DECISIONS.md D156): the paths offered, and how they reach the AI. The
 * path goes, never the contents: Claude Code would read a file named with @ into the request by itself, so
 * the @ is taken off on the way and the AI opens the file if it needs it.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Files that hold secrets: never offered. */
export const isSecretFile = (file: string) =>
  /^(\.env(\..+)?|\.npmrc|\.netrc|\.pgpass|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519)|(credentials|secrets?)(\.[\w-]+)?|.+\.(pem|key|p12|pfx|jks|keystore|kdbx))$/i.test(
    path.basename(file),
  ) && !/^\.env\.(example|sample|template)$/i.test(path.basename(file));

/** The files a few typed letters mean: those whose name starts with them, then holds them, then whose path does. */
export function matching(files: string[], typed: string, max = 8): string[] {
  const q = typed.toLowerCase().replace(/\\/g, '/');
  if (!q) return [];
  const rank = (file: string) => {
    const full = file.toLowerCase();
    const name = full.slice(full.lastIndexOf('/') + 1);
    return name.startsWith(q) ? 0 : name.includes(q) ? 1 : full.startsWith(q) ? 2 : full.includes(q) ? 3 : 4;
  };
  return files
    .map((file) => ({ file, rank: rank(file) }))
    .filter((x) => x.rank < 4)
    .sort((a, b) => a.rank - b.rank || a.file.length - b.file.length || a.file.localeCompare(b.file))
    .slice(0, max)
    .map((x) => x.file);
}

/** A message with its @paths as plain paths, for those that name something in the working copy. */
export function plainPaths(text: string, copy: string): string {
  return text.replace(/(^|\s)@(?:"([^"\n]+)"|([^\s@"]+))/g, (whole, space: string, quoted?: string, bare?: string) => {
    const end = bare ? /[.,;:!?)\]]*$/.exec(bare)![0] : '';
    const file = quoted ?? bare!.slice(0, bare!.length - end.length);
    const full = path.resolve(copy, file);
    if (!file || !full.startsWith(copy + path.sep) || !fs.existsSync(full)) return whole;
    return `${space}\`${file}\`${end}`;
  });
}

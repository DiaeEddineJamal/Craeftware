/*
 * What each Apply of a conversation took from the AI (DECISIONS.md D179): every file as the working copy started
 * and as the AI left it, apart from what the project held. A pull request is made again from all of them, so it
 * needs the earlier ones too, which Undo no longer keeps. Kept in the platform's home, a content once, and gone
 * with the conversation.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** `removed`: it deleted the file (D206). */
type Kind = { path: string; executable?: boolean; removed?: true };
export type Applied = Kind & { before: Buffer | null; after: Buffer | null };
type Line = Kind & { before: string | null; after: string | null };

const ID = /^[0-9a-f]+$/;

export function createApplied(homeDir: string) {
  const dirOf = (pid: string, cid: string) => path.join(homeDir, 'applies', pid, cid);
  const fileOf = (pid: string, cid: string, name: string) => {
    if (![pid, cid, name].every((x) => ID.test(x))) throw new Error('applied');
    return path.join(dirOf(pid, cid), name);
  };
  return {
    add(pid: string, cid: string, id: string, files: Applied[]) {
      const keep = (b: Buffer | null) => {
        if (!b) return null;
        const name = crypto.createHash('sha1').update(b).digest('hex');
        const file = fileOf(pid, cid, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        if (!fs.existsSync(file)) fs.writeFileSync(file, b);
        return name;
      };
      const lines: Line[] = files.map((f) => ({ ...f, before: keep(f.before), after: keep(f.after) }));
      const list = `${fileOf(pid, cid, id)}.json`;
      fs.mkdirSync(path.dirname(list), { recursive: true });
      fs.writeFileSync(list, JSON.stringify(lines));
    },
    /** An Apply's files; null when they are not there, whole, any more. */
    read(pid: string, cid: string, id: string): Applied[] | null {
      try {
        const lines = JSON.parse(fs.readFileSync(`${fileOf(pid, cid, id)}.json`, 'utf8')) as Line[];
        const get = (name: string | null) => (name ? fs.readFileSync(fileOf(pid, cid, name)) : null);
        return lines.map((l) => ({ ...l, before: get(l.before), after: get(l.after) }));
      } catch {
        return null;
      }
    },
    forget: (pid: string, cid: string) => {
      if (ID.test(pid) && ID.test(cid)) fs.rmSync(dirOf(pid, cid), { recursive: true, force: true });
    },
  };
}

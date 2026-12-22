/*
 * The Atelier's shared context for a project (DECISIONS.md D115), the same for Claude Code and Codex:
 *   - instructions the person writes, given to every request;
 *   - memory: short notes the AI saves by itself (a "MEMORY: …" line in its reply, as Claude's desktop
 *     app saves memories) or the person adds; every note can be edited or deleted.
 * Kept in the platform's data (home/atelier/<project>/), never in the client's repository.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type MemoryNote = { id: string; text: string; at: string; by: 'ai' | 'you' };

const MAX_NOTE = 400;
const MAX_NOTES = 200;
const MAX_INSTRUCTIONS = 8000;

/** What an AI's session was told of the instructions and the memory (D141), as short hashes. */
export type KnownMemory = { instructions: string; notes: Record<string, string> };
export const hash = (text: string) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);

export class MemoryError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function createMemory(homeDir: string) {
  const dirOf = (projectId: string) => {
    if (!/^[\w-]+$/.test(projectId)) throw new MemoryError(404, 'project_unknown');
    return path.join(homeDir, 'atelier', projectId);
  };
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', text);
    fs.renameSync(file + '.tmp', file);
  };
  const notesFile = (id: string) => path.join(dirOf(id), 'memory.json');
  const readNotes = (id: string): MemoryNote[] => {
    try {
      return JSON.parse(fs.readFileSync(notesFile(id), 'utf8'));
    } catch {
      return [];
    }
  };
  const saveNotes = (id: string, notes: MemoryNote[]) => write(notesFile(id), JSON.stringify(notes, null, 2) + '\n');
  const clean = (text: unknown) =>
    String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_NOTE);

  return {
    instructions(id: string): string {
      try {
        return fs.readFileSync(path.join(dirOf(id), 'instructions.md'), 'utf8');
      } catch {
        return '';
      }
    },
    setInstructions(id: string, text: unknown) {
      const t = String(text ?? '');
      if (t.length > MAX_INSTRUCTIONS) throw new MemoryError(400, 'instructions_too_long');
      write(path.join(dirOf(id), 'instructions.md'), t);
      return t;
    },
    notes: readNotes,
    add(id: string, text: unknown, by: MemoryNote['by']): MemoryNote | null {
      const t = clean(text);
      if (!t) throw new MemoryError(400, 'memory_empty');
      const notes = readNotes(id);
      // the same thing remembered twice is kept once
      if (notes.some((n) => n.text.toLowerCase() === t.toLowerCase())) return null;
      const note: MemoryNote = { id: crypto.randomBytes(5).toString('hex'), text: t, at: new Date().toISOString(), by };
      saveNotes(id, [...notes, note].slice(-MAX_NOTES));
      return note;
    },
    update(id: string, noteId: string, text: unknown): MemoryNote {
      const t = clean(text);
      if (!t) throw new MemoryError(400, 'memory_empty');
      const notes = readNotes(id);
      const note = notes.find((n) => n.id === noteId);
      if (!note) throw new MemoryError(404, 'memory_unknown');
      note.text = t;
      saveNotes(id, notes);
      return note;
    },
    remove(id: string, noteId: string) {
      saveNotes(
        id,
        readNotes(id).filter((n) => n.id !== noteId),
      );
    },
    /** What every request is given, before the conversation: the instructions, then the memory. */
    contextFor(id: string): string {
      const parts: string[] = [];
      const instructions = this.instructions(id).trim();
      if (instructions) parts.push(`The person's instructions for this project:\n${instructions}\n`);
      const notes = readNotes(id);
      if (notes.length)
        parts.push(
          `What you remember about this project and the person:\n${notes.map((n) => `- ${n.text}`).join('\n')}\n`,
        );
      return parts.length ? parts.join('\n') + '\n' : '';
    },
    /** What an AI given `contextFor` now knows (D141): kept with its session, to tell it only what changes. */
    known(id: string): KnownMemory {
      return {
        instructions: hash(this.instructions(id).trim()),
        notes: Object.fromEntries(readNotes(id).map((n) => [n.id, hash(n.text)])),
      };
    },
    noteKnown: (n: MemoryNote): Record<string, string> => ({ [n.id]: hash(n.text) }),
    /** What changed in the instructions and memory since an AI last knew them: empty when nothing did. */
    newsFor(id: string, known: KnownMemory): string {
      const parts: string[] = [];
      const instructions = this.instructions(id).trim();
      if (hash(instructions) !== known.instructions)
        parts.push(
          instructions
            ? `The person changed their instructions for this project. They are now:\n${instructions}\n`
            : 'The person removed their instructions for this project.\n',
        );
      const notes = readNotes(id);
      const now = new Map(notes.map((n) => [n.id, hash(n.text)]));
      const added = notes.filter((n) => !(n.id in known.notes));
      const list = (all: MemoryNote[]) => all.map((n) => `- ${n.text}`).join('\n');
      if (Object.entries(known.notes).some(([note, text]) => now.get(note) !== text))
        parts.push(
          notes.length
            ? `Your memory of this project and the person was edited. It is now:\n${list(notes)}\n`
            : 'Your memory of this project and the person was emptied.\n',
        );
      else if (added.length) parts.push(`New in your memory of this project and the person:\n${list(added)}\n`);
      return parts.length ? parts.join('\n') + '\n' : '';
    },
  };
}
export type Memory = ReturnType<typeof createMemory>;

/** The rule that lets both CLIs save memory by themselves. */
export const MEMORY_RULE =
  '- When you learn something worth remembering for later requests (a preference, a decision, a fact about this project), add a line "MEMORY: <the note>" at the end of your reply, one per note, short. Never put secrets in memory.\n';

/** A reply's memory lines, and the reply without them. */
export function memoryLines(text: string): { notes: string[]; rest: string } {
  const notes: string[] = [];
  const rest = text
    .split(/\r?\n/)
    .filter((line) => {
      const m = /^\s*MEMORY:\s*(.+)$/.exec(line);
      if (m) notes.push(m[1]!.trim());
      return !m;
    })
    .join('\n')
    .trim();
  return { notes, rest };
}

/** Files attached to Atelier messages (D116), kept per project: saved, then found again by id. */
export function createUploads(homeDir: string) {
  const dirOf = (projectId: string) => {
    if (!/^[\w-]+$/.test(projectId)) throw new MemoryError(404, 'project_unknown');
    return path.join(homeDir, 'atelier', projectId, 'uploads');
  };
  return {
    save(projectId: string, name: string, bytes: Buffer) {
      if (!bytes.length || bytes.length > 25 * 1024 * 1024) throw new MemoryError(400, 'upload_size');
      const safe =
        name
          .replace(/[^\w.-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(-80) || 'file';
      const id = `${crypto.randomBytes(4).toString('hex')}-${safe}`;
      fs.mkdirSync(dirOf(projectId), { recursive: true });
      fs.writeFileSync(path.join(dirOf(projectId), id), bytes);
      return { upload: id, name: safe, size: bytes.length };
    },
    /** An image an AI generated, kept beside the uploads (D116): its id. */
    keep(projectId: string, file: string) {
      return this.save(projectId, path.basename(file), fs.readFileSync(file)).upload;
    },
    /** A kept file's path, if it exists. */
    file(projectId: string, id: string) {
      if (!/^[0-9a-f]{8}-[\w.-]+$/.test(id)) return null;
      const f = path.join(dirOf(projectId), id);
      return fs.existsSync(f) ? f : null;
    },
    /** The files of a request, by id, that exist. */
    pick(projectId: string, ids: unknown): { path: string; name: string; image: boolean }[] {
      if (!Array.isArray(ids)) return [];
      return ids
        .map(String)
        .filter((id) => /^[0-9a-f]{8}-[\w.-]+$/.test(id))
        .map((id) => ({
          path: path.join(dirOf(projectId), id),
          name: id.slice(9),
          image: /\.(png|jpe?g|gif|webp)$/i.test(id),
        }))
        .filter((f) => fs.existsSync(f.path));
    },
  };
}

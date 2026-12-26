/*
 * The Atelier's shared context for a project (DECISIONS.md D115), the same for Claude Code and Codex:
 *   - instructions the person writes, given to every request;
 *   - memory: short notes the AI saves by itself (a "MEMORY: …" line in its reply, as Claude's desktop
 *     app saves memories) or the person adds; every note can be edited or deleted.
 * Kept in the platform's data (home/atelier/<project>/), never in the client's repository.
 * One memory more is for every project (D197): an AI only proposes a note there, and the person keeps it or not.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { replaceFile } from './replace.js';

export type MemoryNote = { id: string; text: string; at: string; by: 'ai' | 'you' };

const MAX_NOTE = 400;
const MAX_NOTES = 200;
const MAX_INSTRUCTIONS = 8000;

/** What an AI's session was told of the instructions and the memory (D141), as short hashes. */
export type KnownMemory = {
  instructions: string;
  notes: Record<string, string>;
  /** The memory of every project, and the project's instructions for everyone when it was told them (D197). */
  shared?: Record<string, string>;
  everyone?: string;
};
/** The memory of every project, in the place of a project's id. */
export const ALL = 'all-projects';
/** A note an AI would keep for every project, until the person says. */
export type Proposal = { id: string; text: string; at: string; project: string; conversation: string };
const MAX_PROPOSALS = 50;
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
    replaceFile(file, text);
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

  const proposalsFile = path.join(homeDir, 'atelier', ALL, 'proposals.json');
  type Proposals = { waiting: Proposal[]; refused: string[] };
  const readProposals = (): Proposals => {
    try {
      return JSON.parse(fs.readFileSync(proposalsFile, 'utf8'));
    } catch {
      return { waiting: [], refused: [] };
    }
  };
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const list = (notes: MemoryNote[]) => notes.map((n) => `- ${n.text}`).join('\n');
  const hashes = (notes: MemoryNote[]) => Object.fromEntries(notes.map((n) => [n.id, hash(n.text)]));
  /** What changed in one memory since an AI knew it. */
  const changed = (what: string, notes: MemoryNote[], known: Record<string, string>): string[] => {
    const now = new Map(notes.map((n) => [n.id, hash(n.text)]));
    if (Object.entries(known).some(([note, text]) => now.get(note) !== text))
      return [
        notes.length
          ? `Your memory of ${what} was edited. It is now:\n${list(notes)}\n`
          : `Your memory of ${what} was emptied.\n`,
      ];
    const added = notes.filter((n) => !(n.id in known));
    return added.length ? [`New in your memory of ${what}:\n${list(added)}\n`] : [];
  };
  const HERE = 'this project and the person';
  const EVERYWHERE = 'the person, for every project';

  return {
    proposals: () => readProposals().waiting,
    /** An AI would keep this for every project: asked once, and not again when it was refused or is known. */
    propose(text: unknown, from: { project: string; conversation: string }): Proposal | null {
      const t = clean(text);
      const p = readProposals();
      if (!t || p.refused.includes(hash(t.toLowerCase()))) return null;
      if ([...p.waiting, ...readNotes(ALL), ...readNotes(from.project)].some((n) => same(n.text, t))) return null;
      const one: Proposal = {
        id: crypto.randomBytes(5).toString('hex'),
        text: t,
        at: new Date().toISOString(),
        ...from,
      };
      write(proposalsFile, JSON.stringify({ ...p, waiting: [...p.waiting, one].slice(-MAX_PROPOSALS) }, null, 2));
      return one;
    },
    /** The person's word on one: kept for every project, for its own project only, or not at all. */
    settle(id: string, keep: 'all' | 'project' | 'no') {
      const p = readProposals();
      const one = p.waiting.find((x) => x.id === id);
      if (!one) throw new MemoryError(404, 'memory_unknown');
      if (keep !== 'no') this.add(keep === 'all' ? ALL : one.project, one.text, 'ai');
      const refused = keep === 'no' ? [...p.refused, hash(one.text.toLowerCase())].slice(-500) : p.refused;
      write(proposalsFile, JSON.stringify({ waiting: p.waiting.filter((x) => x !== one), refused }, null, 2));
    },
    /** From one memory to another; one the other already has is only taken out of the first. */
    move(from: string, to: string, noteId: string) {
      const note = readNotes(from).find((n) => n.id === noteId);
      if (!note) throw new MemoryError(404, 'memory_unknown');
      const there = readNotes(to);
      if (!there.some((n) => same(n.text, note.text))) saveNotes(to, [...there, note].slice(-MAX_NOTES));
      this.remove(from, noteId);
    },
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
      if (notes.some((n) => same(n.text, t))) return null;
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
    /**
     * What every request is given, before the conversation: the instructions, then the memory. `everyone`: the
     * project's instructions for everyone, for an AI that does not read their file by itself (D197).
     */
    contextFor(id: string, everyone = ''): string {
      const parts: string[] = [];
      if (everyone) parts.push(`The project's instructions for everyone (AGENTS.md):\n${everyone}\n`);
      const instructions = this.instructions(id).trim();
      if (instructions) parts.push(`The person's instructions for this project:\n${instructions}\n`);
      const shared = readNotes(ALL);
      if (shared.length) parts.push(`What you remember about ${EVERYWHERE}:\n${list(shared)}\n`);
      const notes = readNotes(id);
      if (notes.length) parts.push(`What you remember about ${HERE}:\n${list(notes)}\n`);
      return parts.length ? parts.join('\n') + '\n' : '';
    },
    /** What an AI given `contextFor` now knows (D141): kept with its session, to tell it only what changes. */
    known(id: string, everyone = ''): KnownMemory {
      return {
        instructions: hash(this.instructions(id).trim()),
        notes: hashes(readNotes(id)),
        shared: hashes(readNotes(ALL)),
        everyone: hash(everyone),
      };
    },
    noteKnown: (n: MemoryNote): Record<string, string> => ({ [n.id]: hash(n.text) }),
    /** What changed in the instructions and memory since an AI last knew them: empty when nothing did. */
    newsFor(id: string, known: KnownMemory, everyone = ''): string {
      const parts: string[] = [];
      if (hash(everyone) !== (known.everyone ?? hash('')))
        parts.push(
          everyone
            ? `The project's instructions for everyone (AGENTS.md) are now:\n${everyone}\n`
            : "The project's instructions for everyone are now in its own files, or gone.\n",
        );
      const instructions = this.instructions(id).trim();
      if (hash(instructions) !== known.instructions)
        parts.push(
          instructions
            ? `The person changed their instructions for this project. They are now:\n${instructions}\n`
            : 'The person removed their instructions for this project.\n',
        );
      parts.push(...changed(EVERYWHERE, readNotes(ALL), known.shared ?? {}));
      parts.push(...changed(HERE, readNotes(id), known.notes));
      return parts.length ? parts.join('\n') + '\n' : '';
    },
  };
}
export type Memory = ReturnType<typeof createMemory>;

/** The rule that lets both CLIs save memory by themselves. */
export const MEMORY_RULE =
  '- When you learn something worth remembering for later requests (a preference, a decision, a fact about this project), add a line "MEMORY: <the note>" at the end of your reply, one per note, short. Something true of the person in every project they work on goes on a line "MEMORY FOR ALL: <the note>" instead: the person is asked before it is kept. Never put secrets in memory.\n';

/** A reply's memory lines, those for every project apart, and the reply without them. */
export function memoryLines(text: string): { notes: string[]; all: string[]; rest: string } {
  const notes: string[] = [];
  const all: string[] = [];
  const rest = text
    .split(/\r?\n/)
    .filter((line) => {
      const m = /^\s*MEMORY( FOR ALL)?:\s*(.+)$/.exec(line);
      if (m) (m[1] ? all : notes).push(m[2]!.trim());
      return !m;
    })
    .join('\n')
    .trim();
  return { notes, all, rest };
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

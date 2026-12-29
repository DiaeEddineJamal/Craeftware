/*
 * Chat, beside Code (DECISIONS.md D198): conversations with either AI about anything, with no project. For the
 * code that serves conversations they are those of one more project, `CHATS`, which no list of projects shows.
 *
 * Each chat has a folder of its own in the platform's data (home/chats/<chat>/files). An AI starts there with a
 * closed set of tools (ai.ts, `chat`), and what it leaves there is an artifact: kept with every version, whether an
 * AI or the person wrote it, apart from the working copy, which can go at any time.
 *
 * Chat also has its own memory, filled as the person talks, in notes under a topic; the memories of the projects
 * and the one of every project are not read here.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Change } from './ai.js';
import { createLooks, inLook, type Look, lookRule } from './client-look.js';
import { legible } from './office/text.js';
import { hash, type KnownMemory, MemoryError } from './memory.js';
import {
  type Format,
  formatsOf,
  kindOf,
  make,
  nameOf,
  OFFICE_RULES,
  problemOf,
  titleOf,
  wordsOf,
} from './office/index.js';
import type { Pictures } from './office/text.js';
import { readSaved, readText, replaceFile } from './replace.js';

/** In the place of a project's id, for every chat. */
export const CHATS = 'c4a75c4a75c4';

const ID = /^[0-9a-f]{12}$/;
/** The largest file kept as an artifact: they are texts, written by hand or by an AI. */
const MAX_ARTIFACT = 2 * 1024 * 1024;
const MAX_VERSIONS = 100;
/** What Codex, which opens no file in a chat, is given of them in its message. */
const MAX_INLINE = 60_000;

export type ArtifactVersion = { n: number; at: string; by: 'ai' | 'you'; turn?: string };
export type Artifact = {
  id: string;
  /** Its file, in the chat's folder. */
  path: string;
  title: string;
  updatedAt: string;
  versions: ArtifactVersion[];
};

export class ChatError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** A name for an artifact's file, inside the chat's folder and nowhere else. */
const safe = (file: string) =>
  !path.isAbsolute(file) &&
  !/^[a-z]:/i.test(file) &&
  file.split(/[\\/]/).every((p) => p && p !== '..' && p !== '.' && !p.startsWith('.'));

/** What a space's chats are given to read. */
export type SpaceFile = { upload: string; name: string; size: number };
export type Space = { id: string; name: string; at: string; instructions: string; files: SpaceFile[] };
const MAX_SPACE_FILES = 20;

/** A folder of the library. */
export type ArtifactFolder = { id: string; name: string; at: string; items: string[] };

export type ChatNote = { id: string; topic: string; text: string; at: string; by: 'ai' | 'you' };
type ChatMemory = {
  /** Kept, but neither read nor added to. */
  paused: boolean;
  /** Health, politics, religion and the like may be kept by an AI by itself. */
  sensitive: boolean;
  notes: ChatNote[];
};
type Has = { on: boolean; own: boolean };
const MAX_INSTRUCTIONS = 8000;
const MAX_NOTE = 400;
const MAX_NOTES = 200;
const MAX_TOPIC = 40;
/** Long numbers (cards, accounts, identity) and passwords are never kept by an AI. */
const PRIVATE =
  /\d(?:[ .-]?\d){8,}|\b[A-Z]{2}\d{2}[A-Z0-9]{10,}\b|password|passcode|mot de passe|كلمة (?:السر|المرور)/i;

const flat = (text: unknown, max: number) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** What an AI wrote on a MEMORY line of a chat: a note, or a change to one it was shown. */
export function memoryLine(line: string): { topic: string; text: string } | { id: string; text?: string } {
  const change = /^(FORGET|CHANGE)\s+([0-9a-f]{10})\b\s*:?\s*(.*)$/.exec(line.trim());
  if (change) return { id: change[2]!, ...(change[1] === 'CHANGE' && change[3] ? { text: change[3] } : {}) };
  const m = /^\[([^\]]+)\]\s*(.+)$/.exec(line.trim());
  return { topic: flat(m?.[1], MAX_TOPIC), text: flat(m ? m[2] : line, MAX_NOTE) };
}

const CHAT_RULES = `You are talking with a person in Sinopis's Chat. There is no project here: answer questions, write, think things through with them. Answer in the language they write in.
- Your folder is this chat's own. What the person will keep, reuse or change (a document, a page, a drawing, a table, a piece of code, about 15 lines or more) goes in a file there with a short clear name, and shows beside the chat as an artifact. Short answers, and what is only part of the conversation, stay in your reply. Do not repeat a file's content in the reply: say in a line what it is.
- To change an artifact, change its file; make a new file only for something new.
- Documents are Markdown (.md), beginning with a # title. Pages and small apps are one .html file with a <title>, its styles and scripts inside: they run with no network, no storage and no outside library, font or picture; a design, a dashboard with charts or an animation is one too, and an animation respects prefers-reduced-motion. Drawings, diagrams and whiteboards are .svg.
${OFFICE_RULES}- Never read or write outside this folder. You cannot run commands here.
- What your own program tells you of this computer (the git user, an email address, folders, the date of a file) is not something the person said: do not use it, mention it or remember it. What you know of them is what they say here, and your memory below when there is one.
- When the answer depends on something only the person can say, and guessing wrong would waste their time, ask with the ask_person tool, with two to four short options when the choices are clear, and wait. One question at a time, at most two before you begin. Do not ask what you can reasonably assume: say what you assumed instead.
- When the request needs a project's files changed, or commands run, say what you can do here, and end with one line, exactly: "NEEDS PROJECT: <in one short sentence, what would be done there>". The page then offers to carry on in Code.
`;
const CODEX_RULE =
  'You cannot open files here: the text of what is attached, and of the artifacts as they are now, is in the message. You can still write them.\n';
const PAST_RULE =
  'When the person refers to something said in another chat ("as we discussed", "that recipe from last week"), look for it with the past-chats tools before you answer. Do not mention them otherwise.\n';
const MEMORY_RULES = (sensitive: boolean) =>
  `- You have a memory of the person, kept from one chat to the next. When you learn something lasting about them that will help in other chats (what they do, what they prefer, what they work on), add at the end of your reply a line "MEMORY: [topic] note", one per note, short. Topics are one or two words, in their language; use an existing one when it fits. When a note is no longer true, "MEMORY: CHANGE <its id>: new text"; when they ask you to forget it, "MEMORY: FORGET <its id>". Keep nothing that only matters to this chat.
- Never keep identity, card or account numbers, addresses, phone numbers or passwords.${
    sensitive
      ? ''
      : ' Do not keep health, religion, politics, origins or private life either, unless they ask you to remember it.'
  }
`;

export function createChats(homeDir: string) {
  const base = path.join(homeDir, 'chats');
  const dirOf = (cid: string) => {
    if (!ID.test(cid)) throw new ChatError(404, 'conversation_unknown');
    return path.join(base, cid);
  };
  const rootOf = (cid: string) => {
    const root = path.join(dirOf(cid), 'files');
    fs.mkdirSync(root, { recursive: true });
    return root;
  };
  const list = (cid: string): Artifact[] => readSaved(path.join(dirOf(cid), 'artifacts.json'), []);
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    replaceFile(file, text);
  };
  const versionFile = (cid: string, id: string, n: number) => path.join(dirOf(cid), 'versions', `${id}.${n}`);
  /** As the page and the answers know them: what each is, its name, and what it can be taken as. */
  const seen = <A extends Artifact>(a: A) => ({
    ...a,
    kind: kindOf(a.path),
    name: nameOf(a.path),
    formats: formatsOf(a.path),
  });
  /** What was already said to be wrong, by its file: not said again while it stays as it is. */
  const said = new Map<string, string>();
  const madeDir = (cid: string) => path.join(dirOf(cid), 'made');
  const find = (cid: string, id: string) => {
    const a = list(cid).find((x) => x.id === id);
    if (!a) throw new ChatError(404, 'artifact_unknown');
    return a;
  };
  const read = (cid: string, id: string, n?: number) => {
    const a = find(cid, id);
    const v = n === undefined ? a.versions.at(-1)! : a.versions.find((x) => x.n === n);
    if (!v) throw new ChatError(404, 'artifact_unknown');
    try {
      return { artifact: a, n: v.n, text: fs.readFileSync(versionFile(cid, id, v.n), 'utf8') };
    } catch {
      throw new ChatError(404, 'artifact_unknown');
    }
  };
  /** One more version of a file of the chat, and the file itself; null when it is what is there already. */
  const save = (
    cid: string,
    file: string,
    text: string,
    from: Pick<ArtifactVersion, 'by' | 'turn'>,
  ): { id: string; n: number } | null => {
    const all = list(cid);
    const id = hash(file).slice(0, 10);
    let a = all.find((x) => x.id === id);
    const last = a?.versions.at(-1);
    if (last && read(cid, id).text === text) return null;
    const at = new Date().toISOString();
    if (!a) all.push((a = { id, path: file, title: '', updatedAt: at, versions: [] }));
    const n = (last?.n ?? 0) + 1;
    write(versionFile(cid, id, n), text);
    a.versions.push({ n, at, ...from });
    for (const old of a.versions.splice(0, Math.max(0, a.versions.length - MAX_VERSIONS)))
      fs.rmSync(versionFile(cid, id, old.n), { force: true });
    Object.assign(a, { title: titleOf(file, text), updatedAt: at });
    write(path.join(dirOf(cid), 'artifacts.json'), JSON.stringify(all, null, 2) + '\n');
    write(path.join(rootOf(cid), file), text);
    return { id, n };
  };

  /** The library's folders: each artifact in one at most, as `<chat>:<artifact>`. */
  const foldersFile = path.join(base, 'folders.json');
  const readFolders = (): ArtifactFolder[] => readSaved(foldersFile, []);
  const saveFolders = (all: ArtifactFolder[]) => write(foldersFile, JSON.stringify(all, null, 2) + '\n');
  const folders = {
    all: readFolders,
    make(name: unknown): ArtifactFolder {
      const n = flat(name, 80);
      if (!n) throw new ChatError(400, 'folder_name');
      const all = readFolders();
      if (all.length >= 200) throw new ChatError(400, 'folder_limit');
      const one = { id: crypto.randomBytes(5).toString('hex'), name: n, at: new Date().toISOString(), items: [] };
      saveFolders([...all, one]);
      return one;
    },
    rename(id: string, name: unknown) {
      const n = flat(name, 80);
      if (!n) throw new ChatError(400, 'folder_name');
      const all = readFolders();
      const one = all.find((f) => f.id === id);
      if (!one) throw new ChatError(404, 'folder_unknown');
      one.name = n;
      saveFolders(all);
    },
    /** Files artifacts in a folder, out of the one they were in; `null`: in none. */
    file(id: string | null, items: unknown) {
      const moved = (Array.isArray(items) ? items : [])
        .map(String)
        .filter((x) => /^[0-9a-f]{12}:[0-9a-f]{10}$/.test(x));
      const all = readFolders();
      if (id && !all.some((f) => f.id === id)) throw new ChatError(404, 'folder_unknown');
      for (const f of all) {
        f.items = f.items.filter((x) => !moved.includes(x));
        if (f.id === id) f.items.push(...new Set(moved));
      }
      saveFolders(all);
    },
    /** The folder alone: what was in it stays. */
    remove: (id: string) => saveFolders(readFolders().filter((f) => f.id !== id)),
  };

  /** What the person wants of both AIs in every chat (D207), as they wrote it. */
  const instructionsFile = path.join(base, 'instructions.md');
  const instructions = {
    read: () => (fs.existsSync(instructionsFile) ? readText(instructionsFile) : ''),
    set(text: unknown) {
      const t = String(text ?? '').trim();
      if (t.length > MAX_INSTRUCTIONS) throw new MemoryError(400, 'instructions_too_long');
      write(instructionsFile, t);
      return t;
    },
  };
  /** A memory in a file of its own: the person's, or a space's (D213). `toldFor`: what the person asks there. */
  const memoryIn = (memoryFile: string, toldFor: () => string, space = false) => {
    const what = space ? 'this space' : 'every chat';
    const readMemory = (): ChatMemory => ({
      ...{ paused: false, sensitive: false, notes: [] },
      ...readSaved<Partial<ChatMemory>>(memoryFile, {}),
    });
    const saveMemory = (m: ChatMemory) => (write(memoryFile, JSON.stringify(m, null, 2) + '\n'), m);
    const hashes = (notes: ChatNote[]) => Object.fromEntries(notes.map((n) => [n.id, hash(n.topic + n.text)]));
    const shown = (notes: ChatNote[]) => notes.map((n) => `- (${n.id}) [${n.topic}] ${n.text}`).join('\n');
    const add = (note: { topic?: unknown; text?: unknown }, by: ChatNote['by']): ChatNote | null => {
      const text = flat(note.text, MAX_NOTE);
      if (!text) throw new MemoryError(400, 'memory_empty');
      if (by === 'ai' && PRIVATE.test(text)) return null;
      const m = readMemory();
      if (m.notes.some((n) => n.text.toLowerCase() === text.toLowerCase())) return null;
      const topic = flat(note.topic, MAX_TOPIC);
      const like = m.notes.find((n) => n.topic.toLowerCase() === topic.toLowerCase())?.topic;
      const one: ChatNote = {
        id: crypto.randomBytes(5).toString('hex'),
        ...{ topic: like ?? topic, text, at: new Date().toISOString(), by },
      };
      saveMemory({ ...m, notes: [...m.notes, one].slice(-MAX_NOTES) });
      return one;
    };
    const memory = {
      read: readMemory,
      add,
      set(to: { paused?: unknown; sensitive?: unknown }) {
        const m = readMemory();
        if (typeof to.paused === 'boolean') m.paused = to.paused;
        if (typeof to.sensitive === 'boolean') m.sensitive = to.sensitive;
        return saveMemory(m);
      },
      update(id: string, to: { topic?: unknown; text?: unknown }) {
        const m = readMemory();
        const note = m.notes.find((n) => n.id === id);
        if (!note) throw new MemoryError(404, 'memory_unknown');
        if (to.text !== undefined && !flat(to.text, MAX_NOTE)) throw new MemoryError(400, 'memory_empty');
        if (to.text !== undefined) note.text = flat(to.text, MAX_NOTE);
        if (to.topic !== undefined) note.topic = flat(to.topic, MAX_TOPIC);
        saveMemory(m);
        return note;
      },
      remove(id: string) {
        const m = readMemory();
        saveMemory({ ...m, notes: m.notes.filter((n) => n.id !== id) });
      },
      /** Every note gone; what the person chose for it stays. */
      reset: () => saveMemory({ ...readMemory(), notes: [] }),
      /** What the AI wrote on its MEMORY lines, done; and what the person is told of it. */
      learn(lines: string[]): { kept: string[]; gone: string[] } {
        const [kept, gone]: [string[], string[]] = [[], []];
        if (readMemory().paused) return { kept, gone };
        for (const line of lines) {
          const said = memoryLine(line);
          if (!('id' in said)) {
            const one = said.text ? add(said, 'ai') : null;
            if (one) kept.push(one.text);
            continue;
          }
          const was = readMemory().notes.find((n) => n.id === said.id);
          if (!was) continue;
          if (!said.text) {
            this.remove(was.id);
            gone.push(was.text);
          } else if (!PRIVATE.test(said.text)) kept.push(this.update(was.id, { text: said.text }).text);
        }
        return { kept, gone };
      },
      /** `on`: whether this chat has the memory; `own`: whether it has the person's instructions. */
      contextFor({ on, own }: Has): string {
        const { notes, paused } = readMemory();
        const said = own ? toldFor() : '';
        return (
          (said ? `The person's instructions for ${what}:\n${said}\n\n` : '') +
          (on && !paused && notes.length
            ? `What you remember ${space ? 'in this space, from its other chats' : 'of the person, from other chats'} (use it when it helps, without saying so):\n${shown(notes)}\n\n`
            : '')
        );
      },
      known({ on, own }: Has): KnownMemory {
        const { notes, paused } = readMemory();
        return { instructions: hash(own ? toldFor() : ''), notes: on && !paused ? hashes(notes) : {} };
      },
      newsFor(has: Has, known: KnownMemory): string {
        const said = has.own ? toldFor() : '';
        if (hash(said) === known.instructions) return this.changed(has.on, known);
        return (
          (said
            ? `The person changed their instructions for ${what}. They are now:\n${said}\n\n`
            : `The person removed their instructions for ${what}.\n\n`) + this.changed(has.on, known)
        );
      },
      changed(on: boolean, known: KnownMemory): string {
        const { notes, paused } = readMemory();
        const now = on && !paused ? hashes(notes) : {};
        const same = (a: object, b: object) =>
          JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
        if (same(now, known.notes)) return '';
        return Object.keys(now).length
          ? `What you remember of the person changed. It is now:\n${shown(notes)}\n\n`
          : 'What you remembered of the person is no longer to be used.\n\n';
      },
    };
    return memory;
  };
  const memory = memoryIn(path.join(base, 'memory.json'), instructions.read);

  /** A client's or a subject's chats together (D213), with what they share: instructions, files, memory and a look. */
  const spacesFile = path.join(base, 'spaces.json');
  const readSpaces = (): Space[] => readSaved(spacesFile, []);
  const saveSpaces = (all: Space[]) => write(spacesFile, JSON.stringify(all, null, 2) + '\n');
  const spaces = {
    all: readSpaces,
    get(id: string): Space {
      const one = readSpaces().find((s) => s.id === id);
      if (!one) throw new ChatError(404, 'space_unknown');
      return one;
    },
    make(name: unknown): Space {
      const n = flat(name, 80);
      if (!n) throw new ChatError(400, 'space_name');
      const all = readSpaces();
      if (all.length >= 200) throw new ChatError(400, 'space_limit');
      const one: Space = {
        ...{ id: crypto.randomBytes(6).toString('hex'), name: n, at: new Date().toISOString() },
        ...{ instructions: '', files: [] },
      };
      saveSpaces([...all, one]);
      return one;
    },
    set(id: string, to: { name?: unknown; instructions?: unknown; files?: SpaceFile[] }): Space {
      const all = readSpaces();
      const one = all.find((s) => s.id === id);
      if (!one) throw new ChatError(404, 'space_unknown');
      if (to.name !== undefined) {
        const n = flat(to.name, 80);
        if (!n) throw new ChatError(400, 'space_name');
        one.name = n;
      }
      if (to.instructions !== undefined) {
        const t = String(to.instructions ?? '').trim();
        if (t.length > MAX_INSTRUCTIONS) throw new MemoryError(400, 'instructions_too_long');
        one.instructions = t;
      }
      if (to.files) {
        if (to.files.length > MAX_SPACE_FILES) throw new ChatError(400, 'space_files');
        one.files = to.files;
      }
      saveSpaces(all);
      return one;
    },
    /** The space alone, its memory and its look: its chats stay, on their own. */
    remove(id: string) {
      this.get(id);
      saveSpaces(readSpaces().filter((s) => s.id !== id));
      fs.rmSync(memoryOf(id), { force: true });
      looks.drop(id);
    },
    memory: (id: string) =>
      memoryIn(
        memoryOf(id),
        () => {
          const { name, instructions: own } = spaces.get(id);
          const mine = instructions.read();
          return [mine, own && `In the space ${JSON.stringify(name)}:\n${own}`].filter(Boolean).join('\n\n');
        },
        true,
      ),
  };
  const memoryOf = (id: string) => path.join(base, 'spaces', `${id}.json`);
  const looks = createLooks(path.join(base, 'looks'));

  return {
    rootOf,
    list: (cid: string) => list(cid).map(seen),
    read: (cid: string, id: string, n?: number) => {
      const r = read(cid, id, n);
      return { ...r, artifact: seen(r.artifact) };
    },
    /** One version as a file, made once. */
    async as(
      cid: string,
      id: string,
      n: number | undefined,
      format: Format,
      pictures: Pictures,
      look: Look | null = null,
    ) {
      const { artifact, n: of, text } = read(cid, id, n);
      const name = `${nameOf(artifact.path).replace(/\.\w+$/, '')}.${format === 'source' ? path.extname(artifact.path).slice(1) || 'txt' : format}`;
      const file = path.join(madeDir(cid), `${id}.${of}.${look ? `${look.id}.` : ''}${format}`);
      // what takes no time is always made anew
      const quick = !['docx', 'pptx', 'xlsx', 'pdf', 'png'].includes(format);
      if (!quick && fs.existsSync(file)) return { name, bytes: fs.readFileSync(file) };
      // its own text stays as its AI wrote it
      const dressed = ['source', 'md', 'csv'].includes(format) ? text : inLook(artifact.path, text, look);
      const bytes = await make(artifact.path, dressed, format, pictures, look?.accent && legible(look.accent));
      // deleted meanwhile: nothing of it is left behind
      if (!quick && fs.existsSync(versionFile(cid, id, of))) {
        fs.mkdirSync(madeDir(cid), { recursive: true });
        fs.writeFileSync(file, bytes);
      }
      return { name, bytes };
    },
    save,
    folders,
    memory,
    instructions,
    spaces,
    looks,
    /** The rules of a chat, for this AI. `memory` and `past`: whether it has them here; `look`: its client's (D212). */
    rules: (
      cli: 'claude' | 'codex',
      has: { memory: boolean; past: boolean },
      look: Look | null = null,
      from: typeof memory = memory,
    ) =>
      CHAT_RULES +
      (look ? lookRule(look) : '') +
      (cli === 'codex' ? CODEX_RULE : '') +
      (has.past ? PAST_RULE : '') +
      (has.memory && !from.read().paused ? MEMORY_RULES(from.read().sensitive) : ''),
    /**
     * What an answer left in its copy: a version for each file it made or changed. One that cannot be made into the
     * file it is for is not kept, and comes back as a problem for the AI, unless it is the last try.
     */
    keep(
      cid: string,
      turn: string,
      changes: Change[],
      copy: string | null,
      last = true,
    ): { made: { id: string; n: number }[]; problems: { name: string; text: string }[] } {
      const made: { id: string; n: number }[] = [];
      const problems: { name: string; text: string }[] = [];
      for (const c of copy ? changes : []) {
        if (c.kind === 'deleted' || !c.allowed || !safe(c.path)) continue;
        try {
          const at = path.join(copy!, c.path);
          if (fs.statSync(at).size > MAX_ARTIFACT) continue;
          const bytes = fs.readFileSync(at);
          // texts only: a picture an AI makes is shown in its answer
          if (!bytes.length || bytes.includes(0)) continue;
          const text = bytes.toString('utf8');
          const wrong = problemOf(c.path, text);
          if (wrong && !last) {
            const key = `${cid}:${c.path}`;
            if (said.get(key) !== hash(text)) problems.push({ name: nameOf(c.path), text: wrong });
            said.set(key, hash(text));
            continue;
          }
          const one = save(cid, c.path, text, { by: 'ai', turn });
          if (one) made.push(one);
        } catch {
          // gone, or not to be read
        }
      }
      return { made, problems };
    },
    /** The person's own version: their edit, or an earlier version brought back. */
    edit(cid: string, id: string, text: unknown, over: unknown) {
      const a = find(cid, id);
      const t = String(text ?? '');
      if (!t.trim() || Buffer.byteLength(t) > MAX_ARTIFACT) throw new ChatError(400, 'artifact_text');
      // written by an AI meanwhile: not over it without a word
      if (over !== a.versions.at(-1)!.n) throw new ChatError(409, 'artifact_moved');
      save(cid, a.path, t, { by: 'you' });
      return seen(find(cid, id));
    },
    /** An artifact and all its versions, for good; its file's name, to take out of the AI's copy too. */
    remove(cid: string, id: string): string {
      const a = find(cid, id);
      write(
        path.join(dirOf(cid), 'artifacts.json'),
        JSON.stringify(
          list(cid).filter((x) => x.id !== id),
          null,
          2,
        ) + '\n',
      );
      for (const v of a.versions) {
        fs.rmSync(versionFile(cid, id, v.n), { force: true });
        for (const f of a.versions.length && fs.existsSync(madeDir(cid)) ? fs.readdirSync(madeDir(cid)) : [])
          if (f.startsWith(`${id}.${v.n}.`)) fs.rmSync(path.join(madeDir(cid), f), { force: true });
      }
      fs.rmSync(path.join(rootOf(cid), a.path), { force: true });
      folders.file(null, [`${cid}:${id}`]);
      return a.path;
    },
    /** Every artifact, the last changed first, with its chat. */
    all: (cids: string[]) =>
      cids
        .flatMap((cid) =>
          list(cid).map(({ versions, ...a }) => ({
            ...seen({ ...a, versions }),
            chat: cid,
            versions: versions.length,
          })),
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    /**
     * The texts an AI needs in its message: what is in the Office files attached, which neither opens; and for Codex,
     * which opens nothing here, the other files and the artifacts, the last changed first.
     */
    inline(cid: string, cli: 'claude' | 'codex', files: { path: string; name: string; image: boolean }[]): string {
      let left = MAX_INLINE;
      const parts: string[] = [];
      const put = (what: string, text: string) => {
        if (left <= 0) return void parts.push(`${what}: too long to be given here.\n`);
        const cut = text.slice(0, left);
        left -= cut.length;
        parts.push(`${what}${cut.length < text.length ? ', its beginning' : ''}:\n<<<\n${cut}\n>>>\n`);
      };
      for (const f of files.filter((x) => !x.image)) {
        const office = /\.(docx|pptx|xlsx)$/i.test(f.name);
        if (cli === 'claude' && !office) continue;
        const bytes = fs.readFileSync(f.path);
        const words = office ? wordsOf(f.name, bytes) : null;
        if (words !== null) put(`The words of the attached file ${f.name}`, words);
        else if (office || bytes.includes(0) || /\.pdf$/i.test(f.name))
          parts.push(`The attached file ${f.name} is not a text: you cannot read it here. Say so.\n`);
        else put(`The attached file ${f.name}`, bytes.toString('utf8'));
      }
      if (cli === 'codex')
        for (const a of list(cid).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)))
          put(`The artifact ${a.path}, as it is now`, read(cid, a.id).text);
      return parts.length ? `${parts.join('\n')}\n` : '';
    },
    /** The artifacts of a chat, as they were before `until`, in another that starts from there. */
    fork(from: string, to: string, until?: string) {
      const then = list(from).flatMap((a) => {
        const versions = a.versions.filter((v) => !until || v.at < until);
        return versions.length ? [{ ...a, versions, updatedAt: versions.at(-1)!.at }] : [];
      });
      for (const a of then) {
        for (const v of a.versions) write(versionFile(to, a.id, v.n), read(from, a.id, v.n).text);
        const { text } = read(from, a.id, a.versions.at(-1)!.n);
        a.title = titleOf(a.path, text);
        write(path.join(rootOf(to), a.path), text);
      }
      if (then.length) write(path.join(dirOf(to), 'artifacts.json'), JSON.stringify(then, null, 2) + '\n');
    },
    forget: (cid: string) => fs.rmSync(dirOf(cid), { recursive: true, force: true }),
  };
}
export type Chats = ReturnType<typeof createChats>;

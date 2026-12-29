/*
 * What Forge keeps on this computer (DECISIONS.md D136, Settings → Storage): the working copies of its
 * conversations (git worktrees in the platform's home, plain copies for a folder without git, D130, D138), what
 * each Apply replaced so it can be undone (D129), and the images and files kept for conversations (D116).
 * Sizes are counted with an asynchronous walk, so a large copy never holds the server up.
 *
 * Clean up removes only what no conversation references: a copy with changes waiting for review, a copy
 * at work, the undo of a conversation's last Apply and a file a turn shows are always kept. A file sent a
 * moment ago for a message not written yet is kept too (younger than a day), and one a draft of this browser holds,
 * whatever its age (another browser's drafts are not known), as is undo data written in
 * the last minute (its conversation is being saved). Then each project's repository forgets the worktrees
 * that are gone (`git worktree prune`).
 */
import { CHATS } from './chats.js';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Ai } from './ai.js';
import type { Conversation } from './conversations.js';

/** A file kept for a conversation is cleared only once it is older than this (a message being written). */
const UPLOAD_GRACE = 24 * 60 * 60_000;
/** Undo data younger than this belongs to an Apply whose conversation is being saved. */
const UNDO_GRACE = 60_000;

/** The bytes a file or folder takes, without following links; 0 when it is gone. */
export async function sizeOf(target: string): Promise<number> {
  let st: fs.Stats;
  try {
    st = await fs.promises.lstat(target);
  } catch {
    return 0;
  }
  if (!st.isDirectory()) return st.size;
  let total = 0;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(target, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) total += await sizeOf(path.join(target, e.name));
  return total;
}

export type StorageCopy = {
  id: string;
  kind: 'worktree' | 'copy';
  bytes: number;
  project: string | null;
  /** The conversations that hold it (one, normally). */
  conversations: { project: string; id: string; title: string }[];
  busy: boolean;
  changes: boolean;
};
export type StorageReport = {
  copies: StorageCopy[];
  /** Folders in the worktrees' place that no run owns (left by a platform that stopped). */
  leftovers: { count: number; bytes: number };
  undo: { count: number; bytes: number; unused: number };
  files: { count: number; bytes: number; unused: number };
  /** What Clean up now would free. */
  freeable: number;
  total: number;
};

type Project = { id: string; root: string };

export function createStorage(homeDir: string, ai: Ai, projects: () => Project[]) {
  const conversationsDir = path.join(homeDir, 'conversations');
  const filesDir = (pid: string) => path.join(homeDir, 'atelier', pid, 'uploads');

  /** Every saved conversation, read from disk, with its project; `whole`: none was left out (D202). */
  async function allConversations(): Promise<{ out: { project: string; c: Conversation }[]; whole: boolean }> {
    const out: { project: string; c: Conversation }[] = [];
    let whole = true;
    let dirs: string[] = [];
    try {
      dirs = await fs.promises.readdir(conversationsDir);
    } catch (e) {
      return { out, whole: (e as NodeJS.ErrnoException).code === 'ENOENT' };
    }
    for (const pid of dirs) {
      let names: string[] = [];
      try {
        names = (await fs.promises.readdir(path.join(conversationsDir, pid))).filter((f) =>
          /^[0-9a-f]{12}\.json$/.test(f),
        );
      } catch {
        whole = false;
        continue;
      }
      for (const n of names)
        try {
          out.push({
            project: pid,
            c: JSON.parse(await fs.promises.readFile(path.join(conversationsDir, pid, n), 'utf8')) as Conversation,
          });
        } catch {
          // held or damaged: what it refers to is not known, so nothing counts as unused
          whole = false;
        }
    }
    return { out, whole };
  }

  /** What conversations reference: their working copies, their last Apply's undo, their files by project. */
  async function references() {
    const { out: convs, whole } = await allConversations();
    const runs = new Map<string, { project: string; id: string; title: string }[]>();
    const undo = new Set<string>();
    const files = new Map<string, Set<string>>();
    for (const { project, c } of convs) {
      if (c.run) runs.set(c.run, [...(runs.get(c.run) ?? []), { project, id: c.id, title: c.title }]);
      if (c.undo?.id) undo.add(c.undo.id);
      const set = files.get(project) ?? new Set<string>();
      for (const t of c.turns ?? []) {
        for (const i of t.images ?? []) set.add(i);
        for (const a of t.attached ?? []) set.add(a.upload);
        for (const s of t.steered ?? []) if (typeof s !== 'string') for (const a of s.attached) set.add(a.upload);
      }
      for (const q of c.queue ?? []) for (const f of q.request?.files ?? []) set.add(f);
      files.set(project, set);
    }
    // the files of the chats' spaces (D213)
    let read = whole;
    try {
      const spaces = JSON.parse(await fs.promises.readFile(path.join(homeDir, 'chats', 'spaces.json'), 'utf8')) as {
        files?: { upload: string }[];
      }[];
      const set = files.get(CHATS) ?? new Set<string>();
      for (const s of spaces) for (const f of s.files ?? []) set.add(f.upload);
      files.set(CHATS, set);
    } catch (e) {
      // not known is not none
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') read = false;
    }
    return { runs, undo, files, whole: read };
  }

  const list = async (dir: string) => {
    try {
      return await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }
  };
  const age = async (file: string) => {
    try {
      return Date.now() - (await fs.promises.stat(file)).mtimeMs;
    } catch {
      return 0;
    }
  };
  const projectOf = (root: string) =>
    projects().find((p) => path.resolve(p.root).toLowerCase() === path.resolve(root).toLowerCase())?.id ?? null;

  /** The files kept for every project's conversations, by project. */
  async function keptFiles() {
    const out: { project: string; id: string; file: string }[] = [];
    const atelier = path.join(homeDir, 'atelier');
    for (const d of await list(atelier)) {
      if (!d.isDirectory()) continue;
      for (const f of await list(filesDir(d.name)))
        if (f.isFile()) out.push({ project: d.name, id: f.name, file: path.join(filesDir(d.name), f.name) });
    }
    return out;
  }

  return {
    /** `drafts`: the files the page's unsent messages hold. */
    async report(drafts: string[] = []): Promise<StorageReport> {
      const held = new Set(drafts);
      const refs = await references();
      const copies: StorageCopy[] = [];
      for (const c of ai.copies())
        copies.push({
          id: c.id,
          kind: c.worktree ? 'worktree' : 'copy',
          bytes: await sizeOf(c.copy),
          project: projectOf(c.root),
          conversations: refs.runs.get(c.id) ?? [],
          busy: c.busy,
          changes: ai.hasChanges(c.id),
        });
      const leftovers = { count: 0, bytes: 0 };
      for (const d of await list(ai.folders.worktrees)) {
        if (ai.holds(d.name)) continue;
        if (d.isDirectory()) leftovers.count += 1;
        leftovers.bytes += await sizeOf(path.join(ai.folders.worktrees, d.name));
      }
      const undo = { count: 0, bytes: 0, unused: 0 };
      let undoFree = 0;
      for (const d of await list(ai.folders.undo)) {
        if (!d.isDirectory()) continue;
        const bytes = await sizeOf(path.join(ai.folders.undo, d.name));
        undo.count += 1;
        undo.bytes += bytes;
        if (!refs.undo.has(d.name)) {
          undo.unused += 1;
          undoFree += bytes;
        }
      }
      const files = { count: 0, bytes: 0, unused: 0 };
      let filesFree = 0;
      for (const f of await keptFiles()) {
        const bytes = await sizeOf(f.file);
        files.count += 1;
        files.bytes += bytes;
        if (!refs.files.get(f.project)?.has(f.id) && !held.has(f.id) && (await age(f.file)) > UPLOAD_GRACE) {
          files.unused += 1;
          filesFree += bytes;
        }
      }
      const copiesFree = copies
        .filter((c) => !c.conversations.length && !c.busy && !c.changes)
        .reduce((n, c) => n + c.bytes, 0);
      return {
        copies,
        leftovers,
        undo,
        files,
        // what a conversation that could not be read still needs is not known: nothing goes (D202)
        freeable: refs.whole ? copiesFree + leftovers.bytes + undoFree + filesFree : 0,
        total: copies.reduce((n, c) => n + c.bytes, 0) + leftovers.bytes + undo.bytes + files.bytes,
      };
    },

    /** Removes what no conversation references (see above); returns what went. */
    async clean(drafts: string[] = []) {
      const held = new Set(drafts);
      const refs = await references();
      const removed = { copies: 0, leftovers: 0, undo: 0, files: 0 };
      if (!refs.whole) return removed;
      for (const c of ai.copies())
        if (!refs.runs.has(c.id) && !c.busy && !ai.hasChanges(c.id)) {
          ai.discard(c.id);
          removed.copies += 1;
        }
      for (const d of await list(ai.folders.worktrees)) {
        // checked again just before: a run that started meanwhile owns its folder
        if (ai.holds(d.name)) continue;
        await fs.promises.rm(path.join(ai.folders.worktrees, d.name), { recursive: true, force: true });
        if (d.isDirectory()) removed.leftovers += 1;
      }
      for (const d of await list(ai.folders.undo)) {
        const dir = path.join(ai.folders.undo, d.name);
        if (!d.isDirectory() || refs.undo.has(d.name) || (await age(dir)) < UNDO_GRACE) continue;
        await fs.promises.rm(dir, { recursive: true, force: true });
        removed.undo += 1;
      }
      for (const f of await keptFiles()) {
        if (refs.files.get(f.project)?.has(f.id) || held.has(f.id) || (await age(f.file)) <= UPLOAD_GRACE) continue;
        await fs.promises.rm(f.file, { force: true });
        removed.files += 1;
      }
      // each project's repository forgets the worktrees that are gone (D130)
      for (const p of projects())
        if (fs.existsSync(path.join(p.root, '.git')))
          spawnSync('git', ['worktree', 'prune'], { cwd: p.root, windowsHide: true });
      return removed;
    },
  };
}

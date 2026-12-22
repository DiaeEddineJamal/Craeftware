/*
 * Searching what was said in past conversations (DECISIONS.md D155): the requests and the replies, in the
 * platform's own files on this computer. Nothing is sent anywhere, and no index is kept on disk: each file's
 * texts are read once and read again when it changes.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Conversation } from './conversations.js';

export type Hit = {
  project: string;
  conversation: string;
  title: string;
  turn: string;
  at: string;
  /** Who said it: the person, or the AI. */
  from: 'person' | 'ai';
  before: string;
  match: string;
  after: string;
};

const MAX_HITS = 40;
const AROUND = 60;

/** Without accents or case, and where each letter kept came from, so the match is shown as it was written. */
export function fold(text: string): { folded: string; at: number[] } {
  let folded = '';
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    const plain = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (let k = 0; k < plain.length; k++) at.push(i);
    folded += plain;
    i += ch.length;
  }
  at.push(i);
  return { folded, at };
}

/** The part of a text that holds the words, all of them: the whole phrase first, else the first word. */
export function around(text: string, words: string): Pick<Hit, 'before' | 'match' | 'after'> | null {
  const wanted = fold(words.trim().replace(/\s+/g, ' ')).folded;
  const { folded, at } = fold(text);
  const parts = wanted.split(' ').filter(Boolean);
  if (!parts.length || !parts.every((w) => folded.includes(w))) return null;
  const whole = folded.indexOf(wanted);
  const from = whole >= 0 ? whole : folded.indexOf(parts[0]!);
  const [start, end] = [at[from]!, at[from + (whole >= 0 ? wanted : parts[0]!).length]!];
  const flat = (s: string) => s.replace(/\s+/g, ' ');
  return {
    before: `${start > AROUND ? '…' : ''}${flat(text.slice(Math.max(0, start - AROUND), start))}`,
    match: flat(text.slice(start, end)),
    after: `${flat(text.slice(end, end + AROUND * 2))}${text.length > end + AROUND * 2 ? '…' : ''}`,
  };
}

type Said = { title: string; updatedAt: string; texts: Pick<Hit, 'turn' | 'at' | 'from'>[]; words: string[] };

export function createSearch(homeDir: string) {
  const kept = new Map<string, { mtime: number; size: number; said: Said }>();
  const read = (file: string): Said | null => {
    try {
      const { mtimeMs: mtime, size } = fs.statSync(file);
      const known = kept.get(file);
      if (known && known.mtime === mtime && known.size === size) return known.said;
      const c: Conversation = JSON.parse(fs.readFileSync(file, 'utf8'));
      const said: Said = { title: c.title, updatedAt: c.updatedAt, texts: [], words: [] };
      const add = (turn: string, at: string, from: Hit['from'], text: string) => {
        if (!text.trim()) return;
        said.texts.push({ turn, at, from });
        said.words.push(text);
      };
      for (const t of c.turns) {
        const more = (t.steered ?? []).map((s) => (typeof s === 'string' ? s : s.text));
        add(t.id, t.at, 'person', [t.prompt, ...more].join('\n'));
        add(t.id, t.at, 'ai', t.said.join('\n'));
      }
      kept.set(file, { mtime, size, said });
      return said;
    } catch {
      return null;
    }
  };
  return (projects: string[], words: string): Hit[] => {
    if (words.trim().length < 2) return [];
    const files = projects.flatMap((project) => {
      const dir = path.join(homeDir, 'conversations', project);
      const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => /^[0-9a-f]{12}\.json$/.test(n)) : [];
      return names.flatMap((n) => {
        const said = read(path.join(dir, n));
        return said ? [{ project, conversation: n.slice(0, 12), said }] : [];
      });
    });
    const hits: Hit[] = [];
    // the newest conversation first, and its newest messages first
    for (const { project, conversation, said } of files.sort((a, b) =>
      b.said.updatedAt.localeCompare(a.said.updatedAt),
    ))
      for (let i = said.texts.length - 1; i >= 0; i--) {
        const found = around(said.words[i]!, words);
        if (found) hits.push({ project, conversation, title: said.title, ...said.texts[i]!, ...found });
        if (hits.length === MAX_HITS) return hits;
      }
    return hits;
  };
}

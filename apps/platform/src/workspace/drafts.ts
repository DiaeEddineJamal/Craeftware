/*
 * What is written and attached in a message box but not sent yet (DECISIONS.md D140): one draft per
 * conversation, and one per project for a new one, text and attachments together. Kept in this browser's
 * storage, so going to another conversation, reloading or restarting loses nothing. The files themselves
 * are uploaded as they are attached; a draft holds their ids.
 */
import { useSyncExternalStore } from 'react';
import type { Attachment } from './Attachments';
import type { DiffNote } from './DiffNotes';
import { secretIn } from './secrets';

/** `notes`: written on the lines of the AI's proposal, not sent yet (D150). */
export type Draft = {
  text: string;
  items: Attachment[];
  notes?: DiffNote[];
  /** Whether the next request wants a plan first (D189), once the person said so either way. */
  plan?: boolean;
};

const PREFIX = 'fk-draft:';
const EMPTY: Draft = { text: '', items: [] };
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
/** Drafts the browser would not store (its space is full): kept for this visit. */
const unstored = new Map<string, string>();
/** The previews of files attached during this visit, by upload; later ones come from the platform. */
const previews = new Map<string, string>();
const parsed = new Map<string, { raw: string; draft: Draft }>();
const listeners = new Set<() => void>();

/** A conversation's draft, or the project's new conversation's. */
export const draftKey = (projectId: string, cid?: string) => `${projectId}:${cid ?? 'new'}`;

export function readDraft(key: string): Draft {
  const raw = unstored.get(key) ?? localStorage.getItem(PREFIX + key);
  if (!raw) return EMPTY;
  const known = parsed.get(key);
  // the same object while nothing changed, as React asks of a store
  if (known?.raw === raw) return known.draft;
  let draft = EMPTY;
  try {
    const d = JSON.parse(raw) as Partial<Draft>;
    draft = {
      text: String(d.text ?? ''),
      items: (d.items ?? []).map((a) => {
        const stored = IMAGE.test(a.upload)
          ? `/api/projects/${key.split(':')[0]}/atelier/images/${a.upload}`
          : undefined;
        const preview = previews.get(a.upload) ?? stored;
        return { ...a, ...(preview ? { preview } : {}) };
      }),
      ...(d.notes?.length ? { notes: d.notes } : {}),
      ...(typeof d.plan === 'boolean' ? { plan: d.plan } : {}),
    };
  } catch {
    // not one of ours
  }
  parsed.set(key, { raw, draft });
  return draft;
}

export function updateDraft(key: string, change: (d: Draft) => Partial<Draft>) {
  const now = readDraft(key);
  const next = { ...now, ...change(now) };
  for (const a of next.items) if (a.preview?.startsWith('blob:')) previews.set(a.upload, a.preview);
  unstored.delete(key);
  if (!next.text && !next.items.length && !next.notes?.length && next.plan === undefined)
    localStorage.removeItem(PREFIX + key);
  else {
    const raw = JSON.stringify({ ...next, items: next.items.map(({ preview: _preview, ...a }) => a) });
    try {
      // what looks like a secret is kept for this visit only (D158)
      if (secretIn([next.text, ...(next.notes ?? []).map((n) => n.text)].join('\n'))) throw new Error('secret');
      localStorage.setItem(PREFIX + key, raw);
    } catch {
      localStorage.removeItem(PREFIX + key);
      unstored.set(key, raw);
    }
  }
  listeners.forEach((l) => l());
}

/** The files the drafts of this browser hold, which only it knows of (D205). */
export function draftUploads(): string[] {
  const keys = new Set(unstored.keys());
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(PREFIX)) keys.add(k.slice(PREFIX.length));
  }
  return [...keys].flatMap((k) => readDraft(k).items.map((a) => a.upload));
}

/**
 * Messages that wait for the AI's current step to end (Codex), by draft: put back in the box if they never run (D140),
 * also when the conversation was left meanwhile (D205). `turn`: the step they wait for.
 */
export const waitingFor = new Map<string, { text: string; items: Attachment[]; turn?: string }[]>();

/** Text put back in the box, above what was written there since. */
export const putBack = (key: string, text: string, items: Attachment[] = []) =>
  updateDraft(key, (d) => ({
    text: d.text.trim() && d.text !== text ? `${text}\n${d.text}` : text,
    items: [...items.filter((a) => !d.items.some((b) => b.upload === a.upload)), ...d.items],
  }));

const subscribe = (l: () => void) => {
  listeners.add(l);
  // written in another tab
  addEventListener('storage', l);
  return () => {
    listeners.delete(l);
    removeEventListener('storage', l);
  };
};
export const useDraft = (key: string) => useSyncExternalStore(subscribe, () => readDraft(key));

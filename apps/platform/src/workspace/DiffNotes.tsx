/*
 * Notes on the lines of the AI's proposal (DECISIONS.md D150): a line, or several, is picked in the review
 * with the pointer (Shift extends) or the keyboard (arrows, Shift+arrows, Enter), and what is written on it
 * waits with the conversation's draft until all the notes go as one request. The bubble names the file, the
 * lines and what was asked; the AI also reads the code they are about.
 */
import { ArrowUp, NotePencil, Trash } from '@phosphor-icons/react';
import { Fragment, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Button } from '@craeftware/ui/button';
import { cn } from '@craeftware/ui/lib/utils';
import { Textarea } from '@craeftware/ui/textarea';
import { useI18n } from '@/i18n/i18n';
import type { Finding } from './Audit';
import { updateDraft, useDraft } from './drafts';
import { DiffView, MARK, parseDiff, type Row } from './DiffView';

export type DiffNote = {
  id: string;
  file: string;
  /** The first and last lines, as `line()` names them, and the code between, with its + and − marks. */
  from: string;
  to: string;
  code: string[];
  text: string;
};
const newId = () => Math.random().toString(36).slice(2);
/** The most lines of code sent with one note: the AI has the file. */
const MAX_CODE = 40;

/** A row's name in its file: its number on its side, "12" or, for a removed line, "-12". */
const line = (r: Row) => (r.kind === 'del' ? `-${r.oldNum}` : String(r.newNum));
const marked = (r: Row) => (r.kind === 'hunk' ? '' : MARK[r.kind]) + r.text;

/** Where a note stands in the file's lines now; null when that code changed since. */
export function placeOf(note: DiffNote, rows: Row[]): [number, number] | null {
  const at = (name: string) => rows.findIndex((r) => r.kind !== 'hunk' && line(r) === name);
  const [a, b] = [at(note.from), at(note.to)];
  if (a < 0 || b < a) return null;
  const code = rows.slice(a, b + 1).filter((r) => r.kind !== 'hunk');
  return code.length === note.code.length && code.every((r, i) => marked(r) === note.code[i]) ? [a, b] : null;
}

/** "src/a.ts:12-14"; a removed line's number is the old file's. */
export const whereIs = (n: Pick<DiffNote, 'file' | 'from' | 'to'>) =>
  `${n.file}:${n.from === n.to ? n.from : `${n.from}–${n.to}`}`;

/** The notes as a request: what the bubble shows, and the code, which only the AI reads (`note`). */
export function notesRequest(notes: DiffNote[], intro: string): { text: string; note: string } {
  const code = notes.map((n) => {
    const kept = n.code.slice(0, MAX_CODE);
    return `${whereIs(n)}\n${kept.join('\n')}${n.code.length > kept.length ? '\n…' : ''}`;
  });
  return {
    text: [intro, ...notes.map((n) => `${whereIs(n)}\n${n.text}`)].join('\n\n'),
    note: `The person reviewed your changes and left notes on these lines of the diff (+ added, - removed; -12 is line 12 before your change):\n\n${code.join('\n\n')}\n\n`,
  };
}

/** The notes kept with a conversation's draft. */
export function useDiffNotes(draft: string) {
  const notes = useDraft(draft).notes ?? [];
  return {
    notes,
    save: (note: DiffNote) =>
      updateDraft(draft, (d) => {
        const all = d.notes ?? [];
        return {
          notes: all.some((n) => n.id === note.id) ? all.map((n) => (n.id === note.id ? note : n)) : [...all, note],
        };
      }),
    remove: (...ids: string[]) =>
      updateDraft(draft, (d) => ({ notes: (d.notes ?? []).filter((n) => !ids.includes(n.id)) })),
  };
}
export type DiffNotes = ReturnType<typeof useDiffNotes>;

/** Under a line: as wide as what is seen of the diff, whatever the length of its lines. */
const UNDER = 'sticky start-0 w-[calc(100cqw-1.75rem)] px-3 py-2 font-sans text-sm whitespace-normal';

/** A file's diff, on whose lines notes are written. */
export function NotedDiff({
  file,
  diff,
  store,
  findings = [],
  drawFinding,
}: {
  file: string;
  diff: string;
  store: DiffNotes;
  /** What another AI found in this file (D189); `place`: its line is not among those shown. */
  findings?: Finding[];
  drawFinding?(f: Finding, place: boolean): ReactNode;
}) {
  const { t, dir } = useI18n();
  const rows = parseDiff(diff)[0]?.rows ?? [];
  const root = useRef<HTMLDivElement>(null);
  /** The lines picked, from where the pick started to where it is; the last one holds the focus. */
  const [pick, setPick] = useState<[number, number] | null>(null);
  const [writing, setWriting] = useState<{ id?: string; text: string } | null>(null);
  const mine = store.notes.filter((n) => n.file === file).map((note) => ({ note, place: placeOf(note, rows) }));
  const found = findings.map((f) => ({
    f,
    at: f.line ? rows.findIndex((r) => r.kind !== 'hunk' && r.newNum === f.line) : -1,
  }));
  const away = found.filter((x) => x.at < 0);
  const [low, high] = pick ? [Math.min(...pick), Math.max(...pick)] : [-1, -1];
  const first = rows.findIndex((r) => r.kind !== 'hunk');
  const focus = pick?.[1] ?? first;

  const focusRow = (i: number) =>
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-row="${i}"]`)?.focus());
  /** The next line in a direction, past the hunks' headers. */
  const step = (i: number, by: 1 | -1) => {
    let n = i + by;
    while (rows[n]?.kind === 'hunk') n += by;
    return rows[n] ? n : i;
  };
  const open = (range: [number, number]) => {
    setPick(range);
    setWriting({ text: '' });
  };
  const close = (back = focus) => {
    setWriting(null);
    focusRow(back);
  };
  const onClick = (i: number) => (e: MouseEvent) => {
    // code being selected, to copy it
    if (!e.shiftKey && String(getSelection() ?? '')) return;
    if (e.shiftKey) getSelection()?.removeAllRanges();
    const range: [number, number] = e.shiftKey && pick ? [pick[0], i] : [i, i];
    if (writing && !writing.id) return setPick(range);
    open(range);
  };
  const onKeyDown = (i: number) => (e: KeyboardEvent) => {
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (by) {
      e.preventDefault();
      const n = step(i, by);
      setPick([e.shiftKey ? (pick?.[0] ?? i) : n, n]);
      focusRow(n);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open(pick && pick[1] === i ? pick : [i, i]);
    }
  };
  const add = () => {
    const text = writing?.text.trim();
    if (!text || !writing) return;
    const known = mine.find((m) => m.note.id === writing.id)?.note;
    const picked = rows.slice(low, high + 1).filter((r) => r.kind !== 'hunk');
    if (!known && !picked.length) return;
    store.save(
      known
        ? { ...known, text }
        : {
            id: newId(),
            file,
            from: line(picked[0]!),
            to: line(picked.at(-1)!),
            code: picked.map(marked),
            text,
          },
    );
    const at = known ? (mine.find((m) => m.note === known)?.place?.[1] ?? focus) : high;
    setPick([at, at]);
    close(at);
  };

  const editor = (
    <form
      className="grid gap-2 rounded-lg border bg-popover p-2 shadow-sm"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <Textarea
        autoFocus
        rows={2}
        maxLength={2000}
        value={writing?.text ?? ''}
        aria-label={t('ai_note_label')}
        placeholder={t('ai_note_placeholder')}
        onChange={(e) => setWriting((w) => w && { ...w, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            close();
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            add();
          }
        }}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => close()}>
          {t('cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!writing?.text.trim()}>
          {t(writing?.id ? 'save' : 'ai_note_add')}
        </Button>
      </div>
    </form>
  );
  const card = (note: DiffNote, stale = false) =>
    writing?.id === note.id ? (
      <div key={note.id}>{editor}</div>
    ) : (
      <div key={note.id} className="flex items-start gap-2 rounded-lg border bg-popover p-2 ps-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">
            <bdi className="font-mono">{note.from === note.to ? note.from : `${note.from}–${note.to}`}</bdi>
            {stale ? <> · {t('ai_note_stale')}</> : null}
          </p>
          <p dir="auto" className="whitespace-pre-wrap break-words">
            {note.text}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('ai_note_edit')}
          onClick={() => setWriting({ id: note.id, text: note.text })}
        >
          <NotePencil aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('ai_note_remove')}
          onClick={() => {
            store.remove(note.id);
            focusRow(focus);
          }}
        >
          <Trash aria-hidden />
        </Button>
      </div>
    );
  const stale = mine.filter((m) => !m.place);

  return (
    <div ref={root} className="@container grid grid-cols-[minmax(0,1fr)] gap-3">
      <p className="text-xs text-muted-foreground">{t('ai_note_hint')}</p>
      {away.length && drawFinding ? (
        <div className="grid gap-2 text-sm">
          {away.map(({ f }) => (
            <Fragment key={f.id}>{drawFinding(f, true)}</Fragment>
          ))}
        </div>
      ) : null}
      {stale.length ? <div className="grid gap-2">{stale.map((m) => card(m.note, true))}</div> : null}
      <DiffView
        diff={diff}
        lineProps={(_, i) => ({
          ...({ 'data-row': i } as object),
          role: 'button',
          tabIndex: i === focus ? 0 : -1,
          'aria-pressed': i >= low && i <= high,
          className: cn(
            'cursor-pointer outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            i >= low && i <= high && 'bg-primary/15 hover:bg-primary/15',
          ),
          onClick: onClick(i),
          onKeyDown: onKeyDown(i),
        })}
        afterLine={(_, i) => {
          const here = mine.filter((m) => m.place?.[1] === i);
          const write = writing && !writing.id && i === high;
          const seen = drawFinding ? found.filter((x) => x.at === i) : [];
          return here.length || write || seen.length ? (
            <div dir={dir} className={UNDER}>
              <div className="grid gap-2">
                {seen.map(({ f }) => (
                  <Fragment key={f.id}>{drawFinding!(f, false)}</Fragment>
                ))}
                {here.map((m) => card(m.note))}
                {write ? editor : null}
              </div>
            </div>
          ) : null;
        }}
      />
    </div>
  );
}

/** Under the review: how many notes wait, a word on the whole, and the button that sends them all. */
export function NotesBar({
  store,
  onSend,
}: {
  store: DiffNotes;
  /** Sends the request; it throws when it could not, and the notes stay. */
  onSend(text: string, note: string): Promise<void>;
}) {
  const { t } = useI18n();
  const [words, setWords] = useState('');
  const [sending, setSending] = useState(false);
  const { notes } = store;
  if (!notes.length) return null;
  const send = async () => {
    if (sending) return;
    setSending(true);
    const { text, note } = notesRequest(notes, words.trim() || t('ai_notes_intro', { n: notes.length }));
    try {
      await onSend(text, note);
      store.remove(...notes.map((n) => n.id));
    } catch {
      // said by the caller; the notes are still here
    } finally {
      setSending(false);
    }
  };
  return (
    <form
      className="flex flex-wrap items-center gap-2 border-t bg-background px-6 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <p className="text-sm font-medium" aria-live="polite">
        {t('ai_notes_count', { n: notes.length })}
      </p>
      <Textarea
        rows={1}
        maxLength={2000}
        className="min-w-48 flex-1 resize-none"
        value={words}
        aria-label={t('ai_notes_words')}
        placeholder={t('ai_notes_words')}
        onChange={(e) => setWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <Button type="submit" disabled={sending}>
        <ArrowUp aria-hidden />
        {t('ai_notes_send')}
      </Button>
    </form>
  );
}

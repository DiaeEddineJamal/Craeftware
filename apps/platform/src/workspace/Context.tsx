/*
 * The Atelier's shared context for a project (DECISIONS.md D115, D116): the instructions the person
 * writes and the memory both CLIs read before every request, in one dialog as Claude's desktop app
 * shows its memory: the list on the left (the instructions, then every note, by who saved it), the
 * one chosen on the right, to read, edit or delete. The AI saves notes by itself; the person can add.
 * Beside them (D197): the instructions everyone on the project gets, in its AGENTS.md, the memory of every project,
 * where an AI only proposes, and Claude Code's own notes, to read.
 */
import { ArrowLeft, ClockCounterClockwise, Plus, Robot, User } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button } from '@craeftware/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@craeftware/ui/dialog';
import { cn } from '@craeftware/ui/lib/utils';
import { Textarea } from '@craeftware/ui/textarea';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { ImportHistoryDialog } from './ImportHistory';
import { Proposals } from './Proposals';

type Note = { id: string; text: string; at: string; by: 'ai' | 'you' };
export type Proposal = { id: string; text: string; at: string; project: string; conversation: string };
type Shared = {
  instructions: string;
  memory: Note[];
  /** The memory of every project, and the notes that wait for the person's word. */
  shared: Note[];
  proposals: Proposal[];
  /** The project's AGENTS.md; null when it is a link out of the project. */
  everyone: { text: string; version: string; claude: boolean } | null;
  /** Claude Code's own notes, to read. */
  claude: { name: string; text: string }[];
};
/** What the window shows, but one note. */
export type ContextPart = 'everyone' | 'instructions' | 'memory' | 'shared' | 'claude';

export const useShared = (projectId: string) =>
  useQuery({
    queryKey: ['atelier-context', projectId],
    queryFn: () => api<Shared>(`/api/projects/${projectId}/atelier/context`),
  });

/** One text, read or edited: the instructions or a note. */
export function Editor({
  initial,
  rows,
  placeholder,
  onSave,
  onDelete,
  editing: startEditing = false,
  max = 8000,
  more,
}: {
  initial: string;
  rows: number;
  placeholder?: string;
  onSave(text: string): Promise<unknown>;
  onDelete?(): void;
  editing?: boolean;
  max?: number;
  /** More to do with it, beside Edit. */
  more?: ReactNode;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(startEditing);
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    void onSave(text)
      .then(() => setEditing(false))
      .catch((e) => toast.error(t(errorKey(e))))
      .finally(() => setBusy(false));
  };
  return (
    <div className="grid min-h-0 gap-3">
      <div className="flex gap-2">
        {editing ? (
          <>
            <Button size="sm" disabled={busy || text === initial} onClick={save}>
              {t('save')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setText(initial);
                setEditing(false);
              }}
            >
              {t('cancel')}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {t('atelier_note_edit_short')}
          </Button>
        )}
        {onDelete ? (
          <Button size="sm" variant="outline" onClick={onDelete}>
            {t('ai_conv_delete_short')}
          </Button>
        ) : null}
        {editing ? null : more}
      </div>
      {editing ? (
        <Textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={rows}
          placeholder={placeholder}
          maxLength={max}
        />
      ) : (
        <div className="min-h-32 overflow-y-auto rounded-xl border bg-background-subtle/50 p-4 text-sm leading-6 whitespace-pre-wrap">
          {initial || <span className="text-muted-foreground">{placeholder}</span>}
        </div>
      )}
    </div>
  );
}

/**
 * The project's AGENTS.md. It is saved over the version it was opened with: what an AI or a pull changed in it
 * meanwhile is not written over, and what the person types is not lost to it either.
 */
function EveryoneEditor({
  projectId,
  was,
  onSaved,
}: {
  projectId: string;
  was: { text: string; version: string };
  onSaved(): Promise<unknown>;
}) {
  const { t } = useI18n();
  const [seen] = useState(was);
  return (
    <Editor
      initial={seen.text}
      rows={12}
      max={20_000}
      placeholder={t('ins_everyone_placeholder')}
      onSave={(text) =>
        api(`/api/projects/${projectId}/atelier/everyone`, {
          method: 'PUT',
          body: { text, version: seen.version },
        }).then(onSaved)
      }
    />
  );
}

export function ContextPanel({
  projectId,
  open,
  start = 'instructions',
  onOpenChange,
}: {
  projectId: string;
  open: boolean;
  /** What it opens on. */
  start?: ContextPart;
  onOpenChange(o: boolean): void;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const shared = useShared(projectId);
  // what the right side shows: the instructions, a note, or a new note
  const [chosen, setChosen] = useState<string>(start);
  // bringing in the project's earlier AI work (D127), in its own dialog
  const [importing, setImporting] = useState(false);
  const [saves, setSaves] = useState(0);
  // the memory of every project is in the window of each
  const refresh = () => qc.invalidateQueries({ queryKey: ['atelier-context'] });
  const remove = useMutation({
    mutationFn: (n: Note) => api(at(n), { method: 'DELETE' }),
    onSuccess: () => {
      setChosen(place);
      void refresh();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const move = useMutation({
    mutationFn: (n: Note) => api(at(n, '/move'), { body: {} }),
    onSuccess: () => {
      setChosen(place);
      void refresh();
      toast.success(t(place === 'shared' ? 'mem_moved_here' : 'mem_moved_all'));
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const ofAll = shared.data?.shared ?? [];
  const note = [...(shared.data?.memory ?? []), ...ofAll].find((n) => n.id === chosen);
  // which of the two memories is open, by itself or by one of its notes
  const place = chosen === 'shared' || chosen === 'new:all' || ofAll.includes(note!) ? 'shared' : 'memory';
  const inMemory = chosen === 'memory' || chosen === 'shared' || chosen.startsWith('new') || !!note;
  const notes = [...((place === 'shared' ? ofAll : shared.data?.memory) ?? [])].reverse();
  const at = (n?: Note, more = '') =>
    `/api/projects/${projectId}/atelier/memory${n ? `/${n.id}${more}` : ''}${place === 'shared' ? '?of=all' : ''}`;
  const lead = place === 'shared' ? 'mem_all_lead' : 'atelier_memory_lead';
  const proposals = shared.data?.proposals ?? [];
  const everyone = shared.data?.everyone;
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
  const row = (id: ContextPart, label: string, count = 0) => {
    const on = id === 'memory' || id === 'shared' ? inMemory && place === id : chosen === id;
    return (
      <button
        type="button"
        onClick={() => setChosen(id)}
        aria-current={on ? 'true' : undefined}
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-sm transition-colors',
          on ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
        )}
      >
        <span className="min-w-0 truncate">{label}</span>
        {count ? <span className="font-mono text-xs text-foreground-subtle">{count}</span> : null}
      </button>
    );
  };
  const group = (label: string) => (
    <span className="px-3 pt-3 pb-1 text-xs text-foreground-subtle first:pt-0">{label}</span>
  );
  const byAi = notes.filter((n) => n.by === 'ai');
  const byYou = notes.filter((n) => n.by === 'you');
  return (
    <>
      <ImportHistoryDialog projectId={projectId} open={importing} onClose={() => setImporting(false)} />
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[min(64rem,calc(100vw-2rem))] max-w-none gap-5 p-7">
          <DialogHeader>
            <DialogTitle className="text-lg">{t('atelier_context')}</DialogTitle>
            <DialogDescription className="text-muted-foreground">{t('atelier_context_lead')}</DialogDescription>
          </DialogHeader>
          <div className="grid h-[min(60svh,34rem)] min-h-0 gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
            <nav aria-label={t('atelier_context')} className="flex min-h-0 flex-col gap-0.5 border-e pe-4">
              {group(t('atelier_instructions'))}
              {row('everyone', t('ins_everyone'))}
              {row('instructions', t('ins_mine'))}
              {group(t('atelier_memory'))}
              {row('memory', t('mem_project'), shared.data?.memory.length)}
              {row('shared', t('mem_all'), ofAll.length + proposals.length)}
              {shared.data?.claude.length ? row('claude', t('mem_claude'), shared.data.claude.length) : null}
              <Button
                size="sm"
                variant="ghost"
                className="mt-auto justify-start text-muted-foreground"
                onClick={() => {
                  onOpenChange(false);
                  setImporting(true);
                }}
              >
                <ClockCounterClockwise />
                {t('ai_import_open')}
              </Button>
            </nav>
            <section className="flex min-h-0 flex-col gap-2">
              {chosen === 'everyone' ? (
                <>
                  <h3 className="text-base font-medium">{t('ins_everyone')}</h3>
                  <p className="text-xs text-muted-foreground">{t('ins_everyone_lead')}</p>
                  {everyone ? (
                    <EveryoneEditor
                      key={saves}
                      projectId={projectId}
                      was={everyone}
                      onSaved={() => refresh().then(() => setSaves((n) => n + 1))}
                    />
                  ) : shared.data ? (
                    <p className="text-sm text-muted-foreground">{t('error_everyone_link')}</p>
                  ) : null}
                </>
              ) : chosen === 'claude' ? (
                <>
                  <h3 className="text-base font-medium">{t('mem_claude')}</h3>
                  <p className="text-xs text-muted-foreground">{t('mem_claude_lead')}</p>
                  <div className="grid min-h-0 content-start gap-2 overflow-y-auto pe-1">
                    {shared.data?.claude.map((n) => (
                      <details key={n.name} className="rounded-lg border px-3 py-2">
                        <summary className="cursor-pointer font-mono text-xs" dir="ltr">
                          {n.name}
                        </summary>
                        <p dir="auto" className="pt-2 text-sm whitespace-pre-wrap text-muted-foreground">
                          {n.text}
                        </p>
                      </details>
                    ))}
                  </div>
                </>
              ) : chosen === 'instructions' ? (
                <>
                  <h3 className="text-base font-medium">{t('ins_mine')}</h3>
                  <p className="text-xs text-muted-foreground">{t('atelier_instructions_lead')}</p>
                  {shared.data ? (
                    <Editor
                      // afresh when they changed, not each time they are read: an answer that ends would drop what is typed
                      key={`i-${shared.data.instructions}`}
                      initial={shared.data.instructions}
                      rows={12}
                      placeholder={t('atelier_instructions_placeholder')}
                      onSave={(instructions) =>
                        api(`/api/projects/${projectId}/atelier/instructions`, {
                          method: 'PUT',
                          body: { instructions },
                        }).then(refresh)
                      }
                    />
                  ) : null}
                </>
              ) : chosen === 'memory' || chosen === 'shared' ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid gap-1">
                      <h3 className="text-base font-medium">{t(place === 'shared' ? 'mem_all' : 'mem_project')}</h3>
                      <p className="text-xs text-muted-foreground">{t(lead)}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setChosen(place === 'shared' ? 'new:all' : 'new')}
                    >
                      <Plus />
                      {t('atelier_note_add')}
                    </Button>
                  </div>
                  {place === 'shared' && proposals.length ? <Proposals list={proposals} /> : null}
                  {notes.length ? (
                    <div className="grid min-h-0 gap-4 overflow-y-auto pe-1">
                      {[
                        ['atelier_saved_by_ai', byAi],
                        ['atelier_added_by_you', byYou],
                      ].map(([key, list]) =>
                        (list as Note[]).length ? (
                          <div key={key as string} className="grid gap-1">
                            <span className="px-1 text-xs text-foreground-subtle">
                              {t(key as 'atelier_saved_by_ai')}
                            </span>
                            {(list as Note[]).map((n) => (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() => setChosen(n.id)}
                                className="grid gap-0.5 rounded-lg border px-3 py-2 text-start transition-colors hover:bg-accent/60"
                              >
                                <span className="line-clamp-2 text-sm">{n.text}</span>
                                <span className="text-xs text-foreground-subtle">{date(n.at)}</span>
                              </button>
                            ))}
                          </div>
                        ) : null,
                      )}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                      {t('atelier_memory_none')}
                    </p>
                  )}
                </>
              ) : chosen.startsWith('new') ? (
                <>
                  <h3 className="text-base font-medium">{t('atelier_note_add')}</h3>
                  <p className="text-xs text-muted-foreground">{t(lead)}</p>
                  <Editor
                    key={chosen}
                    initial=""
                    rows={4}
                    editing
                    placeholder={t('atelier_note_placeholder')}
                    onSave={(text) =>
                      api<Note | { duplicate: true }>(at(), {
                        body: { text },
                      }).then((n) => {
                        void refresh();
                        if ('id' in n) setChosen(n.id);
                      })
                    }
                  />
                </>
              ) : note ? (
                <>
                  <button
                    type="button"
                    onClick={() => setChosen(place)}
                    className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <ArrowLeft className="size-3 rtl:-scale-x-100" />
                    {t(place === 'shared' ? 'mem_all' : 'mem_project')}
                  </button>
                  <h3 className="text-base font-medium text-pretty">
                    {note.text.length > 90 ? `${note.text.slice(0, 90)}…` : note.text}
                  </h3>
                  <p className="flex items-center gap-1.5 text-xs text-foreground-subtle">
                    {note.by === 'ai' ? (
                      <Robot aria-hidden className="size-3.5" />
                    ) : (
                      <User aria-hidden className="size-3.5" />
                    )}
                    {note.by === 'ai'
                      ? t('atelier_note_by_ai', { date: date(note.at) })
                      : t('atelier_note_by_you', { date: date(note.at) })}
                  </p>
                  <Editor
                    key={note.id}
                    initial={note.text}
                    rows={5}
                    onSave={(text) =>
                      api(at(note), {
                        method: 'PUT',
                        body: { text },
                      }).then(refresh)
                    }
                    onDelete={() => remove.mutate(note)}
                    more={
                      <Button size="sm" variant="outline" disabled={move.isPending} onClick={() => move.mutate(note)}>
                        {t(place === 'shared' ? 'mem_to_project' : 'mem_to_all')}
                      </Button>
                    }
                  />
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t('atelier_memory_none')}</p>
              )}
            </section>
          </div>
          <p className="text-xs text-foreground-subtle">{t('atelier_memory_auto')}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}

/*
 * The Atelier's shared context for a project (DECISIONS.md D115, D116): the instructions the person
 * writes and the memory both CLIs read before every request, in one dialog as Claude's desktop app
 * shows its memory: the list on the left (the instructions, then every note, by who saved it), the
 * one chosen on the right, to read, edit or delete. The AI saves notes by itself; the person can add.
 */
import { ArrowLeft, ClockCounterClockwise, Plus, Robot, User } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@frescokit/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@frescokit/ui/dialog';
import { cn } from '@frescokit/ui/lib/utils';
import { Textarea } from '@frescokit/ui/textarea';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { ImportHistoryDialog } from './ImportHistory';

type Note = { id: string; text: string; at: string; by: 'ai' | 'you' };
type Shared = { instructions: string; memory: Note[] };

export const useShared = (projectId: string) =>
  useQuery({
    queryKey: ['atelier-context', projectId],
    queryFn: () => api<Shared>(`/api/projects/${projectId}/atelier/context`),
  });

/** One text, read or edited: the instructions or a note. */
function Editor({
  initial,
  rows,
  placeholder,
  onSave,
  onDelete,
  editing: startEditing = false,
}: {
  initial: string;
  rows: number;
  placeholder?: string;
  onSave(text: string): Promise<unknown>;
  onDelete?(): void;
  editing?: boolean;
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
      </div>
      {editing ? (
        <Textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={rows}
          placeholder={placeholder}
          maxLength={8000}
        />
      ) : (
        <div className="min-h-32 overflow-y-auto rounded-xl border bg-background-subtle/50 p-4 text-sm leading-6 whitespace-pre-wrap">
          {initial || <span className="text-muted-foreground">{placeholder}</span>}
        </div>
      )}
    </div>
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
  start?: 'instructions' | 'memory';
  onOpenChange(o: boolean): void;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const shared = useShared(projectId);
  // what the right side shows: the instructions, a note, or a new note
  const [chosen, setChosen] = useState<string>(start);
  // bringing in the project's earlier AI work (D127), in its own dialog
  const [importing, setImporting] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['atelier-context', projectId] });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/projects/${projectId}/atelier/memory/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setChosen('memory');
      void refresh();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const notes = [...(shared.data?.memory ?? [])].reverse();
  const note = notes.find((n) => n.id === chosen);
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
  const row = (id: string, label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setChosen(id)}
      aria-current={chosen === id ? 'true' : undefined}
      className={cn(
        'w-full truncate rounded-lg px-3 py-2 text-start text-sm transition-colors',
        chosen === id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
      )}
    >
      {label}
    </button>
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
              {row('instructions', t('atelier_instructions'))}
              <button
                type="button"
                onClick={() => setChosen('memory')}
                aria-current={chosen !== 'instructions' ? 'true' : undefined}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-sm transition-colors',
                  chosen !== 'instructions'
                    ? 'bg-accent text-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}
              >
                {t('atelier_memory')}
                <span className="font-mono text-xs text-foreground-subtle">{notes.length || ''}</span>
              </button>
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
              {chosen === 'instructions' ? (
                <>
                  <h3 className="text-base font-medium">{t('atelier_instructions')}</h3>
                  <p className="text-xs text-muted-foreground">{t('atelier_instructions_lead')}</p>
                  {shared.data ? (
                    <Editor
                      key={`i-${shared.dataUpdatedAt}`}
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
              ) : chosen === 'memory' ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid gap-1">
                      <h3 className="text-base font-medium">{t('atelier_memory')}</h3>
                      <p className="text-xs text-muted-foreground">{t('atelier_memory_lead')}</p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => setChosen('new')}>
                      <Plus />
                      {t('atelier_note_add')}
                    </Button>
                  </div>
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
              ) : chosen === 'new' ? (
                <>
                  <h3 className="text-base font-medium">{t('atelier_note_add')}</h3>
                  <p className="text-xs text-muted-foreground">{t('atelier_memory_lead')}</p>
                  <Editor
                    key="new"
                    initial=""
                    rows={4}
                    editing
                    placeholder={t('atelier_note_placeholder')}
                    onSave={(text) =>
                      api<Note | { duplicate: true }>(`/api/projects/${projectId}/atelier/memory`, {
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
                    onClick={() => setChosen('memory')}
                    className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <ArrowLeft className="size-3 rtl:-scale-x-100" />
                    {t('atelier_memory')}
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
                      api(`/api/projects/${projectId}/atelier/memory/${note.id}`, {
                        method: 'PUT',
                        body: { text },
                      }).then(refresh)
                    }
                    onDelete={() => remove.mutate(note.id)}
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

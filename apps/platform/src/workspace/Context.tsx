/*
 * The Atelier's shared context for a project (DECISIONS.md D115): the instructions the person writes,
 * and the memory both CLIs read before every request. The AI saves notes by itself, as Claude's
 * desktop app does; here every note can be read, edited or deleted, and new ones added.
 */
import { Brain, Check, PencilSimple, Plus, Robot, Trash, User } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@frescokit/ui/button';
import { Input } from '@frescokit/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@frescokit/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@frescokit/ui/tabs';
import { Textarea } from '@frescokit/ui/textarea';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';

type Note = { id: string; text: string; at: string; by: 'ai' | 'you' };
type Shared = { instructions: string; memory: Note[] };

export const useShared = (projectId: string) =>
  useQuery({
    queryKey: ['atelier-context', projectId],
    queryFn: () => api<Shared>(`/api/projects/${projectId}/atelier/context`),
  });

function NoteRow({ projectId, note }: { projectId: string; note: Note }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.text);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['atelier-context', projectId] });
  const save = useMutation({
    mutationFn: () => api(`/api/projects/${projectId}/atelier/memory/${note.id}`, { method: 'PUT', body: { text } }),
    onSuccess: () => {
      setEditing(false);
      refresh();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/projects/${projectId}/atelier/memory/${note.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(note.at));
  return (
    <li className="group grid gap-1.5 rounded-lg border px-3 py-2.5">
      {editing ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label={t('atelier_note')} />
          <Button size="icon-sm" type="submit" aria-label={t('save')} disabled={save.isPending}>
            <Check />
          </Button>
        </form>
      ) : (
        <p className="text-sm text-pretty">{note.text}</p>
      )}
      <div className="flex items-center gap-2 text-xs text-foreground-subtle">
        {note.by === 'ai' ? <Robot aria-hidden className="size-3.5" /> : <User aria-hidden className="size-3.5" />}
        <span>{note.by === 'ai' ? t('atelier_note_by_ai', { date }) : t('atelier_note_by_you', { date })}</span>
        <span className="ms-auto flex gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
          {!editing ? (
            <Button size="icon-sm" variant="ghost" aria-label={t('atelier_note_edit')} onClick={() => setEditing(true)}>
              <PencilSimple />
            </Button>
          ) : null}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('atelier_note_delete')}
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            <Trash />
          </Button>
        </span>
      </div>
    </li>
  );
}

/** The instructions, edited and saved; started from what is saved. */
function InstructionsEditor({ projectId, saved }: { projectId: string; saved: string }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [instructions, setInstructions] = useState(saved);
  const save = useMutation({
    mutationFn: () => api(`/api/projects/${projectId}/atelier/instructions`, { method: 'PUT', body: { instructions } }),
    onSuccess: () => {
      toast.success(t('atelier_instructions_saved'));
      void qc.invalidateQueries({ queryKey: ['atelier-context', projectId] });
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  return (
    <>
      <p className="text-xs text-muted-foreground">{t('atelier_instructions_lead')}</p>
      <Textarea
        aria-label={t('atelier_instructions')}
        value={instructions}
        onChange={(e) => setInstructions(e.target.value)}
        rows={12}
        maxLength={8000}
        placeholder={t('atelier_instructions_placeholder')}
      />
      <div className="flex justify-end">
        <Button size="sm" disabled={instructions === saved || save.isPending} onClick={() => save.mutate()}>
          {t('save')}
        </Button>
      </div>
    </>
  );
}

export function ContextPanel({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string;
  open: boolean;
  onOpenChange(o: boolean): void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const shared = useShared(projectId);
  const [note, setNote] = useState('');
  const refresh = () => void qc.invalidateQueries({ queryKey: ['atelier-context', projectId] });
  const add = useMutation({
    mutationFn: () => api(`/api/projects/${projectId}/atelier/memory`, { body: { text: note } }),
    onSuccess: () => {
      setNote('');
      refresh();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-[min(30rem,100vw)] sm:w-[30rem]">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Brain aria-hidden className="size-4 text-muted-foreground" />
            {t('atelier_context')}
          </SheetTitle>
          <SheetDescription className="text-muted-foreground">{t('atelier_context_lead')}</SheetDescription>
        </SheetHeader>
        <Tabs defaultValue="instructions" className="flex min-h-0 flex-1 flex-col gap-4">
          <TabsList>
            <TabsTrigger value="instructions">{t('atelier_instructions')}</TabsTrigger>
            <TabsTrigger value="memory">
              {t('atelier_memory')}
              {shared.data?.memory.length ? (
                <span className="ms-1.5 font-mono text-[11px] text-foreground-subtle">{shared.data.memory.length}</span>
              ) : null}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="instructions" className="grid gap-3">
            {shared.data ? (
              <InstructionsEditor key={shared.dataUpdatedAt} projectId={projectId} saved={shared.data.instructions} />
            ) : null}
          </TabsContent>
          <TabsContent value="memory" className="grid min-h-0 gap-3">
            <p className="text-xs text-muted-foreground">{t('atelier_memory_lead')}</p>
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (note.trim()) add.mutate();
              }}
            >
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('atelier_note_placeholder')}
                aria-label={t('atelier_note_add')}
                maxLength={400}
              />
              <Button
                size="icon-sm"
                type="submit"
                aria-label={t('atelier_note_add')}
                disabled={!note.trim() || add.isPending}
              >
                <Plus />
              </Button>
            </form>
            {shared.data?.memory.length ? (
              <ul className="grid max-h-[55svh] gap-2 overflow-y-auto pe-1">
                {[...shared.data.memory].reverse().map((n) => (
                  <NoteRow key={n.id} projectId={projectId} note={n} />
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                {t('atelier_memory_none')}
              </p>
            )}
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}

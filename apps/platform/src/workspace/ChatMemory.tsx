/*
 * Chat's memory (DECISIONS.md D198), as Claude's: notes under a topic that fill as the person talks. All of it is
 * here to read, change and delete; it can be paused, or emptied.
 */
import { Brain, PencilSimple, Plus, Trash } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@craeftware/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@craeftware/ui/dialog';
import { EmptyState } from '@craeftware/ui/empty-state';
import { Input } from '@craeftware/ui/input';
import { SettingsGroup, SettingsRow } from '@craeftware/ui/settings-dialog';
import { Switch } from '@craeftware/ui/switch';
import { Textarea } from '@craeftware/ui/textarea';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { FileSkeleton } from '@/Skeletons';
import { ChatHeader } from './Artifacts';
import { useChatMemory, type ChatNote } from './chats';
import { Editor } from './Context';

function NoteForm({ note, onDone }: { note?: ChatNote; onDone(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [topic, setTopic] = useState(note?.topic ?? '');
  const [text, setText] = useState(note?.text ?? '');
  const save = useMutation({
    mutationFn: () =>
      api(`/api/chats/memory${note ? `/${note.id}` : ''}`, { method: note ? 'PUT' : 'POST', body: { topic, text } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['chat-memory'] });
      onDone();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  return (
    <form
      className="grid gap-2 rounded-xl border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) save.mutate();
      }}
    >
      <Input
        value={topic}
        maxLength={40}
        onChange={(e) => setTopic(e.target.value)}
        placeholder={t('chat_mem_topic')}
        aria-label={t('chat_mem_topic')}
      />
      <Textarea
        autoFocus
        rows={3}
        value={text}
        maxLength={400}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('chat_mem_text')}
        aria-label={t('chat_mem_text')}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!text.trim() || save.isPending}>
          {t('save')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

export function ChatMemoryPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const memory = useChatMemory();
  /** The note being changed, or a new one. */
  const [open, setOpen] = useState<string | null>(null);
  const [emptying, setEmptying] = useState(false);
  const change = useMutation({
    mutationFn: ({ at = '', ...rest }: { at?: string; method: string; body?: object }) =>
      api(`/api/chats/memory${at}`, rest),
    onError: (e) => toast.error(t(errorKey(e))),
    onSettled: () => qc.invalidateQueries({ queryKey: ['chat-memory'] }),
  });
  const m = memory.data;
  // a note of the person's own may have no topic: last, under its own heading
  const topics = [...new Set((m?.notes ?? []).map((n) => n.topic))].sort(
    (a, b) => Number(!a) - Number(!b) || a.localeCompare(b),
  );
  return (
    <>
      <ChatHeader title={t('chat_mem_title')} />
      <main className="mx-auto grid w-full max-w-2xl content-start gap-8 px-6 py-8">
        <p className="text-pretty text-muted-foreground">{t('chat_mem_lead')}</p>
        {!m ? (
          memory.error ? (
            <p className="text-sm text-destructive">{t(errorKey(memory.error))}</p>
          ) : (
            <FileSkeleton />
          )
        ) : (
          <>
            {/* what both AIs are told, before what they remember (D207) */}
            <section aria-label={t('chat_ins')} className="grid gap-3">
              <div>
                <h2 className="text-sm font-medium">{t('chat_ins')}</h2>
                <p className="text-sm text-pretty text-muted-foreground">{t('chat_ins_lead')}</p>
              </div>
              <Editor
                key={m.instructions ?? ''}
                initial={m.instructions ?? ''}
                rows={6}
                placeholder={t('chat_ins_placeholder')}
                onSave={async (instructions) => {
                  await api('/api/chats/instructions', { method: 'PUT', body: { instructions } });
                  await qc.invalidateQueries({ queryKey: ['chat-memory'] });
                }}
              />
            </section>
            <SettingsGroup>
              <SettingsRow label={t('chat_mem_on')} description={t('chat_mem_on_lead')}>
                <Switch
                  checked={!m.paused}
                  aria-label={t('chat_mem_on')}
                  onCheckedChange={(on) => change.mutate({ method: 'PATCH', body: { paused: !on } })}
                />
              </SettingsRow>
              <SettingsRow label={t('chat_mem_sensitive')} description={t('chat_mem_sensitive_lead')}>
                <Switch
                  checked={m.sensitive}
                  aria-label={t('chat_mem_sensitive')}
                  onCheckedChange={(on) => change.mutate({ method: 'PATCH', body: { sensitive: on } })}
                />
              </SettingsRow>
            </SettingsGroup>
            {open === 'new' ? (
              <NoteForm onDone={() => setOpen(null)} />
            ) : (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setOpen('new')}>
                  <Plus />
                  {t('atelier_note_add')}
                </Button>
                {m.notes.length ? (
                  <Button size="sm" variant="ghost" onClick={() => setEmptying(true)}>
                    {t('chat_mem_reset')}
                  </Button>
                ) : null}
              </div>
            )}
            {topics.map((topic) => (
              <section key={topic} aria-label={topic || t('chat_mem_other')} className="grid gap-2">
                <h2 className="text-sm font-medium">
                  <bdi>{topic || t('chat_mem_other')}</bdi>
                </h2>
                <ul className="grid gap-1.5">
                  {m.notes
                    .filter((n) => n.topic === topic)
                    .map((n) => (
                      <li key={n.id}>
                        {open === n.id ? (
                          <NoteForm note={n} onDone={() => setOpen(null)} />
                        ) : (
                          <div className="flex items-start gap-1 rounded-xl border bg-card py-2 ps-3.5 pe-2">
                            <p dir="auto" className="min-w-0 flex-1 py-1 text-sm [overflow-wrap:anywhere]">
                              {n.text}
                            </p>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={t('chat_mem_edit', { text: n.text })}
                              title={t('atelier_note_edit_short')}
                              onClick={() => setOpen(n.id)}
                            >
                              <PencilSimple />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={t('chat_mem_delete', { text: n.text })}
                              title={t('ai_conv_delete_short')}
                              onClick={() => change.mutate({ at: `/${n.id}`, method: 'DELETE' })}
                            >
                              <Trash />
                            </Button>
                          </div>
                        )}
                      </li>
                    ))}
                </ul>
              </section>
            ))}
            {!m.notes.length && open !== 'new' ? (
              <EmptyState icon={<Brain />} title={t('chat_mem_none_title')} description={t('chat_mem_none')} />
            ) : null}
          </>
        )}
      </main>
      <AlertDialog open={emptying} onOpenChange={setEmptying}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('chat_mem_reset_title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('chat_mem_reset_lead')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => change.mutate({ method: 'DELETE' })}>
              {t('chat_mem_reset')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

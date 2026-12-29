/*
 * Conversations put away (DECISIONS.md D188): out of the sidebar, never deleted by it. Their list, for every project,
 * and the word in one that is open. Writing in one brings it back too.
 */
import { Archive, ArrowUUpLeft, MagnifyingGlass, Trash } from '@phosphor-icons/react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@craeftware/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@craeftware/ui/dialog';
import { Input } from '@craeftware/ui/input';
import { Loader } from '@craeftware/ui/loader';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, useProjects } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { CHATS, convPath } from './chats';
import type { ConvSummary } from './Atelier';

/** Puts a conversation away, with the way back in the message that follows, or brings it back. */
export function useArchive() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const set = async (pid: string, cid: string, archived: boolean) => {
    try {
      return await api<{ run: string | null }>(`/api/projects/${pid}/conversations/${cid}`, {
        method: 'PATCH',
        body: { archived },
      });
    } finally {
      void qc.invalidateQueries({ queryKey: ['conversations', pid] });
      void qc.invalidateQueries({ queryKey: ['conversation', pid, cid] });
    }
  };
  const failed = (e: unknown) => toast.error(t(errorKey(e)));
  const back = (pid: string, cid: string) => void set(pid, cid, false).catch(failed);
  const away = (pid: string, c: Pick<ConvSummary, 'id' | 'title' | 'review'>) =>
    set(pid, c.id, true).then((now) => {
      toast(t('archive_done', { title: c.title || t('ai_conv_untitled') }), {
        // its copy is kept only for what waits in it
        description: now.run ? t('archive_kept') : undefined,
        // time to see it, and to reach it
        duration: 10_000,
        action: { label: t('archive_undo'), onClick: () => back(pid, c.id) },
      });
      return true;
    }, failed);
  return { away, back };
}

/** Over a conversation that is put away. */
export function ArchivedNote({ projectId, cid }: { projectId: string; cid: string }) {
  const { t } = useI18n();
  const { back } = useArchive();
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b bg-muted/50 px-6 py-2 text-sm text-muted-foreground"
    >
      <Archive aria-hidden className="size-4 shrink-0" />
      <p className="min-w-0 flex-1 text-pretty">{t('archive_note')}</p>
      <Button size="sm" variant="outline" onClick={() => back(projectId, cid)}>
        <ArrowUUpLeft className="rtl:-scale-x-100" />
        {t('archive_back')}
      </Button>
    </div>
  );
}

/** `chats`: those of Chat, instead of the projects' (D198). */
export function ArchivedDialog({
  open,
  onClose,
  cid,
  chats = false,
}: {
  open: boolean;
  onClose(): void;
  cid?: string;
  chats?: boolean;
}) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { back } = useArchive();
  const [words, setWords] = useState('');
  const projects = useProjects();
  const found: { id: string; name: string }[] = chats
    ? [{ id: CHATS, name: '' }]
    : (projects.data ?? []).filter((p) => p.found);
  const lists = useQueries({
    queries: found.map((p) => ({
      queryKey: ['conversations', p.id],
      queryFn: () => api<ConvSummary[]>(`/api/projects/${p.id}/conversations`),
      enabled: open,
    })),
  });
  const q = words.trim().toLowerCase();
  const all = found
    .flatMap((p, i) => (lists[i]?.data ?? []).filter((c) => c.archived).map((c) => ({ p, c })))
    .sort((a, b) => b.c.archived!.localeCompare(a.c.archived!));
  const shown = all.filter(({ p, c }) => !q || `${c.title} ${p.name}`.toLowerCase().includes(q));
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const remove = (pid: string, id: string) =>
    void api(`/api/projects/${pid}/conversations/${id}`, { method: 'DELETE' })
      .then(() => {
        void qc.invalidateQueries({ queryKey: ['conversations', pid] });
        if (id === cid) navigate(convPath(pid), { replace: true });
      })
      .catch((e) => toast.error(t(errorKey(e))));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="grid max-h-[80svh] max-w-xl grid-rows-[auto_auto_minmax(0,1fr)] gap-4">
        <DialogHeader>
          <DialogTitle>{t('archive_title')}</DialogTitle>
          <DialogDescription>{t('archive_lead')}</DialogDescription>
        </DialogHeader>
        {all.length > 6 ? (
          <Input
            icon={<MagnifyingGlass />}
            placeholder={t('ai_conv_search')}
            aria-label={t('ai_conv_search')}
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
        ) : (
          <span />
        )}
        <div className="min-h-32 overflow-y-auto">
          {projects.isPending || lists.some((l) => l.isPending) ? (
            <Loader className="py-8" />
          ) : shown.length ? (
            <ul className="grid gap-0.5">
              {shown.map(({ p, c }) => (
                <li key={c.id} className="group flex items-center gap-1 rounded-lg hover:bg-accent/60">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(convPath(p.id, c.id));
                    }}
                    className="grid min-w-0 flex-1 gap-0.5 rounded-lg px-3 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate text-sm">
                      <bdi>{c.title || t('ai_conv_untitled')}</bdi>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {p.name ? (
                        <>
                          <bdi>{p.name}</bdi> ·{' '}
                        </>
                      ) : null}
                      {day.format(new Date(c.archived!))}
                      {c.review ? ` · ${t('atelier_conv_review')}` : ''}
                    </span>
                  </button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('archive_back_named', { title: c.title || t('ai_conv_untitled') })}
                    title={t('archive_back')}
                    onClick={() => back(p.id, c.id)}
                  >
                    <ArrowUUpLeft className="rtl:-scale-x-100" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('ai_conv_delete_one', { title: c.title || t('ai_conv_untitled') })}
                    title={t('ai_conv_delete_short')}
                    onClick={() => remove(p.id, c.id)}
                    className="me-1"
                  >
                    <Trash />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t(all.length ? 'archive_none_found' : 'archive_none')}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/*
 * From a chat to a project (DECISIONS.md D198): a conversation there that knows what was said, with the chat's
 * artifacts attached to its first message. The chat stays as it is.
 */
import { CodeSimple } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { buttonClass } from '@craeftware/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@craeftware/ui/dialog';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, useProjects } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { Monogram } from '@/Monogram';
import { convPath } from './chats';
import { draftKey, updateDraft } from './drafts';

export function ToCodeDialog({
  cid,
  ask = '',
  open,
  onClose,
}: {
  cid: string;
  /** What is to be done there, as the AI said it: the person reads it in the box before it goes. */
  ask?: string;
  open: boolean;
  onClose(): void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const found = (useProjects().data ?? []).filter((p) => p.found);
  const go = useMutation({
    mutationFn: (project: string) =>
      api<{ id: string; files: { upload: string; name: string; size: number }[] }>(`/api/chats/${cid}/code`, {
        body: { project },
      }),
    onSuccess: ({ id, files }, project) => {
      updateDraft(draftKey(project, id), () => ({
        text: ask,
        items: files.map((f) => ({ ...f, id: f.upload, kind: 'file' as const })),
      }));
      void qc.invalidateQueries({ queryKey: ['conversations', project] });
      onClose();
      navigate(convPath(project, id));
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="grid max-h-[80svh] max-w-md grid-rows-[auto_minmax(0,1fr)] gap-4">
        <DialogHeader>
          <DialogTitle>{t('chat_to_code')}</DialogTitle>
          <DialogDescription>{t('chat_to_code_lead')}</DialogDescription>
        </DialogHeader>
        {found.length ? (
          <ul className="grid content-start gap-0.5 overflow-y-auto">
            {found.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={go.isPending}
                  onClick={() => go.mutate(p.id)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <Monogram name={p.name} />
                  <bdi className="truncate">{p.name}</bdi>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Link to="/new" className={buttonClass('default', 'sm', 'w-fit')}>
            {t('nav_new_client')}
          </Link>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Under an answer that says it needs a project. */
export function NeedsProject({ why, onGo }: { why: string; onGo(): void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <CodeSimple aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-[1_1_14rem] text-sm">
        {t('chat_needs')}
        <span dir="auto" className="block text-xs text-muted-foreground">
          {why}
        </span>
      </p>
      <button type="button" className={buttonClass('default', 'sm')} onClick={onGo}>
        {t('chat_to_code')}
      </button>
    </div>
  );
}

/*
 * Messages that wait for the AI to be done (DECISIONS.md D208), above the box: each can go now, in the middle of the
 * work, be changed, or be taken away. They are the server's, kept with the conversation.
 */
import { ArrowUp, ClockCountdown, Paperclip, PencilSimple, X } from '@phosphor-icons/react';
import { Button } from '@craeftware/ui/button';
import { toast } from '@craeftware/ui/toast';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { Attachment } from './Attachments';
import { putBack } from './drafts';

export type Waiting = { id: string; text: string; attached?: { upload: string; name: string; size: number }[] };
type Back = { text: string; items: Attachment[] };

/** Taken out of the list, whole: null when it had left already. */
export const takeBack = (at: string, id: string) =>
  api<Back>(`${at}/queue/${id}`, { method: 'DELETE' }).catch(() => null);

export function WaitingMessages({
  at,
  draft,
  queue,
  onSent,
  onChange,
}: {
  /** The conversation's address. */
  at: string;
  draft: string;
  queue: Waiting[];
  /** One the AI reads now. */
  onSent(q: Waiting): void;
  /** One is back in the box. */
  onChange(): void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ['conversation'] });
  if (!queue.length) return null;
  const send = (q: Waiting) =>
    void api(`${at}/queue/${q.id}/send`, { method: 'POST', body: {} })
      .then(() => onSent(q))
      .catch((e) => toast.error(t(errorKey(e))))
      .finally(refresh);
  const change = (q: Waiting) =>
    void takeBack(at, q.id).then((x) => {
      if (x) putBack(draft, x.text, x.items);
      refresh();
      onChange();
    });
  const remove = (q: Waiting) =>
    void takeBack(at, q.id).then((x) => {
      refresh();
      if (x)
        toast(t('queue_removed'), {
          action: { label: t('queue_back'), onClick: () => putBack(draft, x.text, x.items) },
        });
    });
  return (
    <section aria-label={t('queue_title')} className="mb-2 rounded-xl border bg-card p-1.5">
      <p className="flex items-center gap-1.5 px-1.5 pt-0.5 pb-1 text-xs text-muted-foreground">
        <ClockCountdown aria-hidden className="size-3.5" />
        {t('queue_lead')}
      </p>
      <ul className="max-h-40 overflow-y-auto">
        {queue.map((q) => (
          <li key={q.id} className="flex items-center gap-1 rounded-lg ps-1.5 hover:bg-accent/50">
            <span dir="auto" title={q.text} className="min-w-0 flex-1 truncate text-start text-sm">
              {q.text}
            </span>
            {q.attached?.length ? (
              <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground">
                <Paperclip aria-hidden className="size-3" />
                {q.attached.length}
              </span>
            ) : null}
            <Button
              variant="ghost"
              size="icon-xs"
              title={t('queue_now')}
              aria-label={t('queue_now')}
              onClick={() => send(q)}
            >
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              title={t('queue_change')}
              aria-label={t('queue_change')}
              onClick={() => change(q)}
            >
              <PencilSimple />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              title={t('queue_remove')}
              aria-label={t('queue_remove')}
              onClick={() => remove(q)}
            >
              <X />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

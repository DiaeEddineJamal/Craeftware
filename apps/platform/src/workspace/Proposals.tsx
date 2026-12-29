/*
 * Notes an AI would keep for every project (DECISIONS.md D197): each waits for the person's word, as a wrong one
 * would reach them all. Shown in the conversation that proposed it, and with the memory of every project.
 */
import { Brain } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@craeftware/ui/button';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { useShared, type Proposal } from './Context';

export function Proposals({ list }: { list: Proposal[] }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const settle = useMutation({
    mutationFn: ({ id, keep }: { id: string; keep: 'all' | 'project' | 'no' }) =>
      api(`/api/atelier/proposals/${id}`, { body: { keep } }),
    onError: (e) => toast.error(t(errorKey(e))),
    // every project's window shows them
    onSettled: () => qc.invalidateQueries({ queryKey: ['atelier-context'] }),
  });
  return (
    <ul className="grid gap-2">
      {list.map((p) => (
        <li key={p.id} className="grid gap-3 rounded-xl border bg-card p-3.5">
          <div className="flex items-start gap-2.5 text-sm">
            <Brain aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <p className="min-w-0">
              <span className="block text-xs text-muted-foreground">{t('mem_ask')}</span>
              <span dir="auto">{p.text}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2 ps-6.5">
            {(['all', 'project', 'no'] as const).map((keep) => (
              <Button
                key={keep}
                size="sm"
                variant={keep === 'all' ? 'default' : keep === 'project' ? 'outline' : 'ghost'}
                disabled={settle.isPending}
                onClick={() => settle.mutate({ id: p.id, keep })}
              >
                {t(`mem_keep_${keep}`)}
              </Button>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Those a conversation's AI made. */
export function ConversationProposals({ projectId, cid }: { projectId: string; cid: string }) {
  const { data } = useShared(projectId);
  const own = data?.proposals.filter((p) => p.conversation === cid) ?? [];
  return own.length ? <Proposals list={own} /> : null;
}

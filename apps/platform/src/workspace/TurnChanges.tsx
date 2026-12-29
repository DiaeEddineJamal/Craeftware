/*
 * What one turn changed (DECISIONS.md D158), in the thread: its files and lines counted under the reply, and
 * its own diff on a click. The review shows the whole proposal; this shows one step of it.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@craeftware/ui/dialog';
import { Loader } from '@craeftware/ui/loader';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { DiffView } from './DiffView';

export type Changed = { files: number; added: number; removed: number };

export function TurnChanges({
  projectId,
  cid,
  turn,
  changed,
}: {
  projectId: string;
  cid: string;
  turn: string;
  changed: Changed;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const diff = useQuery({
    queryKey: ['turn-changes', cid, turn],
    queryFn: async () =>
      (await api<{ diff: string }>(`/api/projects/${projectId}/conversations/${cid}/turns/${turn}/changes`)).diff,
    enabled: open,
    staleTime: Infinity,
  });
  const n = new Intl.NumberFormat(locale);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t('ai_turn_changed', { n: changed.files })}
        <span dir="ltr" className="font-mono">
          <span className="text-[color-mix(in_oklab,var(--success)_60%,black)] dark:text-success">
            +{n.format(changed.added)}
          </span>{' '}
          <span className="text-destructive">−{n.format(changed.removed)}</span>
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t('ai_turn_changes')}</DialogTitle>
            <DialogDescription>{t('ai_turn_changes_lead')}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[65svh] min-w-0 overflow-y-auto">
            {diff.isPending ? <Loader /> : null}
            {diff.error ? <p className="text-sm text-destructive">{t(errorKey(diff.error))}</p> : null}
            {diff.data ? <DiffView diff={diff.data} /> : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

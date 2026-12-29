/*
 * Asks before what cannot be taken back (DECISIONS.md D202): the changes an AI made, a conversation, the work of the
 * AIs when the app closes. `ask` gives the person's answer; closing the question any other way is a no.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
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
import { useI18n } from '@/i18n/i18n';

type Question = { title: string; lead: string; yes: string; no?: string };

export function useConfirm(): [ReactNode, (q: Question) => Promise<boolean>] {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // its words stay while it goes away
  const [q, setQ] = useState<Question | null>(null);
  const answer = useRef<(yes: boolean) => void>(undefined);
  const say = (yes: boolean) => {
    answer.current?.(yes);
    answer.current = undefined;
    setOpen(false);
  };
  // gone from the screen, nobody can answer any more
  useEffect(() => () => answer.current?.(false), []);
  const ask = (next: Question) => {
    answer.current?.(false);
    setQ(next);
    setOpen(true);
    return new Promise<boolean>((resolve) => (answer.current = resolve));
  };
  const dialog = (
    <AlertDialog open={open} onOpenChange={(o) => !o && say(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{q?.title}</AlertDialogTitle>
          <AlertDialogDescription>{q?.lead}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{q?.no ?? t('cancel')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => say(true)}>
            {q?.yes}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return [dialog, ask];
}

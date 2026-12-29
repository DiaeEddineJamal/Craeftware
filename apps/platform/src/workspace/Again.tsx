/*
 * Start again from a message (DECISIONS.md D190): another conversation that knows this one up to there, with the files
 * as they were. This one stays whole, so nothing is ever lost by going back.
 */
import { ArrowBendUpLeft, ChatsCircle, GitFork } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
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
import { Button } from '@craeftware/ui/button';
import { Spinner } from '@craeftware/ui/loader';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { SentFile } from './Attachments';
import { CHATS, convPath } from './chats';
import { draftKey, updateDraft } from './drafts';

/** A button that stays quiet until its message is looked at; there all the time without a pointer that hovers. */
export const QUIET =
  'text-muted-foreground transition-opacity duration-150 motion-reduce:transition-none focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/turn:opacity-100';

export type Origin = { cid: string; title: string; turn: string; files: 'then' | 'now' };

/** `before`: up to what came before the person's message, which goes back in the box to be written differently. */
export function AgainButton({
  projectId,
  cid,
  turn,
  before,
}: {
  projectId: string;
  cid: string;
  turn: { id: string; prompt: string; attached?: SentFile[] };
  before?: boolean;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  const start = async (now = false) => {
    if (busy) return;
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>(`/api/projects/${projectId}/conversations/${cid}/again`, {
        body: { turn: turn.id, ...(before ? { before } : {}), ...(now ? { now } : {}) },
      });
      if (before)
        updateDraft(draftKey(projectId, id), () => ({
          text: turn.prompt,
          items: (turn.attached ?? []).map((f) => ({ ...f, id: f.upload, kind: 'file' as const })),
        }));
      void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
      navigate(convPath(projectId, id));
    } catch (e) {
      if (e instanceof PlatformError && e.code === 'again_files') setGone(true);
      else toast.error(t(errorKey(e)));
    } finally {
      setBusy(false);
    }
  };
  const words = t(before ? 'again_before' : 'again_here');
  return (
    <>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={words}
        title={words}
        disabled={busy}
        onClick={() => void start()}
        className={QUIET}
      >
        {busy ? <Spinner size={14} /> : <ArrowBendUpLeft className="rtl:-scale-x-100" />}
      </Button>
      <AlertDialog open={gone} onOpenChange={setGone}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('again_gone_title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('again_gone')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void start(true)}>{t('again_now')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Over a conversation that carries on a chat (D198). */
export function FromChat({ chat }: { chat: { cid: string; title: string } }) {
  const { t } = useI18n();
  return (
    <p className="flex items-start gap-1.5 text-xs text-pretty text-muted-foreground">
      <ChatsCircle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {t('chat_from')}{' '}
        <Link to={convPath(CHATS, chat.cid)} className="underline underline-offset-2 hover:text-foreground">
          <bdi>{chat.title || t('chat_untitled')}</bdi>
        </Link>
      </span>
    </p>
  );
}

/** Over a conversation started again from another: which one, a click away. */
export function AgainNote({ projectId, from }: { projectId: string; from: Origin }) {
  const { t } = useI18n();
  return (
    <p className="flex items-start gap-1.5 text-xs text-pretty text-muted-foreground">
      <GitFork aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {t('again_from')}{' '}
        <Link
          to={`${convPath(projectId, from.cid)}#t-${from.turn}`}
          className="underline underline-offset-2 hover:text-foreground"
        >
          <bdi>{from.title || t('ai_conv_untitled')}</bdi>
        </Link>
        {from.files === 'now' ? ` · ${t('again_from_now')}` : ''}
      </span>
    </p>
  );
}

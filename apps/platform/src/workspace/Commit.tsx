/*
 * After Apply (DECISIONS.md D129, D148): the card that says what was written, with Undo and Commit. Commit
 * shows the files, a message drawn from the conversation to edit, and what is left out and why; it commits
 * those files only and pushes nothing. Undo after a commit says first that the commit stays.
 */
import { ArrowCounterClockwise, GitCommit, WarningCircle } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@craeftware/ui/dialog';
import { Loader, Spinner } from '@craeftware/ui/loader';
import { Textarea } from '@craeftware/ui/textarea';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { PullButton, type Pull } from './PullRequest';

/** The last Apply, while it can be undone (D129), and its commit once made. */
export type Undo = {
  id: string;
  at: string;
  files: string[];
  turns: string[];
  commit?: { hash: string; branch: string; files: string[] };
  /** Files it deleted that only this Undo has (D206). */
  only?: string[];
};
type Plan = {
  problem: string | null;
  branch: string | null;
  files: { path: string; kind: 'added' | 'changed' | 'deleted'; edited: boolean }[];
  left: { path: string; reason: 'mixed' | 'gone' | 'ignored' | 'changed' }[];
  message: string;
};
const short = (hash: string) => hash.slice(0, 7);

export function AppliedCard({
  projectId,
  cid,
  undo,
  pull,
  onUndo,
  onCommitted,
}: {
  projectId: string;
  cid: string;
  undo: Undo;
  /** The conversation's pull request (D179), when it has one. */
  pull?: Pull | null;
  onUndo(): void;
  onCommitted(): void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  // said by the card at once, before the conversation is read again
  const [made, setMade] = useState<{ of: string; commit: NonNullable<Undo['commit']> } | null>(null);
  const commit = undo.commit ?? (made?.of === undo.id ? made.commit : undefined);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <p className="min-w-0 flex-1 text-sm">
        {commit
          ? t('ai_committed', { hash: short(commit.hash), branch: commit.branch })
          : t('ai_undo_lead', { n: undo.files.length })}
        <span className="block text-xs text-pretty text-muted-foreground">
          {t(commit ? 'ai_undo_committed_hint' : 'ai_undo_hint')}
        </span>
      </p>
      <span className="flex flex-wrap gap-2">
        <PullButton size="sm" projectId={projectId} cid={cid} pull={pull} onDone={onCommitted} />
        <Button size="sm" variant="outline" onClick={() => (commit ? setAsking(true) : onUndo())}>
          <ArrowCounterClockwise />
          {t('ai_undo')}
        </Button>
        {commit ? null : (
          <Button size="sm" onClick={() => setOpen(true)}>
            <GitCommit />
            {t('ai_commit')}
          </Button>
        )}
      </span>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <CommitForm
            projectId={projectId}
            cid={cid}
            onClose={() => setOpen(false)}
            onCommitted={(c) => {
              setMade({ of: undo.id, commit: c });
              setOpen(false);
              toast.success(t('ai_committed', { hash: short(c.hash), branch: c.branch }));
              onCommitted();
            }}
          />
        </DialogContent>
      </Dialog>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('ai_undo_committed_title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('ai_undo_committed_lead', { hash: short(commit?.hash ?? '') })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={onUndo}>{t('ai_undo')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CommitForm({
  projectId,
  cid,
  onClose,
  onCommitted,
}: {
  projectId: string;
  cid: string;
  onClose(): void;
  onCommitted(c: NonNullable<Undo['commit']>): void;
}) {
  const { t } = useI18n();
  const field = useId();
  const url = `/api/projects/${projectId}/conversations/${cid}/commit`;
  // read afresh each time it opens: the project may have changed since
  const plan = useQuery({ queryKey: ['commit', projectId, cid], queryFn: () => api<Plan>(url), gcTime: 0 });
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: MessageKey; output?: string } | null>(null);
  const message = typed ?? plan.data?.message ?? '';
  const files = plan.data?.files ?? [];
  const submit = async () => {
    if (busy || !message.trim() || !files.length) return;
    setBusy(true);
    setError(null);
    try {
      onCommitted(await api(url, { body: { message, files: files.map((f) => f.path) } }));
    } catch (e) {
      setError({ key: errorKey(e), output: e instanceof PlatformError ? e.details.output : undefined });
      void plan.refetch();
    } finally {
      setBusy(false);
    }
  };
  const problem = plan.error ? errorKey(plan.error) : plan.data?.problem ? `error_${plan.data.problem}` : null;
  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{t('ai_commit_title')}</DialogTitle>
        {plan.data?.branch && !problem ? (
          <DialogDescription>{t('ai_commit_lead', { branch: plan.data.branch })}</DialogDescription>
        ) : null}
      </DialogHeader>
      {plan.isPending ? <Loader className="py-6" /> : null}
      {problem ? <p className="text-pretty">{t(problem as MessageKey)}</p> : null}
      {files.length ? (
        <>
          <div className="grid gap-1.5">
            <label htmlFor={field} className="font-medium">
              {t('ai_commit_message')}
            </label>
            <Textarea
              id={field}
              dir="auto"
              rows={3}
              maxLength={5000}
              autoFocus
              value={message}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
          </div>
          <ul className="grid max-h-40 gap-1 overflow-y-auto rounded-lg border bg-muted/40 px-3 py-2">
            {files.map((f) => (
              <li key={f.path} className="grid">
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs" title={f.path}>
                    <bdi dir="ltr">{f.path}</bdi>
                  </span>
                  <span className="text-xs text-muted-foreground">{t(`ai_kind_${f.kind}`)}</span>
                </span>
                {f.edited ? <span className="text-xs text-muted-foreground">{t('ai_commit_edited')}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {plan.data?.left.length ? (
        <section className="grid gap-1">
          <h3 className="text-xs font-medium">{t('ai_commit_left')}</h3>
          <ul className="grid max-h-32 gap-1.5 overflow-y-auto">
            {plan.data.left.map((f) => (
              <li key={f.path} className="grid text-xs text-muted-foreground">
                <span className="truncate font-mono text-foreground" title={f.path}>
                  <bdi dir="ltr">{f.path}</bdi>
                </span>
                {t(`ai_commit_left_${f.reason}`)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {error ? (
        <div role="alert" className="grid min-w-0 gap-2">
          <p className="flex items-start gap-1.5 text-destructive">
            <WarningCircle aria-hidden weight="fill" className="mt-0.5 size-4 shrink-0" />
            {t(error.key)}
          </p>
          {error.output ? (
            <pre
              dir="ltr"
              tabIndex={0}
              aria-label={t('ai_commit_output')}
              className="max-h-48 overflow-auto rounded-lg border bg-muted/40 px-3 py-2 text-start font-mono text-xs whitespace-pre-wrap"
            >
              {error.output}
            </pre>
          ) : null}
        </div>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t(files.length ? 'cancel' : 'ai_img_view_close')}
        </Button>
        {files.length ? (
          <Button type="submit" disabled={busy || !message.trim()}>
            {busy ? <Spinner size={14} /> : <GitCommit />}
            {t(busy ? 'ai_commit_running' : 'ai_commit')}
          </Button>
        ) : null}
      </DialogFooter>
    </form>
  );
}

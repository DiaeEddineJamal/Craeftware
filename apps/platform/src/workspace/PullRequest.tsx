/*
 * The conversation's pull request (DECISIONS.md D179): a button in the review and after Apply, the window that
 * says where it goes and as whom, with a title and a text to edit, and the card of the one that is open. Nothing
 * reaches GitHub before the person presses the window's button.
 */
import { ArrowSquareOut, GitPullRequest, WarningCircle } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Button, buttonClass, type ButtonProps } from '@frescokit/ui/button';
import { Checkbox } from '@frescokit/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@frescokit/ui/dialog';
import { Input } from '@frescokit/ui/input';
import { Label } from '@frescokit/ui/label';
import { Loader, Spinner } from '@frescokit/ui/loader';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@frescokit/ui/select';
import { Textarea } from '@frescokit/ui/textarea';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useJob } from '@/jobs';

/** What the conversation says of its pull request, as last seen. */
export type Pull = {
  number: number;
  url: string;
  state: 'open' | 'merged' | 'closed';
  fullName: string;
  branch: string;
  base: string;
};
type Plan = {
  repo: string;
  private: boolean;
  account: string;
  base: string;
  bases: string[];
  branch: string;
  update: { number: number; url: string } | null;
  files: { path: string; kind: 'added' | 'changed' | 'reverted' }[];
  left: { path: string; reason: 'mixed' | 'missing' | 'changed' | 'ignored' | 'deleted' | 'link' }[];
  ahead: number;
  /** All that would be sent and where, in one mark: sent back, so only what was seen goes. */
  print: string;
  title: string;
  body: string;
};

/** `files`: those chosen in the review; none after an Apply, whose files are known. */
type Of = { projectId: string; cid: string; files?: string[] };

/** A push asked from the window: it goes on when the window closes, and says how it ended. */
type Sending = {
  busy: boolean;
  step?: string;
  error: { key: MessageKey; output: string[] } | null;
  send(body: object, updating: boolean): void;
};

export function PullButton({
  projectId,
  cid,
  files,
  pull,
  onDone,
  ...button
}: Of & { pull?: Pull | null; onDone(): void } & Pick<ButtonProps, 'size' | 'variant' | 'disabled'>) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<{ key: MessageKey; pushed: boolean } | null>(null);
  const failed = (e: unknown, pushed: boolean) => {
    setError({ key: errorKey(e), pushed });
    // the window is closed: said where the person is
    if (!open) toast.error(t(errorKey(e)));
  };
  const job = useJob((e) => {
    if (e.type === 'failed') return failed(new PlatformError(0, e.error), true);
    const { number, url } = e.result as { number: number; url: string };
    toast.success(t(updating ? 'pr_updated' : 'pr_created', { n: number }), {
      action: { label: t('pr_open'), onClick: () => window.open(url, '_blank', 'noopener,noreferrer') },
    });
    setOpen(false);
    onDone();
  });
  const said = (l: string) => !l.startsWith('step ');
  const sending: Sending = {
    busy: starting || job.running,
    step: job.lines.findLast((l) => !said(l))?.split(' ')[1],
    // what git or GitHub printed, of the push that failed only; the last line is the error's own code
    error: error && { key: error.key, output: error.pushed ? job.lines.filter(said).slice(0, -1) : [] },
    send(body, isUpdate) {
      setError(null);
      setStarting(true);
      setUpdating(isUpdate);
      api<{ job: string }>(`/api/projects/${projectId}/conversations/${cid}/pull`, { body })
        .then((r) => job.follow(r.job))
        .catch((e) => failed(e, false))
        .finally(() => setStarting(false));
    },
  };
  return (
    <>
      <Button
        variant="outline"
        {...button}
        // a push under way can be looked at, whatever is chosen meanwhile
        disabled={button.disabled && !sending.busy}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        {sending.busy ? <Spinner size={14} /> : <GitPullRequest />}
        {t(pull?.state === 'open' ? 'pr_update' : 'pr_create')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[38rem]">
          <PullForm
            projectId={projectId}
            cid={cid}
            files={files}
            sending={sending}
            known={pull?.state === 'open'}
            onFound={onDone}
            onClose={() => setOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The pull request a conversation has, with the way to it. */
export function PullCard({ pull }: { pull: Pull }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <GitPullRequest aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1 text-sm">
        {t('pr_number', { n: pull.number })}
        <span className="block truncate font-mono text-xs text-muted-foreground" dir="ltr">
          {pull.fullName} · {pull.branch}
        </span>
      </p>
      <a href={pull.url} target="_blank" rel="noreferrer noopener" className={buttonClass('outline', 'sm')}>
        {t('pr_open')}
        <ArrowSquareOut />
      </a>
    </div>
  );
}

function PullForm({
  projectId,
  cid,
  files,
  sending,
  known,
  onFound,
  onClose,
}: Of & {
  sending: Sending;
  /** The page knows of its open pull request; `onFound`: one whose answer was lost turned up. */
  known: boolean;
  onFound(): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  const ids = { title: useId(), body: useId() };
  const { busy, step, error } = sending;
  const [base, setBase] = useState('');
  // read from GitHub each time it opens, and again after a failure: either side may have changed since; not while
  // a push is under way, which changes it
  const plan = useQuery({
    queryKey: ['pull', projectId, cid, base, files],
    queryFn: () =>
      api<Plan>(`/api/projects/${projectId}/conversations/${cid}/pull/plan`, {
        body: { files, ...(base ? { base } : {}) },
      }),
    enabled: !busy,
    gcTime: 0,
    retry: false,
  });
  const { refetch } = plan;
  const wrong = error?.key;
  useEffect(() => {
    if (wrong) void refetch();
  }, [wrong, refetch]);
  const p = plan.data;
  const turnedUp = !!p?.update && !known;
  const tell = useRef(onFound);
  useEffect(() => {
    tell.current = onFound;
  });
  useEffect(() => {
    if (turnedUp) tell.current();
  }, [turnedUp]);
  // a base picked that has nothing to take, or that cannot be read, leaves the way back to the others
  const [bases, setBases] = useState<string[]>([]);
  if (p && p.bases.some((b) => !bases.includes(b))) setBases([...new Set([...bases, ...p.bases])]);
  const into = base || p?.base || '';
  const [title, setTitle] = useState<string | null>(null);
  const [body, setBody] = useState<string | null>(null);
  const [draft, setDraft] = useState(false);
  const words = { title: (title ?? p?.title ?? '').trim(), body: body ?? p?.body ?? '' };
  const submit = () => {
    if (busy || plan.isFetching || !p?.files.length || !words.title) return;
    sending.send({ ...words, draft, files, shown: { base: p.base, print: p.print } }, !!p.update);
  };
  const problem = plan.error ? errorKey(plan.error) : p && !p.files.length ? 'error_pr_nothing' : null;
  const why = plan.error instanceof PlatformError ? (plan.error.details.output as string | undefined) : undefined;
  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{p?.update ? t('pr_update_title', { n: p.update.number }) : t('pr_create')}</DialogTitle>
        {p ? (
          // where it goes and as whom, before anything is sent
          <DialogDescription>
            {t(p.private ? 'pr_where_private' : 'pr_where_public', { repo: p.repo, account: p.account })}
          </DialogDescription>
        ) : null}
      </DialogHeader>
      {plan.isPending && !busy ? (
        <div className="grid justify-items-center gap-2 py-6 text-muted-foreground">
          <Loader />
          {t('pr_reading')}
        </div>
      ) : null}
      {problem ? <p className="text-pretty">{t(problem)}</p> : null}
      {problem && p?.update ? (
        <a
          href={p.update.url}
          target="_blank"
          rel="noreferrer noopener"
          className={buttonClass('outline', 'sm', 'justify-self-start')}
        >
          {t('pr_open')}
          <ArrowSquareOut />
        </a>
      ) : null}
      {why ? <Output text={why} /> : null}
      {bases.length && !p?.update && (p?.files.length || bases.length > 1) ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {p ? (
            <span className="min-w-0 truncate rounded-md border bg-muted/40 px-2 py-1 font-mono" dir="ltr">
              {p.branch}
            </span>
          ) : null}
          {t('pr_into')}
          {bases.length > 1 ? (
            <Select value={into} onValueChange={setBase} disabled={busy}>
              <SelectTrigger className="h-7 w-auto min-w-28 font-mono text-xs" aria-label={t('pr_base')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {bases.map((b) => (
                  <SelectItem key={b} value={b}>
                    {b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="rounded-md border bg-muted/40 px-2 py-1 font-mono" dir="ltr">
              {into}
            </span>
          )}
        </div>
      ) : null}
      {p?.files.length ? (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor={ids.title}>{t(p.update ? 'ai_commit_message' : 'pr_title')}</Label>
            <Input
              id={ids.title}
              dir="auto"
              autoFocus
              maxLength={250}
              value={title ?? p.title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          {p.update ? null : (
            <div className="grid gap-1.5">
              <Label htmlFor={ids.body}>{t('pr_body')}</Label>
              <Textarea
                id={ids.body}
                dir="auto"
                rows={4}
                maxLength={60_000}
                value={words.body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>
          )}
          <ul className="grid max-h-40 gap-1 overflow-y-auto rounded-lg border bg-muted/40 px-3 py-2">
            {p.files.map((f) => (
              <li key={f.path} className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-xs" title={f.path}>
                  <bdi dir="ltr">{f.path}</bdi>
                </span>
                <span className="text-xs text-muted-foreground">
                  {t(f.kind === 'reverted' ? 'pr_kind_reverted' : `ai_kind_${f.kind}`)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {p?.left.length ? (
        <section className="grid gap-1">
          <h3 className="text-xs font-medium">{t('pr_left')}</h3>
          <ul className="grid max-h-32 gap-1.5 overflow-y-auto">
            {p.left.map((f) => (
              <li key={f.path} className="grid text-xs text-muted-foreground">
                <span className="truncate font-mono text-foreground" title={f.path}>
                  <bdi dir="ltr">{f.path}</bdi>
                </span>
                {t(`pr_left_${f.reason}`)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {p?.files.length && p.ahead ? (
        <p className="text-xs text-pretty text-muted-foreground">{t('pr_ahead', { n: p.ahead, base: p.base })}</p>
      ) : null}
      {error && !busy ? (
        <div role="alert" className="grid min-w-0 gap-2">
          <p className="flex items-start gap-1.5 text-destructive">
            <WarningCircle aria-hidden weight="fill" className="mt-0.5 size-4 shrink-0" />
            {t(error.key)}
          </p>
          {error.output.length ? <Output text={error.output.join('\n')} /> : null}
        </div>
      ) : null}
      {busy ? (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <Spinner size={14} />
          <span>
            {t(step === 'push' ? 'pr_pushing' : step === 'open' ? 'pr_opening' : 'pr_preparing')} {t('pr_background')}
          </span>
        </p>
      ) : null}
      <DialogFooter className="items-center">
        {p?.files.length && !p.update ? (
          <span className="me-auto">
            <Checkbox checked={draft} onCheckedChange={(on) => setDraft(on === true)} label={t('pr_draft')} />
          </span>
        ) : null}
        <Button type="button" variant="outline" onClick={onClose}>
          {/* closing does not call a push back */}
          {t(p?.files.length && !busy ? 'cancel' : 'ai_img_view_close')}
        </Button>
        {p?.files.length ? (
          <Button type="submit" disabled={busy || plan.isFetching || !words.title}>
            <GitPullRequest />
            {t(p.update ? 'pr_push_update' : 'pr_create')}
          </Button>
        ) : null}
      </DialogFooter>
    </form>
  );
}

function Output({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <pre
      dir="ltr"
      tabIndex={0}
      aria-label={t('ai_commit_output')}
      className="max-h-48 min-w-0 overflow-auto rounded-lg border bg-muted/40 px-3 py-2 text-start font-mono text-xs whitespace-pre-wrap"
    >
      {text}
    </pre>
  );
}

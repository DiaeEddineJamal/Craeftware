/*
 * The conversation's pull request, followed (DECISIONS.md D183): its checks, its review comments and whether it
 * clashes, read again while it is open, each with a button that hands it to the AI. What the AI changes goes
 * through the review as ever; its answer to a clash is shown here, then sent with a click.
 */
import {
  ArrowSquareOut,
  ArrowsClockwise,
  ChatCircleText,
  CheckCircle,
  CircleDashed,
  GitMerge,
  GitPullRequest,
  Wrench,
  XCircle,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Button, buttonClass } from '@craeftware/ui/button';
import { Checkbox } from '@craeftware/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@craeftware/ui/dialog';
import { Loader, Spinner } from '@craeftware/ui/loader';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useJob } from '@/jobs';
import { DiffView } from './DiffView';
import { CleanButton, LandButton } from './PullLand';
import type { Pull } from './PullRequest';
import { PullWatch } from './PullWatch';

type Check = { id: string; name: string; state: 'passed' | 'failed' | 'running' | 'skipped'; url: string | null };
type Remark = {
  key: string;
  path: string | null;
  line: number | null;
  outdated: boolean;
  url: string | null;
  said: { author: string; text: string }[];
  known: boolean;
  given: boolean;
};
type Follow = {
  pull: { state: Pull['state']; draft: boolean; base: string };
  merge: 'clean' | 'conflict' | 'unknown';
  behind: boolean;
  blocked: boolean;
  review: 'approved' | 'changes' | 'required' | null;
  checks: Check[];
  partial: boolean;
  remarks: Remark[];
};
export type HandOff = { note: string; files: { name: string; text: string }[] };

type What = 'checks' | 'remarks' | 'merge';

/** While a check runs, or GitHub works out whether it clashes, it is asked for more often. */
const SOON = 20_000;
const LATER = 90_000;

export function PullCard({
  projectId,
  cid,
  pull,
  onAsk,
  onChanged,
}: {
  projectId: string;
  cid: string;
  pull: Pull;
  /** Sends a request to the AI, with what it needs; `merge`: with the files that clash. */
  onAsk(text: string, more: (() => Promise<HandOff>) | 'merge'): Promise<unknown>;
  /** The conversation changed on the server: merged, closed, a clash sent. */
  onChanged(): void;
}) {
  const { t } = useI18n();
  const url = `/api/projects/${projectId}/conversations/${cid}/pull`;
  const open = pull.state === 'open';
  const now = useQuery({
    queryKey: ['pull-follow', projectId, cid, pull.number],
    queryFn: async () => {
      const f = await api<Follow>(`${url}/follow`);
      if (f.pull.state !== pull.state || f.pull.base !== pull.base) onChanged();
      return f;
    },
    // a closed one can be opened again on GitHub, which restarts its checks; a merged one is done
    enabled: pull.state !== 'merged',
    retry: false,
    refetchInterval: (q) => {
      if (!open) return false;
      const f = q.state.data;
      return f && (f.merge === 'unknown' || f.checks.some((c) => c.state === 'running')) ? SOON : LATER;
    },
  });
  // the merge window stays through what is read of GitHub meanwhile
  const [landing, setLanding] = useState(false);
  // something was done by itself (D191): what GitHub says of it is not what it was
  const done = pull.watch?.log.length ?? 0;
  const { refetch } = now;
  useEffect(() => {
    if (done && open) void refetch();
  }, [done, open, refetch]);
  const [setting, setSetting] = useState(false);
  const [readying, setReadying] = useState(false);
  const makeReady = () => {
    setReadying(true);
    api(`${url}/ready`, { body: {} })
      .then(() => now.refetch())
      .catch((e) =>
        toast.error(t(errorKey(e)), {
          description: e instanceof PlatformError ? (e.details.output as string | undefined) : undefined,
        }),
      )
      .finally(() => setReadying(false));
  };
  const [asking, setAsking] = useState<What | null>(null);
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [all, setAll] = useState(false);
  const f = open ? now.data : undefined;
  const failed = f?.checks.filter((c) => c.state === 'failed') ?? [];
  const running = f?.checks.filter((c) => c.state === 'running').length ?? 0;
  const passed = f?.checks.filter((c) => c.state === 'passed').length ?? 0;
  const remarks = f?.remarks ?? [];
  // ticked at first: those of people of the repository that the AI was not given yet
  const ticked = (r: Remark) => chosen[r.key] ?? (r.known && !r.given);
  const picked = remarks.filter(ticked);
  const shown = all ? remarks : remarks.slice(0, 4);

  const ask = async (what: What) => {
    if (asking) return;
    setAsking(what);
    try {
      const n = pull.number;
      if (what === 'merge') await onAsk(t('pf_ask_merge', { n, base: pull.base }), 'merge');
      else {
        const ids = what === 'checks' ? failed.map((c) => c.id) : picked.map((r) => r.key);
        await onAsk(t(what === 'checks' ? 'pf_ask_checks' : 'pf_ask_remarks', { n }), () =>
          api<HandOff>(`${url}/hand`, { body: { what, ids } }),
        );
        // told apart from new ones, from now on
        if (what === 'remarks') void api(`${url}/given`, { body: { ids } }).then(() => now.refetch());
      }
    } catch (e) {
      const files = e instanceof PlatformError ? (e.details.files as string[] | undefined) : undefined;
      toast.error(t(errorKey(e)), { description: files?.join(', ') });
    } finally {
      setAsking(null);
    }
  };
  const hand = (what: What, words: string) => (
    <Button size="sm" variant="outline" disabled={!!asking} onClick={() => void ask(what)}>
      {asking === what ? <Spinner size={14} /> : <Wrench />}
      {words}
    </Button>
  );
  const state =
    pull.state === 'merged'
      ? t('pf_merged')
      : pull.state === 'closed'
        ? t('pf_closed')
        : f?.review === 'approved'
          ? t('pf_approved')
          : f?.review === 'changes'
            ? t('pf_changes')
            : null;
  // settled on GitHub meanwhile: the answer is for nothing any more
  const solved = f?.merge === 'clean' ? undefined : pull.solved;
  return (
    <section aria-label={t('pr_number', { n: pull.number })} className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <GitPullRequest aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-sm">
          {t('pr_number', { n: pull.number })}
          {state ? <span className="text-muted-foreground"> · {state}</span> : null}
          <span className="block truncate font-mono text-xs text-muted-foreground" dir="ltr">
            {pull.fullName} · {pull.branch}
          </span>
        </p>
        <span className="flex gap-2">
          {pull.state !== 'merged' ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('pf_refresh')}
              title={t('pf_refresh')}
              disabled={now.isFetching}
              onClick={() => void now.refetch()}
            >
              <ArrowsClockwise className={now.isFetching ? 'motion-safe:animate-spin' : undefined} />
            </Button>
          ) : null}
          <a href={pull.url} target="_blank" rel="noreferrer noopener" className={buttonClass('outline', 'sm')}>
            {t('pr_open')}
            <ArrowSquareOut />
          </a>
        </span>
      </div>

      {open && now.error ? (
        <p className="border-t px-4 py-3 text-xs text-pretty text-muted-foreground">{t(errorKey(now.error))}</p>
      ) : null}

      {f?.merge === 'conflict' || (f && solved) || f?.behind ? (
        <Part
          icon={<GitMerge aria-hidden className="mt-1.5 size-4 shrink-0 text-muted-foreground" />}
          title={
            solved
              ? t(solved.done ? 'pf_solved' : 'pf_unsolved', { n: solved.files.length, base: pull.base })
              : t(f?.merge === 'conflict' ? 'pf_conflict' : 'pf_behind', { base: pull.base })
          }
          action={
            solved?.done || (!solved && f?.merge !== 'conflict') ? (
              <MergeButton
                url={url}
                pull={{ ...pull, solved }}
                onSent={() => (onChanged(), void now.refetch())}
                onAgain={() => void ask('merge')}
              />
            ) : (
              hand('merge', t(solved ? 'pf_solve_again' : 'pf_solve'))
            )
          }
        />
      ) : null}

      {f?.checks.length ? (
        <Part
          icon={
            failed.length ? (
              <XCircle aria-hidden weight="fill" className="mt-1.5 size-4 shrink-0 text-destructive" />
            ) : running || f.partial ? (
              <CircleDashed
                aria-hidden
                className="mt-1.5 size-4 shrink-0 text-muted-foreground motion-safe:animate-spin"
              />
            ) : (
              <CheckCircle aria-hidden weight="fill" className="mt-1.5 size-4 shrink-0 text-success" />
            )
          }
          title={[
            failed.length ? t('pf_failed', { n: failed.length }) : '',
            running ? t('pf_running', { n: running }) : '',
            passed || (!failed.length && !running) ? t('pf_passed', { n: passed }) : '',
            f.partial ? t('pf_partial') : '',
          ]
            .filter(Boolean)
            .join(' · ')}
          action={failed.length ? hand('checks', t('pf_fix')) : null}
        >
          {failed.length ? (
            <ul className="grid gap-1">
              {failed.map((c) => (
                <li key={c.id} className="min-w-0 text-xs [overflow-wrap:anywhere]">
                  {c.url ? (
                    <a href={c.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                      <bdi>{c.name}</bdi>
                    </a>
                  ) : (
                    <bdi>{c.name}</bdi>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </Part>
      ) : null}

      {remarks.length ? (
        <Part
          icon={<ChatCircleText aria-hidden className="mt-1.5 size-4 shrink-0 text-muted-foreground" />}
          title={t('pf_remarks', { n: remarks.length })}
          // nothing ticked, nothing to hand over
          action={picked.length ? hand('remarks', t('pf_answer', { n: picked.length })) : null}
        >
          <ul className="grid gap-3">
            {shown.map((r) => (
              <RemarkItem
                key={r.key}
                remark={r}
                ticked={ticked(r)}
                onTick={(on) => setChosen((x) => ({ ...x, [r.key]: on }))}
              />
            ))}
          </ul>
          {remarks.length > shown.length ? (
            <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setAll(true)}>
              {t('forge_history_more', { n: remarks.length - shown.length })}
            </Button>
          ) : null}
        </Part>
      ) : null}

      {/* what ends it (D185); a clash or a base that moved on has its own line above */}
      {/* the window stays until its cleaning is done, though the pull request is merged by then (D187) */}
      {landing || (f && ((f.merge === 'clean' && !f.behind && !solved) || (f.pull.draft && f.merge !== 'conflict'))) ? (
        <Part
          icon={<GitMerge aria-hidden className="mt-1.5 size-4 shrink-0 text-muted-foreground" />}
          title={t(
            f?.pull.draft && !landing
              ? 'pl_draft'
              : f?.blocked && !landing
                ? 'pl_blocked'
                : failed.length || running || f?.review === 'changes'
                  ? 'pl_can'
                  : 'pl_ready',
            { base: pull.base },
          )}
          action={
            landing || (!f?.pull.draft && !f?.blocked) ? (
              <LandButton url={url} pull={pull} onOpen={setLanding} onDone={() => (onChanged(), void now.refetch())} />
            ) : f?.pull.draft ? (
              <Button size="sm" variant="outline" disabled={readying} onClick={makeReady}>
                {readying ? <Spinner size={14} /> : <CheckCircle />}
                {t('pl_make_ready')}
              </Button>
            ) : null
          }
        />
      ) : null}
      {f || setting || pull.watch?.log.length ? (
        <PullWatch url={url} pull={pull} onChanged={onChanged} onOpen={setSetting} />
      ) : null}
      {pull.state === 'merged' && !pull.tidy && !landing ? (
        <Part
          icon={<GitMerge aria-hidden className="mt-1.5 size-4 shrink-0 text-muted-foreground" />}
          title={t('pl_clean_part')}
          action={<CleanButton url={url} onDone={onChanged} />}
        />
      ) : null}
    </section>
  );
}

/** A comment, or a thread of them. All of it can be read here, since all of it goes to the AI. */
function RemarkItem({ remark: r, ticked, onTick }: { remark: Remark; ticked: boolean; onTick(on: boolean): void }) {
  const { t } = useI18n();
  const id = useId();
  const [whole, setWhole] = useState(false);
  const author = r.said[0]?.author ?? '';
  const long = r.said.some((s) => s.text.length > 240 || s.text.split('\n').length > 4);
  return (
    <li className="flex min-w-0 items-start gap-2.5">
      <Checkbox
        checked={ticked}
        onCheckedChange={(on) => onTick(on === true)}
        aria-label={t('pf_pick', { name: author })}
        aria-describedby={id}
      />
      <div className="grid min-w-0 flex-1 gap-1 text-xs">
        <p className="text-muted-foreground [overflow-wrap:anywhere]">
          <span id={id}>
            {r.path ? (
              <bdi dir="ltr" className="font-mono">
                {r.path}
                {r.line ? `:${r.line}` : ''}
              </bdi>
            ) : (
              t('pf_whole')
            )}
            {[r.outdated ? t('pf_outdated') : '', r.given ? t('pf_given') : '', r.known ? '' : t('pf_outsider')]
              .filter(Boolean)
              .map((x) => ` · ${x}`)}
          </span>
          {r.url ? (
            <a
              href={r.url}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={t('pf_see', { name: author })}
              aria-describedby={id}
              className="ms-1.5 inline-block align-[-2px]"
            >
              <ArrowSquareOut className="size-3.5" />
            </a>
          ) : null}
        </p>
        {r.said.map((s, i) => (
          <p
            key={i}
            dir="auto"
            className={`${whole ? '' : 'line-clamp-4 '}whitespace-pre-wrap [overflow-wrap:anywhere]`}
          >
            <bdi className="font-medium">{s.author}</bdi> {s.text}
          </p>
        ))}
        {long && !whole ? (
          <button
            type="button"
            aria-describedby={id}
            className="justify-self-start text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => setWhole(true)}
          >
            {t('pf_whole_text')}
          </button>
        ) : null}
      </div>
    </li>
  );
}

function Part({
  icon,
  title,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  action: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 border-t px-4 py-3">
      {icon}
      <div className="grid min-w-0 flex-1 gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="min-w-0 flex-[1_1_12rem] py-1 text-sm text-pretty">{title}</p>
          {action}
        </div>
        {children}
      </div>
    </div>
  );
}

/** The merge that would be sent, seen first: what the AI made of the clashes, or git alone. */
function MergeButton({ url, pull, onSent, onAgain }: { url: string; pull: Pull; onSent(): void; onAgain(): void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<{ key: MessageKey; pushed: boolean } | null>(null);
  const failed = (e: unknown, pushed = false) => {
    setError({ key: errorKey(e), pushed });
    if (!open) toast.error(t(errorKey(e)));
  };
  const job = useJob((e) => {
    if (e.type === 'failed') return failed(new PlatformError(0, e.error), true);
    toast.success(t('pf_sent', { base: pull.base, n: pull.number }));
    setOpen(false);
    onSent();
  });
  const busy = starting || job.running;
  // what git printed, of the push that failed; the last line is the error's own code
  const output = error?.pushed ? job.lines.filter((l) => !l.startsWith('step ')).slice(0, -1) : [];
  const plan = useQuery({
    queryKey: ['pull-merge', url],
    queryFn: () => api<{ base: string; files: { path: string; diff: string }[]; print: string }>(`${url}/merge`),
    enabled: open && !busy,
    gcTime: 0,
    retry: false,
  });
  const send = () => {
    if (busy || !plan.data) return;
    setError(null);
    setStarting(true);
    api<{ job: string }>(`${url}/merge`, { body: { print: plan.data.print } })
      .then((r) => job.follow(r.job))
      .catch((e) => failed(e))
      .finally(() => setStarting(false));
  };
  const p = plan.data;
  // as GitHub has it now
  const base = p?.base ?? pull.base;
  // something moved since the AI solved it: it starts from what is there now
  const why = plan.error ? errorKey(plan.error) : error?.key;
  const again = !busy && (why === 'error_pr_merge_moved' || why === 'error_pr_merge_unsolved');
  const close = (on: boolean) => {
    setOpen(on);
    // settled elsewhere: the card says so
    if (!on && why === 'error_pr_merge_none') onSent();
  };
  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        {busy ? <Spinner size={14} /> : <GitMerge />}
        {t(pull.solved ? 'pf_look' : 'pf_bring', { base: pull.base })}
      </Button>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="grid max-h-[85svh] max-w-[52rem] grid-rows-[auto_minmax(0,1fr)_auto] gap-4">
          <DialogHeader>
            <DialogTitle>{t('pf_merge_title', { base, n: pull.number })}</DialogTitle>
            <DialogDescription>
              {t(pull.solved ? 'pf_merge_lead' : 'pf_merge_clean', { base, repo: pull.fullName })}
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 min-w-0 grid-cols-1 content-start gap-3 overflow-y-auto">
            {plan.isPending && !busy ? <Loader className="py-6" /> : null}
            {plan.error ? <p className="text-pretty">{t(errorKey(plan.error))}</p> : null}
            {p?.files.map((x) =>
              x.diff ? (
                <DiffView key={x.path} diff={x.diff} />
              ) : (
                <p key={x.path} className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  <bdi dir="ltr" className="font-mono">
                    {x.path}
                  </bdi>{' '}
                  · {t('pf_same')}
                </p>
              ),
            )}
            {error && !busy ? (
              <div role="alert" className="grid gap-2">
                <p className="text-destructive">{t(error.key)}</p>
                {output.length ? (
                  <pre
                    dir="ltr"
                    tabIndex={0}
                    aria-label={t('ai_commit_output')}
                    className="max-h-48 overflow-auto rounded-lg border bg-muted/40 px-3 py-2 text-start font-mono text-xs whitespace-pre-wrap"
                  >
                    {output.join('\n')}
                  </pre>
                ) : null}
              </div>
            ) : null}
            {busy ? (
              <p role="status" className="flex items-center gap-2 text-muted-foreground">
                <Spinner size={14} />
                {t('pr_pushing')} {t('pr_background')}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              {t(p && !busy ? 'cancel' : 'ai_img_view_close')}
            </Button>
            {again ? (
              <Button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onAgain();
                }}
              >
                <Wrench />
                {t('pf_solve_again')}
              </Button>
            ) : p ? (
              <Button type="button" disabled={busy || plan.isFetching} onClick={send}>
                <GitMerge />
                {t('pf_send')}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

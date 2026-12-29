/*
 * The end of a conversation's pull request (DECISIONS.md D185): merging it, from a window that says how, as whom and
 * what is still open about it, then what it leaves behind, its branch on GitHub and the project that lacks it.
 * Each is the person's click.
 */
import { Broom, GitMerge, WarningCircle } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@craeftware/ui/button';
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
import { Switch } from '@craeftware/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@craeftware/ui/select';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useJob } from '@/jobs';

type Way = 'merge' | 'squash' | 'rebase';
type Plan = {
  repo: string;
  account: string;
  base: string;
  branch: string;
  sha: string;
  ways: Way[];
  stop: 'draft' | 'conflict' | 'behind' | 'blocked' | 'queue' | 'reading' | null;
  failed: number;
  running: number;
  review: 'approved' | 'changes' | 'required' | null;
  branchGoes: 'itself' | 'ask';
  /** GitHub can do it by itself later (D191). */
  byItself?: boolean;
  /** Files of the conversation it does not have yet. */
  unsent: number;
  /** Its branch was made here. */
  mine: boolean;
};
type Project = {
  state: 'moved' | 'current' | 'changed' | 'apart' | 'busy' | 'failed' | 'elsewhere';
  ahead: number;
  behind: number;
  files?: string[];
  branch?: string;
};
type Left = 'there' | 'gone' | 'moved' | 'used' | 'kept' | 'deleted';
type Cleaned = {
  left: Left;
  branch: string;
  base: string;
  project: Project | null;
  asked: { branch: boolean; project: boolean };
};
type CleanPlan = Omit<Cleaned, 'project' | 'asked'> & { repo: string; project: Project; mine: boolean };

type T = ReturnType<typeof useI18n>['t'];
const some = (files: string[] = []) => files.slice(0, 3).join(', ') + (files.length > 3 ? '…' : '');
/** Why the project was left as it is; null when it was not. */
const whyProject = (t: T, p: Project | null, base: string) =>
  !p || p.state === 'moved' || p.state === 'current'
    ? null
    : t(`pl_project_${p.state}`, { base, files: some(p.files), branch: p.branch || '—' });
const whyBranch = (t: T, left: Left, branch: string) =>
  left === 'moved' || left === 'used' || left === 'kept' ? t(`pl_branch_${left}`, { branch }) : null;

/** All that was asked for and not done, in words. */
const whyLeft = (t: T, c: Cleaned) =>
  [
    whyProject(t, c.project, c.base),
    !c.asked.branch
      ? null
      : c.left === 'there'
        ? t('pl_branch_refused', { branch: c.branch })
        : whyBranch(t, c.left, c.branch),
  ]
    .filter(Boolean)
    .join(' ');

/** The last way someone merged here, offered first the next time. */
const WAY = 'fk-merge-way';

/** A window around a job of GitHub's: its error, what git or GitHub printed, and that it goes on once closed. */
function useSending(open: boolean, onDone: (result: unknown) => void) {
  const { t } = useI18n();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  const failed = (e: unknown) => {
    setError(errorKey(e));
    // the window is closed, or its page: said where the person is
    if (!open || !here.current) toast.error(t(errorKey(e)));
  };
  const job = useJob((e) => (e.type === 'failed' ? failed(new PlatformError(0, e.error)) : onDone(e.result)));
  return {
    busy: starting || job.running,
    error,
    output: error ? job.lines.filter((l) => !l.startsWith('step ')).slice(0, -1) : [],
    reset: () => setError(null),
    send(url: string, body: object) {
      setError(null);
      setStarting(true);
      api<{ job: string }>(url, { body })
        .then((r) => job.follow(r.job))
        .catch(failed)
        .finally(() => setStarting(false));
    },
  };
}
type Sending = ReturnType<typeof useSending>;

function Ended({ sending, working }: { sending: Sending; working: string }) {
  const { t } = useI18n();
  if (sending.busy)
    return (
      <p role="status" className="flex items-center gap-2 text-muted-foreground">
        <Spinner size={14} />
        {working} {t('pr_background')}
      </p>
    );
  if (!sending.error) return null;
  return (
    <div role="alert" className="grid min-w-0 gap-2">
      <p className="flex items-start gap-1.5 text-destructive">
        <WarningCircle aria-hidden weight="fill" className="mt-0.5 size-4 shrink-0" />
        {t(sending.error)}
      </p>
      {sending.output.length ? (
        <pre
          dir="ltr"
          tabIndex={0}
          aria-label={t('ai_commit_output')}
          className="max-h-40 overflow-auto rounded-lg border bg-muted/40 px-3 py-2 text-start font-mono text-xs whitespace-pre-wrap"
        >
          {sending.output.join('\n')}
        </pre>
      ) : null}
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-xs text-pretty text-muted-foreground [overflow-wrap:anywhere]">{children}</p>
);

export function LandButton({
  url,
  pull,
  onDone,
  onOpen,
  later,
}: {
  url: string;
  /** Not now, but when it is ready (D191): a switch in place of the button, and the same window to say how. */
  later?: { on: boolean; busy: boolean; off(): void };
  pull: { number: number; base: string };
  onDone(): void;
  /** Its window is open or a merge is under way: it has to stay on the page. */
  onOpen?(on: boolean): void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [way, setWay] = useState<Way | null>(null);
  const [branch, setBranch] = useState<boolean | null>(null);
  const [project, setProject] = useState(true);
  const sending = useSending(open, (result) => {
    const { base, cleaned } = result as { base: string; cleaned?: Cleaned | null };
    // merged, whatever became of the rest: what is left stays offered on the card
    toast.success(t('pl_merged', { n: pull.number, base }), {
      description: cleaned === null ? t('pl_clean_later') : (cleaned && whyLeft(t, cleaned)) || undefined,
    });
    setOpen(false);
    onDone();
  });
  const [setting, setSetting] = useState(false);
  const plan = useQuery({
    queryKey: ['pull-land', url],
    queryFn: () => api<Plan>(`${url}/land`),
    enabled: open && !sending.busy,
    gcTime: 0,
    // read again each time it opens, and after a refusal
    staleTime: 0,
    retry: false,
    // GitHub is still working out whether it can be merged
    refetchInterval: (q) => (q.state.data?.stop === 'reading' ? 3000 : false),
  });
  const held = open || sending.busy;
  const tell = useRef(onOpen);
  useEffect(() => {
    tell.current = onOpen;
  });
  useEffect(() => tell.current?.(held), [held]);
  const p = plan.data;
  // what it waits for is what holds it back now
  const stop = later && (p?.stop === 'blocked' || p?.stop === 'reading') ? null : p?.stop;
  const kept = localStorage.getItem(WAY) as Way | null;
  const chosen = way ?? (p && kept && p.ways.includes(kept) ? kept : p?.ways[0]) ?? null;
  const drops = p?.branchGoes === 'ask' && (branch ?? p.mine);
  const notes =
    p && !stop && later
      ? [t('pw_online', { base: p.base }), p.unsent ? t('pl_unsent', { n: p.unsent }) : ''].filter(Boolean)
      : p && !stop
        ? [
            p.unsent ? t('pl_unsent', { n: p.unsent }) : '',
            p.failed ? t('pl_failed', { n: p.failed }) : '',
            p.running ? t('pl_running', { n: p.running }) : '',
            p.review === 'changes' ? t('pl_changes') : '',
          ].filter(Boolean)
        : [];
  const can = !!p && !stop && !!chosen;
  const show = () => {
    sending.reset();
    setOpen(true);
  };
  const go = () => {
    localStorage.setItem(WAY, chosen!);
    const { sha, base, repo, account } = p!;
    const body = { way: chosen, sha, base, repo, account, branch: !!drops, project };
    if (!later) return sending.send(`${url}/land`, body);
    setSetting(true);
    api(`${url}/watch`, { method: 'PUT', body: { land: body } })
      .then(() => {
        setOpen(false);
        onDone();
      })
      .catch((e) => (toast.error(t(errorKey(e))), void plan.refetch()))
      .finally(() => setSetting(false));
  };
  return (
    <>
      {later ? (
        <Switch
          aria-label={t('pw_land')}
          checked={later.on}
          disabled={later.busy || setting}
          onCheckedChange={(on) => (on ? show() : later.off())}
        />
      ) : (
        <Button size="sm" onClick={show}>
          {sending.busy ? <Spinner size={14} /> : <GitMerge />}
          {t('pl_merge')}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[34rem]">
          <DialogHeader>
            <DialogTitle>
              {t(later ? 'pw_land_title' : 'pl_title', { n: pull.number, base: p?.base ?? pull.base })}
            </DialogTitle>
            {p ? <DialogDescription>{t('pl_where', { repo: p.repo, account: p.account })}</DialogDescription> : null}
          </DialogHeader>
          {plan.isPending && !sending.busy ? (
            <div className="grid justify-items-center gap-2 py-6 text-muted-foreground">
              <Loader />
              {t('pr_reading')}
            </div>
          ) : null}
          {plan.error ? <p className="text-pretty">{t(errorKey(plan.error))}</p> : null}
          {p && stop ? <p className="text-pretty">{t(`pl_stop_${stop}`, { base: p.base })}</p> : null}
          {p && !stop && !chosen ? <p className="text-pretty">{t('pl_no_way')}</p> : null}
          {can ? (
            <div className="grid min-w-0 gap-4">
              {notes.length ? (
                <ul className="grid gap-1.5 rounded-lg border bg-muted/40 px-3 py-2.5">
                  {notes.map((n) => (
                    <li key={n} className="flex items-start gap-2 text-sm text-pretty">
                      <WarningCircle aria-hidden weight="fill" className="mt-0.5 size-4 shrink-0 text-warning" />
                      {n}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="grid gap-1.5">
                <p className="text-sm font-medium">{t('pl_way')}</p>
                <Select value={chosen!} onValueChange={(x) => setWay(x as Way)} disabled={sending.busy}>
                  <SelectTrigger aria-label={t('pl_way')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {p.ways.map((w) => (
                      <SelectItem key={w} value={w}>
                        {t(`pl_way_${w}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Note>{t(`pl_way_${chosen!}_hint`)}</Note>
              </div>
              <div className="grid gap-2">
                <Checkbox
                  checked={project}
                  disabled={sending.busy}
                  onCheckedChange={(on) => setProject(on === true)}
                  label={t('pl_then_project', { base: p.base })}
                />
                {p.branchGoes === 'ask' ? (
                  <Checkbox
                    checked={!!drops}
                    disabled={sending.busy}
                    onCheckedChange={(on) => setBranch(on === true)}
                    label={t('pl_then_branch', { branch: p.branch })}
                  />
                ) : (
                  <Note>{t('pl_branch_itself')}</Note>
                )}
              </div>
            </div>
          ) : null}
          {can && later ? <Note>{t(p.byItself ? 'pw_by_github' : 'pw_by_here')}</Note> : null}
          <Ended sending={sending} working={t('pl_merging')} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t(can && !sending.busy ? 'cancel' : 'ai_img_view_close')}
            </Button>
            {can ? (
              <Button type="button" disabled={sending.busy || setting || plan.isFetching} onClick={go}>
                <GitMerge />
                {t(later ? 'pw_land' : 'pl_merge')}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** What a merged pull request left behind, seen first. */
export function CleanButton({ url, onDone }: { url: string; onDone(): void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [branch, setBranch] = useState<boolean | null>(null);
  const [project, setProject] = useState(true);
  const sending = useSending(open, (result) => {
    const { cleaned: c } = result as { cleaned: Cleaned };
    const left = whyLeft(t, c);
    if (left) toast(left);
    else toast.success(t('pl_cleaned'));
    setOpen(false);
    onDone();
  });
  const plan = useQuery({
    queryKey: ['pull-clean', url],
    queryFn: () => api<CleanPlan>(`${url}/clean`),
    enabled: open && !sending.busy,
    gcTime: 0,
    // read again each time it opens, and after a refusal
    staleTime: 0,
    retry: false,
  });
  const p = plan.data;
  const canBranch = p?.left === 'there';
  const canProject = p?.project.state === 'moved';
  const asked = { branch: canBranch && (branch ?? p.mine), project: canProject && project };
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          sending.reset();
          setOpen(true);
        }}
      >
        {sending.busy ? <Spinner size={14} /> : <Broom />}
        {t('pl_clean')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[34rem]">
          <DialogHeader>
            <DialogTitle>{t('pl_clean_title')}</DialogTitle>
            {p ? <DialogDescription>{p.repo}</DialogDescription> : null}
          </DialogHeader>
          {plan.isPending && !sending.busy ? <Loader className="py-6" /> : null}
          {plan.error ? <p className="text-pretty">{t(errorKey(plan.error))}</p> : null}
          {p ? (
            <div className="grid min-w-0 gap-3">
              {canProject ? (
                <div className="grid gap-1">
                  <Checkbox
                    checked={project}
                    disabled={sending.busy}
                    onCheckedChange={(on) => setProject(on === true)}
                    label={t('pl_project_moved', { base: p.base, n: p.project.behind })}
                  />
                  {p.project.ahead ? <Note>{t('pl_project_replaced', { n: p.project.ahead })}</Note> : null}
                </div>
              ) : (
                <p className="text-sm text-pretty">
                  {whyProject(t, p.project, p.base) ?? t('pl_project_current', { base: p.base })}
                </p>
              )}
              {canBranch ? (
                <Checkbox
                  checked={!!asked.branch}
                  disabled={sending.busy}
                  onCheckedChange={(on) => setBranch(on === true)}
                  label={t('pl_then_branch', { branch: p.branch })}
                />
              ) : (
                <p className="text-sm text-pretty [overflow-wrap:anywhere]">
                  {whyBranch(t, p.left, p.branch) ?? t('pl_branch_gone', { branch: p.branch })}
                </p>
              )}
            </div>
          ) : null}
          <Ended sending={sending} working={t('pl_cleaning')} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t(p && !sending.busy ? 'cancel' : 'ai_img_view_close')}
            </Button>
            {p ? (
              <Button
                type="button"
                disabled={sending.busy || plan.isFetching}
                onClick={() => sending.send(`${url}/clean`, asked)}
              >
                <Broom />
                {/* with nothing to do, it only leaves the card */}
                {t(asked.branch || asked.project ? 'pl_clean' : 'pl_clean_none')}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/*
 * "Help me write this" (BRIEF §6, DECISIONS.md D65–D69): shown only when Claude Code or the Codex
 * CLI is installed and signed in here. The request runs on a copy of the project; what it changed
 * comes back as a diff, file by file, and only the files ticked (and allowed) reach the project.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@frescokit/ui/button';
import { Label } from '@frescokit/ui/label';
import { Loader } from '@frescokit/ui/loader';
import { Checkbox } from '@frescokit/ui/motion/checkbox';
import { Badge } from '@frescokit/ui/reui/badge';
import { Segmented } from '@frescokit/ui/segmented';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@frescokit/ui/sheet';
import { Textarea } from '@frescokit/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@frescokit/ui/tooltip';
import MatrixOrb from '@frescokit/ui/rare/matrix-orb';
import { FRESCOKIT_ACCENT } from '@frescokit/ui/theme/brand';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { JobLog, useJob } from '@/jobs';
import { DiffView } from '@/workspace/DiffView';

type Cli = { name: 'claude' | 'codex'; label: string; version: string; signedIn: boolean; method: string | null };
type Change = { path: string; kind: 'added' | 'changed' | 'deleted'; allowed: boolean; reason?: string; diff: string };

/** The run's id, from its first activity line (`run <id>`), for Stop. */
export const runOf = (lines: string[]) => lines.find((l) => l.startsWith('run '))?.slice(4) ?? null;

export function AiHelper({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const clis = useQuery({ queryKey: ['ai'], queryFn: () => api<Cli[]>('/api/ai'), staleTime: 60_000 });
  const ready = (clis.data ?? []).filter((c) => c.signedIn);
  const [open, setOpen] = useState(false);
  const [wake, setWake] = useState(false);
  if (!ready.length) return null;
  return (
    <>
      {/* Rare UI's matrix orb (D101) instead of a sparkle and a label: it wakes when pointed at */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={t('ai_help')}
            onClick={() => setOpen(true)}
            onPointerEnter={() => setWake(true)}
            onPointerLeave={() => setWake(false)}
            onFocus={() => setWake(true)}
            onBlur={() => setWake(false)}
            className="-my-1 grid size-9 place-items-center rounded-full outline-none transition-colors duration-100 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MatrixOrb
              size={30}
              dots={13}
              color={FRESCOKIT_ACCENT}
              state={wake || open ? 'thinking' : 'idle'}
              showLabel={false}
            />
          </button>
        </TooltipTrigger>
        <TooltipContent>{t('ai_help_hint')}</TooltipContent>
      </Tooltip>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-[40rem] max-w-full overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{t('ai_help')}</SheetTitle>
            <SheetDescription>{t('ai_lead')}</SheetDescription>
          </SheetHeader>
          {open ? <Session projectId={projectId} clis={ready} onClose={() => setOpen(false)} /> : null}
        </SheetContent>
      </Sheet>
    </>
  );
}

function Session({ projectId, clis, onClose }: { projectId: string; clis: Cli[]; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [cli, setCli] = useState(clis[0]!.name);
  const [prompt, setPrompt] = useState('');
  const [result, setResult] = useState<{ run: string; changes: Change[] } | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState<string | null>(null);
  const job = useJob((e) => {
    if (e.type === 'failed') return toast.error(t(errorKey(new PlatformError(0, e.error))));
    const r = e.result as { run: string; changes: Change[] };
    setResult(r);
    setChosen(new Set(r.changes.filter((c) => c.allowed).map((c) => c.path)));
    // the first file that can be applied, else the first one
    setShown((r.changes.find((c) => c.allowed) ?? r.changes[0])?.path ?? null);
  });
  const current = clis.find((c) => c.name === cli)!;

  const start = () =>
    void api<{ job: string }>(`/api/projects/${projectId}/ai`, { body: { cli, prompt } })
      .then((r) => job.follow(r.job))
      .catch((e) => toast.error(t(errorKey(e))));
  const stop = () => {
    const run = runOf(job.lines);
    if (run) void api(`/api/projects/${projectId}/ai/${run}/cancel`, { body: {} });
  };
  const discard = () => {
    if (result) void api(`/api/projects/${projectId}/ai/${result.run}`, { method: 'DELETE' });
    setResult(null);
  };
  const apply = () =>
    void api<{ applied: string[] }>(`/api/projects/${projectId}/ai/${result!.run}/apply`, {
      body: { files: [...chosen] },
    })
      .then((r) => {
        toast.success(t('ai_applied', { n: r.applied.length }));
        void qc.invalidateQueries({ queryKey: ['files', projectId] });
        void qc.invalidateQueries({ queryKey: ['file', projectId] });
        void qc.invalidateQueries({ queryKey: ['project', projectId] });
        void qc.invalidateQueries({ queryKey: ['modules', projectId] });
        onClose();
      })
      .catch((e) => toast.error(t(errorKey(e))));

  if (job.running)
    return (
      <div className="grid gap-3" aria-live="polite">
        <div className="flex items-center gap-2">
          <Loader />
          <p className="flex-1 text-sm">{t('ai_working', { cli: current.label })}</p>
          <Button variant="outline" size="sm" onClick={stop} disabled={!runOf(job.lines)}>
            {t('ai_stop')}
          </Button>
        </div>
        <JobLog lines={job.lines.filter((l) => !l.startsWith('run '))} />
      </div>
    );

  if (result) {
    const diff = result.changes.find((c) => c.path === shown)?.diff ?? '';
    return (
      <div className="grid gap-4">
        <div>
          <h3 className="font-medium">{t('ai_review')}</h3>
          <p className="text-xs text-muted-foreground">
            {result.changes.length ? t('ai_review_lead') : t('ai_no_changes')}
          </p>
        </div>
        <ul className="grid gap-2">
          {result.changes.map((c) => (
            <li key={c.path} className="grid gap-1 rounded-md border p-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={chosen.has(c.path)}
                  disabled={!c.allowed}
                  aria-label={c.path}
                  onCheckedChange={(on) =>
                    setChosen((s) => {
                      const n = new Set(s);
                      if (on) n.add(c.path);
                      else n.delete(c.path);
                      return n;
                    })
                  }
                />
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-start text-sm hover:underline"
                  dir="ltr"
                  aria-pressed={shown === c.path}
                  onClick={() => setShown(c.path)}
                >
                  {c.path}
                </button>
                <Badge variant={c.allowed ? 'outline' : 'warning-light'}>{t(`ai_kind_${c.kind}` as MessageKey)}</Badge>
              </div>
              {c.reason ? (
                <p className="text-xs text-muted-foreground">{t(`ai_reason_${c.reason}` as MessageKey)}</p>
              ) : null}
            </li>
          ))}
        </ul>
        {diff ? <DiffView diff={diff} /> : null}
        <div className="flex gap-2">
          <Button onClick={apply} disabled={!chosen.size}>
            {t('ai_apply', { n: chosen.size })}
          </Button>
          <Button variant="outline" onClick={discard}>
            {t('ai_discard')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start();
      }}
    >
      {clis.length > 1 ? (
        <Segmented
          label={t('ai_with')}
          value={cli}
          onChange={(v) => setCli(v)}
          options={clis.map((c) => ({ value: c.name, label: c.label }))}
        />
      ) : null}
      <p className="text-xs text-muted-foreground">
        {current.label} {current.version}
        {current.method ? ` · ${t('ai_signed_in', { method: current.method })}` : ''}
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor="ai-prompt">{t('ai_prompt')}</Label>
        <Textarea
          id="ai-prompt"
          rows={5}
          maxLength={4000}
          placeholder={t('ai_placeholder')}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </div>
      <Button type="submit" disabled={!prompt.trim()}>
        {t('ai_start')}
      </Button>
      {job.lines.length ? <JobLog lines={job.lines.filter((l) => !l.startsWith('run '))} /> : null}
    </form>
  );
}

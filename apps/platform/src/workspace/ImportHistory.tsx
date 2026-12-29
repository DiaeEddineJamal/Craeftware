/*
 * Bringing a project's earlier AI work into Forge (DECISIONS.md D127): the Claude Code and Codex
 * sessions started in its folder on this computer, its instruction files, its own skills, and a plain
 * line for what cannot be read (Cursor, Windsurf, claude.ai, ChatGPT). Offered after a folder is added
 * as a project, and from the memory of its activity. Nothing leaves the computer except the optional summary.
 */
import { ClockCounterClockwise, Info } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { Spinner } from '@craeftware/ui/loader';
import { Badge } from '@craeftware/ui/reui/badge';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { useJob } from '@/jobs';
import type { CliName } from './Choices';
import { ProviderIcon } from './ProviderIcons';

export type ImportScan = {
  sessions: {
    cli: CliName;
    id: string;
    title: string;
    at: string;
    size: number;
    worktree: boolean;
    /** Held in the CLI's desktop app (D181). */
    desktop?: boolean;
    readable: boolean;
    imported: boolean;
  }[];
  instructions: { file: string; size: number; readBy: CliName[]; suggested: boolean }[];
  room: number;
  skills: Record<CliName, { name: string; description: string }[]>;
  other: { cursor: boolean; windsurf: boolean };
};
type ImportResult = {
  conversations: number;
  skipped: number;
  failed: number;
  instructions: number;
  notes: number;
  unsummarized: CliName[];
};

export const scanImport = (projectId: string) => api<ImportScan>(`/api/projects/${projectId}/atelier/import`);
/** Whether a scan found anything to bring in or show. */
export const foundAnything = (s: ImportScan) =>
  s.sessions.length > 0 || s.instructions.length > 0 || s.skills.claude.length > 0 || s.skills.codex.length > 0;

const CLI_LABEL: Record<CliName, string> = { claude: 'Claude Code', codex: 'Codex' };
/** Sessions ticked at first: the last 90 days, 50 at most (D127, question 2). */
const RECENT = 90 * 24 * 3600 * 1000;
const MAX_PICK = 50;
const key = (s: { cli: CliName; id: string }) => `${s.cli}:${s.id}`;

/** The import step's content, inside a dialog: the groups, then Bring in and Skip. */
export function ImportStep({
  projectId,
  scan: given,
  onDone,
}: {
  projectId: string;
  /** A scan already made (after adding a project); otherwise the step scans by itself. */
  scan?: ImportScan;
  onDone(): void;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['ai-import', projectId],
    queryFn: () => scanImport(projectId),
    enabled: !given,
    staleTime: 0,
  });
  const scan = given ?? query.data;
  const box = useRef<HTMLDivElement>(null);
  // focus goes to the step's title when it appears (no motion)
  const ready = !!scan;
  useEffect(() => box.current?.querySelector<HTMLElement>('h2')?.focus(), [ready]);

  const [sessions, setSessions] = useState<Set<string> | null>(null);
  const [files, setFiles] = useState<Set<string> | null>(null);
  const [summary, setSummary] = useState(false);
  // when the step opened: sessions of the last 90 days from then are ticked
  const [now] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  // the first choices, once the scan is in
  const initial = useMemo(() => {
    if (!scan) return null;
    const picks = scan.sessions
      .filter((s) => s.readable && !s.imported && now - new Date(s.at).getTime() < RECENT)
      .slice(0, MAX_PICK)
      .map(key);
    let left = scan.room;
    const ticked: string[] = [];
    for (const f of scan.instructions)
      if (f.suggested && f.size <= left) {
        ticked.push(f.file);
        left -= f.size;
      }
    return { sessions: new Set(picks), files: new Set(ticked) };
  }, [scan, now]);
  const picked = sessions ?? initial?.sessions ?? new Set<string>();
  const chosen = files ?? initial?.files ?? new Set<string>();

  const job = useJob((e) => {
    setBusy(false);
    void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
    void qc.invalidateQueries({ queryKey: ['atelier-context', projectId] });
    void qc.invalidateQueries({ queryKey: ['ai-import', projectId] });
    if (e.type === 'failed') return toast.error(t(errorKey(new PlatformError(0, e.error))));
    const r = e.result as ImportResult;
    // what really came in: new conversations, ones already there, instructions, memory notes
    const parts = [
      r.conversations ? t('ai_import_part_new', { n: r.conversations }) : '',
      r.skipped ? t('ai_import_part_skipped', { n: r.skipped }) : '',
      r.instructions ? t('ai_import_part_instructions', { n: r.instructions }) : '',
      r.notes ? t('ai_import_part_notes', { n: r.notes }) : '',
      r.failed ? t('ai_import_part_failed', { n: r.failed }) : '',
    ].filter(Boolean);
    const say = parts.length ? parts.join(' · ') : t('ai_import_part_nothing');
    if (r.failed && !r.conversations && !r.instructions) toast.error(say);
    else toast.success(say);
    for (const cli of r.unsummarized ?? []) toast.error(t('ai_import_summary_failed', { cli: CLI_LABEL[cli] }));
    onDone();
  });

  if (!scan)
    return (
      <div ref={box} className="contents">
        <DialogHeader>
          <DialogTitle tabIndex={-1} className="outline-none">
            {t('ai_import_title')}
          </DialogTitle>
          <DialogDescription>{query.error ? t(errorKey(query.error)) : t('ai_import_lead')}</DialogDescription>
        </DialogHeader>
        {query.error ? null : (
          <p role="status" className="flex h-8 items-center gap-2 text-sm text-muted-foreground">
            <Spinner size={14} />
            {t('ai_import_scanning')}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onDone}>
            {t('ai_import_close')}
          </Button>
        </DialogFooter>
      </div>
    );

  const used = scan.instructions.filter((f) => chosen.has(f.file)).reduce((a, f) => a + f.size, 0);
  const left = scan.room - used;
  const pickable = scan.sessions.filter((s) => s.readable && !s.imported);
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
  const size = (bytes: number) =>
    new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: bytes >= 1e6 ? 'megabyte' : 'kilobyte',
      unitDisplay: 'short',
      maximumFractionDigits: 1,
    }).format(bytes >= 1e6 ? bytes / 1e6 : Math.max(bytes / 1e3, 0.1));
  const toggle = (set: Set<string>, value: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(value);
    else next.delete(value);
    return next;
  };
  const nothing = !picked.size && !chosen.size;
  const bringIn = () => {
    setBusy(true);
    api<{ job: string }>(`/api/projects/${projectId}/atelier/import`, {
      body: {
        sessions: scan.sessions.filter((s) => picked.has(key(s))).map((s) => ({ cli: s.cli, id: s.id })),
        instructions: scan.instructions.filter((f) => chosen.has(f.file)).map((f) => f.file),
        summary,
      },
    })
      .then((r) => job.follow(r.job))
      .catch((e) => {
        setBusy(false);
        toast.error(t(errorKey(e)));
      });
  };
  const legend = 'text-sm font-medium';
  const lead = 'text-xs text-muted-foreground';

  return (
    <div ref={box} className="contents">
      <DialogHeader>
        <DialogTitle tabIndex={-1} className="flex items-center gap-2 outline-none">
          <ClockCounterClockwise aria-hidden className="size-4 text-muted-foreground" />
          {t('ai_import_title')}
        </DialogTitle>
        <DialogDescription>{foundAnything(scan) ? t('ai_import_lead') : t('ai_import_none')}</DialogDescription>
      </DialogHeader>
      <div className="grid max-h-[55vh] gap-5 overflow-y-auto pe-1">
        {scan.sessions.length ? (
          <fieldset className="grid gap-2" disabled={busy}>
            <div className="flex items-baseline justify-between gap-3">
              <legend className={legend}>{t('ai_import_conversations')}</legend>
              {pickable.length ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    setSessions(picked.size ? new Set() : new Set(pickable.slice(0, MAX_PICK).map((s) => key(s))))
                  }
                >
                  {t(picked.size ? 'ai_import_select_none' : 'ai_import_select_all')}
                </Button>
              ) : null}
            </div>
            <p className={lead}>{t('ai_import_conversations_lead')}</p>
            <ul className="grid gap-1">
              {scan.sessions.map((s) => {
                const k = key(s);
                const off = s.imported || !s.readable;
                return (
                  <li key={k} className="flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-accent/40">
                    <ProviderIcon cli={s.cli} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <Checkbox
                        className="w-full"
                        checked={s.imported || picked.has(k)}
                        disabled={off || (!picked.has(k) && picked.size >= MAX_PICK)}
                        onCheckedChange={(on) => setSessions(toggle(picked, k, on))}
                        // only the title takes its own direction: the box and the line under it follow the page
                        label={<bdi dir="auto">{s.title}</bdi>}
                        description={
                          s.imported
                            ? t('ai_import_already')
                            : !s.readable
                              ? t('ai_import_unreadable_session')
                              : t('ai_import_session_meta', { date: date(s.at), size: size(s.size) })
                        }
                      />
                    </div>
                    {s.desktop ? <Badge variant="outline">{t('ai_import_desktop')}</Badge> : null}
                    {s.worktree ? (
                      <Badge variant="secondary" className="shrink-0">
                        {t('ai_import_worktree')}
                      </Badge>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ) : null}

        {scan.instructions.length ? (
          <fieldset className="grid gap-2" disabled={busy}>
            <legend className={legend}>{t('ai_import_instructions')}</legend>
            <p className={lead}>{t('ai_import_instructions_lead', { n: Math.max(left, 0) })}</p>
            <ul className="grid gap-1">
              {scan.instructions.map((f) => {
                const on = chosen.has(f.file);
                const tooLong = !on && f.size > left;
                return (
                  <li key={f.file} className="px-2 py-1.5">
                    {/* the file's name is the box's label: a path, so it reads left to right in Arabic too */}
                    <Checkbox
                      checked={on}
                      disabled={tooLong}
                      onCheckedChange={(v) => setFiles(toggle(chosen, f.file, v))}
                      label={
                        <bdi dir="ltr" className="font-mono">
                          {f.file}
                        </bdi>
                      }
                      description={[
                        tooLong ? t('ai_import_too_long', { n: f.size }) : t('ai_import_chars', { n: f.size }),
                        ...f.readBy.map((cli) => t('ai_import_reads_it', { cli: CLI_LABEL[cli] })),
                      ].join(' · ')}
                    />
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ) : null}

        {scan.skills.claude.length || scan.skills.codex.length ? (
          <section className="grid gap-2" aria-labelledby="ai-import-skills">
            <h3 id="ai-import-skills" className={legend}>
              {t('ai_import_skills')}
            </h3>
            {(['claude', 'codex'] as const)
              .filter((cli) => scan.skills[cli].length)
              .map((cli) => (
                <div key={cli} className="grid gap-1">
                  <p className={`${lead} flex items-center gap-1.5`}>
                    <ProviderIcon cli={cli} className="size-3.5" />
                    {t('ai_import_skills_lead', { cli: CLI_LABEL[cli] })}
                  </p>
                  <ul className="flex flex-wrap gap-1.5 ps-5">
                    {scan.skills[cli].map((s) => (
                      <li key={s.name} title={s.description}>
                        <Badge variant="outline" className="font-mono" dir="ltr">
                          {s.name}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </section>
        ) : null}

        <section className="grid gap-1.5" aria-labelledby="ai-import-unreadable">
          <h3 id="ai-import-unreadable" className={legend}>
            {t('ai_import_unreadable')}
          </h3>
          {[
            ...(scan.other.cursor ? (['ai_import_cursor'] as const) : []),
            ...(scan.other.windsurf ? (['ai_import_windsurf'] as const) : []),
            'ai_import_online' as const,
          ].map((k) => (
            <p key={k} className={`${lead} flex items-start gap-1.5`}>
              <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              {t(k)}
            </p>
          ))}
        </section>

        {scan.sessions.length ? (
          <Checkbox
            checked={summary}
            disabled={busy || !picked.size}
            onCheckedChange={setSummary}
            label={t('ai_import_summary')}
            description={t('ai_import_summary_lead')}
          />
        ) : null}
      </div>
      {job.running ? (
        <p className="truncate text-xs text-muted-foreground" dir="auto" role="status">
          {job.lines.at(-1) ?? ''}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t(foundAnything(scan) ? 'ai_import_skip' : 'ai_import_close')}
        </Button>
        {foundAnything(scan) ? (
          <Button type="button" disabled={busy || nothing} onClick={bringIn}>
            {busy ? <Spinner size={14} className="text-current" /> : null}
            {t('ai_import_go')}
          </Button>
        ) : null}
      </DialogFooter>
    </div>
  );
}

/** The step in its own dialog: from the memory of its activity, or after a project from scratch. */
export function ImportHistoryDialog({
  projectId,
  scan,
  open,
  onClose,
}: {
  projectId: string;
  scan?: ImportScan;
  open: boolean;
  onClose(): void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        {open ? <ImportStep projectId={projectId} scan={scan} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

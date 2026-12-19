/*
 * "Help me write this" (BRIEF §6, DECISIONS.md D65–D69, D103, D104): shown only when Claude Code or
 * the Codex CLI is installed and signed in here. It has its own page (`/projects/:id/ai`), drawn with
 * Rare UI's AI kit: the prompt box with the model picker (and, for Claude Code, a web search switch),
 * then the run as a thread (the request, its inline status, the pages it looked up, its words as they
 * stream in). The request runs on a copy of the project; what it changed comes back as a diff, file by
 * file, and only the files ticked (and allowed) reach the project.
 */
import { Globe, TerminalWindow } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@frescokit/ui/button';
import { Loader } from '@frescokit/ui/loader';
import { Checkbox } from '@frescokit/ui/motion/checkbox';
import { Crumb, PageHeader } from '@frescokit/ui/page-header';
import { Badge } from '@frescokit/ui/reui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@frescokit/ui/tooltip';
import { AiStatus, type AiStatusState } from '@frescokit/ui/rare/ai-status';
import MatrixOrb from '@frescokit/ui/rare/matrix-orb';
import { ModelPicker } from '@frescokit/ui/rare/model-picker';
import { PromptBox } from '@frescokit/ui/rare/prompt-box';
import { StreamingResponse } from '@frescokit/ui/rare/streaming-response';
import { WebSearch, type WebSource } from '@frescokit/ui/rare/web-search';
import { FRESCOKIT_ACCENT } from '@frescokit/ui/theme/brand';
import { toast } from '@frescokit/ui/toast';
import { cn } from '@frescokit/ui/lib/utils';
import { api, errorKey, PlatformError, type ProjectSummary } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useJob } from '@/jobs';
import { Monogram } from '@/Monogram';
import { DiffView } from '@/workspace/DiffView';

type Cli = { name: 'claude' | 'codex'; label: string; version: string; signedIn: boolean; method: string | null };
type Change = { path: string; kind: 'added' | 'changed' | 'deleted'; allowed: boolean; reason?: string; diff: string };

/** The run's id, from its first activity line (`run <id>`), for Stop. */
export const runOf = (lines: string[]) => lines.find((l) => l.startsWith('run '))?.slice(4) ?? null;

// a tool line from the server's activity: Claude Code's "<Tool> <path|pattern|query|url>", Codex's
// "<kind> <path>" and "$ <command>"; everything else is the AI talking
const TOOL =
  /^(Read|Edit|MultiEdit|Write|Glob|Grep|LS|WebSearch|WebFetch|TodoWrite|Task|NotebookEdit|add|update|delete|edit)(?: (.*))?$/;

export type Activity = {
  /** What the AI said, in order: the streamed answer. */
  text: string;
  /** What it is doing now, from its last tool line. */
  state: 'thinking' | 'researching' | 'analyzing' | 'writing';
  /** The file or address it is on. */
  detail?: string;
  /** Its last web search, and the pages it opened. */
  query?: string;
  pages: string[];
};

/** Reads the activity lines into the thread's parts (D104). */
export function readActivity(lines: string[]): Activity {
  const said: string[] = [];
  const pages: string[] = [];
  let query: string | undefined;
  let state: Activity['state'] = 'thinking';
  let detail: string | undefined;
  for (const line of lines) {
    if (line.startsWith('run ')) continue;
    if (line.startsWith('$ ')) {
      state = 'analyzing';
      detail = line.slice(2);
      continue;
    }
    const tool = TOOL.exec(line);
    if (!tool) {
      said.push(line);
      continue;
    }
    const [, name, arg] = tool as unknown as [string, string, string | undefined];
    detail = arg;
    if (name === 'WebSearch') {
      state = 'researching';
      query = arg;
    } else if (name === 'WebFetch') {
      state = 'researching';
      if (arg && !pages.includes(arg)) pages.push(arg);
    } else if (/^(Read|Glob|Grep|LS)$/.test(name)) state = 'analyzing';
    else state = 'writing';
  }
  return { text: said.join('\n\n'), state, detail, query, pages };
}

const useClis = () => {
  const clis = useQuery({ queryKey: ['ai'], queryFn: () => api<Cli[]>('/api/ai'), staleTime: 60_000 });
  return { ...clis, ready: (clis.data ?? []).filter((c) => c.signedIn) };
};

/** The project header's way in: Rare UI's matrix orb alone (D101, D103, D104), waking when pointed at. */
export function AiButton({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const { ready } = useClis();
  const [wake, setWake] = useState(false);
  if (!ready.length) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          to={`/projects/${projectId}/ai`}
          aria-label={t('ai_help')}
          onPointerEnter={() => setWake(true)}
          onPointerLeave={() => setWake(false)}
          onFocus={() => setWake(true)}
          onBlur={() => setWake(false)}
          // no hover surface: the orb waking is the hover state
          className="-my-2 grid size-11 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* the same 44 px, drawn closer: fewer, bigger dots, so their motion reads (D104) */}
          <MatrixOrb
            size={44}
            dots={11}
            zoom={1.9}
            color={FRESCOKIT_ACCENT}
            state={wake ? 'thinking' : 'idle'}
            showLabel={false}
          />
        </Link>
      </TooltipTrigger>
      <TooltipContent>{t('ai_help_hint')}</TooltipContent>
    </Tooltip>
  );
}

/** The page: write the request, watch the AI work, then review and apply. */
export function AiPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const project = useQuery({
    queryKey: ['project', id],
    queryFn: () => api<ProjectSummary>(`/api/projects/${id}`),
  });
  const clis = useClis();

  if (project.isPending || clis.isPending) return <Loader className="py-24" />;
  if (project.error) return <p className="p-6 text-destructive">{t(errorKey(project.error))}</p>;
  const p = project.data;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        crumbs={
          <>
            <Crumb>
              <Link to="/">{t('clients_title')}</Link>
            </Crumb>
            <Crumb>
              <Link to={`/projects/${p.id}`} className="inline-flex items-center gap-1.5">
                <Monogram name={p.name} />
                {p.name}
              </Link>
            </Crumb>
          </>
        }
        title={t('ai_page_title')}
      />
      {clis.ready.length ? (
        <Session projectId={p.id} clis={clis.ready} />
      ) : (
        <main className="flex-1">
          <p className="m-6 rounded-xl border px-4 py-10 text-center text-muted-foreground">{t('ai_none')}</p>
        </main>
      )}
    </div>
  );
}

/** Seconds in the interface language: "12 s", "1 min 05 s". */
function useElapsed() {
  const { locale } = useI18n();
  return (seconds: number) => {
    const unit = (n: number, u: 'second' | 'minute') =>
      new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(n);
    return seconds < 60
      ? unit(seconds, 'second')
      : `${unit(Math.floor(seconds / 60), 'minute')} ${unit(seconds % 60, 'second')}`;
  };
}

function Session({ projectId, clis }: { projectId: string; clis: Cli[] }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const elapsed = useElapsed();
  const [cli, setCli] = useState(clis[0]!.name);
  const [web, setWeb] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [asked, setAsked] = useState<{ prompt: string; web: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState<{ run: string; changes: Change[] } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState<string | null>(null);
  const job = useJob((e) => {
    if (e.type === 'failed') {
      setFailed(true);
      return toast.error(t(errorKey(new PlatformError(0, e.error))));
    }
    const r = e.result as { run: string; changes: Change[] };
    setResult(r);
    setChosen(new Set(r.changes.filter((c) => c.allowed).map((c) => c.path)));
    // the first file that can be applied, else the first one
    setShown((r.changes.find((c) => c.allowed) ?? r.changes[0])?.path ?? null);
  });
  const canWeb = cli === 'claude';

  const start = (text: string) => {
    const useWeb = web && canWeb;
    setAsked({ prompt: text, web: useWeb });
    setFailed(false);
    setResult(null);
    setReviewing(false);
    void api<{ job: string }>(`/api/projects/${projectId}/ai`, { body: { cli, prompt: text, web: useWeb } })
      .then((r) => job.follow(r.job))
      .catch((e) => {
        setFailed(true);
        toast.error(t(errorKey(e)));
      });
  };
  const stop = () => {
    const run = runOf(job.lines);
    if (run) void api(`/api/projects/${projectId}/ai/${run}/cancel`, { body: {} });
  };
  const discard = () => {
    if (result) void api(`/api/projects/${projectId}/ai/${result.run}`, { method: 'DELETE' });
    setResult(null);
    setReviewing(false);
    setAsked(null);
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
        // back to the project, on its code
        navigate(`/projects/${projectId}?tab=code`);
      })
      .catch((e) => toast.error(t(errorKey(e))));

  // review: the files on one side, the chosen file's diff on the other
  if (result && reviewing) {
    const diff = result.changes.find((c) => c.path === shown)?.diff ?? '';
    return (
      <main className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b px-6 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">{t('ai_review')}</h2>
            <p className="text-sm text-muted-foreground">{t('ai_review_lead')}</p>
          </div>
          <Button variant="outline" onClick={discard}>
            {t('ai_discard')}
          </Button>
          <Button onClick={apply} disabled={!chosen.size}>
            {t('ai_apply', { n: chosen.size })}
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <ul className="grid shrink-0 content-start gap-1 border-b p-3 md:w-80 md:overflow-y-auto md:border-e md:border-b-0">
            {result.changes.map((c) => (
              <li key={c.path} className={cn('grid gap-1 rounded-lg px-2 py-2', shown === c.path && 'bg-accent')}>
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
                    className="min-w-0 flex-1 truncate text-start font-mono text-xs hover:underline"
                    dir="ltr"
                    aria-pressed={shown === c.path}
                    onClick={() => setShown(c.path)}
                  >
                    {c.path}
                  </button>
                  <Badge variant={c.allowed ? 'outline' : 'warning-light'}>
                    {t(`ai_kind_${c.kind}` as MessageKey)}
                  </Badge>
                </div>
                {c.reason ? (
                  <p className="ps-7 text-xs text-muted-foreground">{t(`ai_reason_${c.reason}` as MessageKey)}</p>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="min-w-0 flex-1 overflow-auto p-4">{diff ? <DiffView diff={diff} /> : null}</div>
        </div>
      </main>
    );
  }

  const lines = failed ? job.lines.slice(0, -1) : job.lines;
  const activity = readActivity(lines);
  const status: AiStatusState = job.running ? activity.state : failed ? 'error' : 'done';
  const sources: WebSource[] = activity.pages.map((url) => {
    let title = url;
    try {
      const u = new URL(url);
      title = `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
    } catch {
      /* not a full address: shown as it came */
    }
    return { id: url, title, url };
  });

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-10">
          {!asked ? (
            // before the first request: the orb, and how it works
            <div className="flex flex-col items-center gap-4 pt-8 text-center">
              <MatrixOrb size={96} dots={11} zoom={1.4} color={FRESCOKIT_ACCENT} state="idle" showLabel={false} />
              <div className="grid gap-1.5">
                <h2 className="text-xl font-medium tracking-tight">{t('ai_help')}</h2>
                <p className="max-w-lg text-pretty text-muted-foreground">{t('ai_lead')}</p>
              </div>
            </div>
          ) : (
            <>
              {/* the request, as sent */}
              <p className="ms-auto max-w-[85%] rounded-2xl rounded-ee-md bg-muted px-4 py-2.5 text-[15px] whitespace-pre-wrap">
                {asked.prompt}
              </p>
              <AiStatus
                state={status}
                detail={job.running ? activity.detail : undefined}
                formatTime={elapsed}
                states={{
                  thinking: { label: t('ai_st_thinking') },
                  researching: { label: t('ai_st_researching') },
                  analyzing: { label: t('ai_st_analyzing') },
                  writing: { label: t('ai_st_writing') },
                  done: { label: (time) => (time ? t('ai_st_done', { time }) : t('ai_st_done_short')) },
                  error: { label: (time) => (time ? t('ai_st_error', { time }) : t('ai_st_error_short')) },
                }}
              />
              {asked.web && (activity.query || sources.length) ? (
                <WebSearch
                  sources={sources}
                  query={activity.query}
                  status={job.running && activity.state === 'researching' ? 'searching' : 'done'}
                  labels={{
                    searching: (query) => (query ? t('ai_web_searching', { query }) : t('ai_web_searching_any')),
                    searched: (n) => t('ai_web_searched', { n }),
                    more: (n) => t('ai_web_more', { n }),
                    showLess: t('ai_web_less'),
                  }}
                />
              ) : null}
              {activity.text || job.running ? (
                <StreamingResponse
                  text={activity.text}
                  status={job.running ? 'streaming' : failed ? 'stopped' : 'done'}
                  actions={!job.running && !!activity.text}
                  labels={{
                    copy: t('ai_copy'),
                    copied: t('copied'),
                    copyCode: t('copy_code'),
                    code: t('code_word'),
                    retry: t('ai_retry'),
                    good: t('ai_good'),
                    bad: t('ai_bad'),
                  }}
                  onRetry={failed ? () => start(asked.prompt) : undefined}
                />
              ) : null}
              {result ? (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
                  <p className="min-w-0 flex-1 text-sm">
                    {result.changes.length ? t('ai_changes_ready', { n: result.changes.length }) : t('ai_no_changes')}
                  </p>
                  {result.changes.length ? (
                    <Button size="sm" onClick={() => setReviewing(true)}>
                      {t('ai_review_open')}
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={discard}>
                      {t('ai_discard')}
                    </Button>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* the composer stays at the bottom, as in a chat */}
      <div className="mx-auto w-full max-w-2xl px-6 pb-6">
        <PromptBox
          value={prompt}
          onValueChange={setPrompt}
          onSubmit={(text) => {
            start(text);
          }}
          status={job.running ? 'streaming' : 'idle'}
          onStop={stop}
          disabled={!!result}
          placeholder={t('ai_placeholder')}
          efforts={[{ id: 'send', label: t('ai_start'), color: FRESCOKIT_ACCENT }]}
          labels={{ send: t('ai_start'), sendHold: t('ai_start'), stop: t('ai_stop') }}
          inputProps={{ 'aria-label': t('ai_prompt'), autoFocus: true, maxLength: 4000 }}
          actions={
            <>
              <ModelPicker
                models={clis.map((c) => ({
                  id: c.name,
                  name: c.label,
                  // both are command-line tools; the name says which
                  icon: <TerminalWindow className="size-4 text-muted-foreground" />,
                  description: [c.version, c.method ? t('ai_signed_in', { method: c.method }) : '']
                    .filter(Boolean)
                    .join(' · '),
                }))}
                value={cli}
                onChange={(v) => setCli(v as Cli['name'])}
                searchable={false}
                labels={{
                  trigger: (name) => t('ai_model', { name }),
                  search: t('ai_model_search'),
                  list: t('ai_models'),
                  none: t('ai_model_none'),
                  speed: t('ai_speed'),
                  intelligence: t('ai_intelligence'),
                  meter: (value, total) => t('ai_meter', { value, total }),
                }}
              />
              {canWeb ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-pressed={web}
                      onClick={() => setWeb((w) => !w)}
                      className={cn(
                        'flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                        web
                          ? 'bg-primary/12 text-primary'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      <Globe className="size-4" />
                      {t('ai_web')}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{t('ai_web_hint')}</TooltipContent>
                </Tooltip>
              ) : null}
            </>
          }
        />
      </div>
    </main>
  );
}

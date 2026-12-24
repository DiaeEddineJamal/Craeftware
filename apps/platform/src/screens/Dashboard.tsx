/*
 * The home dashboard (BRIEF §4.1): a card per client with its stacks, package versions, the state of
 * its core and its health. Only what is real (DECISIONS.md D47): "last deploy" waits for the DevOps
 * hand-off (phase 9).
 */
import { ArrowCircleUp, DotsThree, FolderOpen, FolderPlus, Globe, Plus, SquaresFour } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { DistortionWave } from 'distortion-waves';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button, buttonClass } from '@frescokit/ui/button';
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
} from '@frescokit/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@frescokit/ui/dropdown-menu';
import { Input } from '@frescokit/ui/input';
import { Badge } from '@frescokit/ui/reui/badge';
import { Label } from '@frescokit/ui/label';
import { EmptyState, Skeleton } from '@frescokit/ui/empty-state';
import { PageHeader } from '@frescokit/ui/page-header';
import { Segmented } from '@frescokit/ui/segmented';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey, PlatformError, projectHome, upload, useProjects, type ProjectSummary } from '@/api';
import { useJob } from '@/jobs';
import { browseFolder } from '@/desktop';
import { Spinner } from '@frescokit/ui/loader';
import { AttachmentUpload, type AttachmentUploadItem } from '@frescokit/ui/motion/attachment-upload';
import { CoreSeal, StatusDot } from '@/CoreSeal';
import { Monogram, pigmentOf } from '@/Monogram';
import { Folder } from '@frescokit/ui/rare/folder';
import { relativeTime, shortName } from '@/format';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { foundAnything, ImportStep, scanImport, type ImportScan } from '@/workspace/ImportHistory';

type View = 'cards' | 'list';

/**
 * Entering a project (BRIEF §4.5, D96): a pointer click on a project runs libraries.dev's distortion
 * wave from it, in terracotta, into the workspace's outline, then opens the project. From the keyboard
 * it opens at once (BRIEF §4.3); under reduced motion the wave is a crossfade.
 */
const EnterCtx = createContext<(id: string, from: HTMLElement, to: string) => void>(() => {});

function ProjectLink({
  id,
  to,
  className,
  onOpen,
  children,
}: {
  id: string;
  /** Where it opens (D126): Forge for a project from scratch, the workspace otherwise. */
  to: string;
  className?: string;
  onOpen?(): void;
  children: ReactNode;
}) {
  const enter = useContext(EnterCtx);
  return (
    <Link
      to={to}
      className={className}
      onClick={(e) => {
        const plain = e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
        // detail 0: activated from the keyboard, which is never animated
        if (!plain || e.detail === 0) return;
        e.preventDefault();
        onOpen?.();
        enter(id, (e.currentTarget.closest('article, li') as HTMLElement | null) ?? e.currentTarget, to);
      }}
    >
      {children}
    </Link>
  );
}

/** What the wave reveals: the workspace's outline, while its data loads. */
function WorkspaceOutline() {
  return (
    <div className="flex h-full min-h-[28rem] flex-col gap-4 bg-background p-1" aria-hidden>
      <div className="flex gap-3">
        <Skeleton className="h-6 w-16" />
        <Skeleton className="h-6 w-16" />
        <Skeleton className="h-6 w-12" />
        <Skeleton className="h-6 w-20" />
      </div>
      <div className="grid flex-1 grid-cols-5 gap-3">
        {Array.from({ length: 10 }, (_, i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
    </div>
  );
}

export function Dashboard() {
  const { t } = useI18n();
  const projects = useProjects();
  // the onboarding's "Add an existing project" (D114) lands here with the dialog open
  const location = useLocation();
  const [adding, setAdding] = useState(() => !!(location.state as { add?: boolean } | null)?.add);
  const [view, setViewState] = useState<View>(() => (localStorage.getItem('fk-platform-view') as View) || 'cards');
  const setView = (v: View) => {
    localStorage.setItem('fk-platform-view', v);
    setViewState(v);
  };
  const count = projects.data?.length ?? 0;
  const navigate = useNavigate();
  const [entering, setEntering] = useState<{ id: string; from: HTMLElement; to: string } | null>(null);
  // the project opens when the wave ends, or after a second at most (a background tab can stall it)
  const opened = useRef(false);
  const open = useCallback(
    (to: string) => {
      if (opened.current) return;
      opened.current = true;
      navigate(to);
    },
    [navigate],
  );
  const enter = useCallback(
    (id: string, from: HTMLElement, to: string) => {
      setEntering({ id, from, to });
      setTimeout(() => open(to), 1000);
    },
    [open],
  );

  return (
    <>
      <PageHeader
        title={t('clients_title')}
        meta={count ? t('clients_count', { n: count }) : null}
        actions={
          <>
            {count ? (
              <Segmented
                label={t('view')}
                value={view}
                onChange={setView}
                options={[
                  { value: 'cards', label: t('view_cards') },
                  { value: 'list', label: t('view_list') },
                ]}
              />
            ) : null}
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              <FolderPlus />
              {t('add_project')}
            </Button>
            <Button asChild size="sm">
              <Link to="/new">
                <Plus />
                {t('nav_new_client')}
              </Link>
            </Button>
          </>
        }
      />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-6">
        {projects.isPending ? (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-hidden>
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex h-44 flex-col gap-3 rounded-xl border bg-card p-4">
                <div className="flex items-center gap-3">
                  <Skeleton className="size-8 rounded-lg" />
                  <div className="flex flex-1 flex-col gap-1.5">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3 w-40" />
                  </div>
                </div>
                <Skeleton className="mt-2 h-3 w-36" />
                <Skeleton className="h-3 w-48" />
                <Skeleton className="mt-auto h-3 w-24" />
              </li>
            ))}
          </ul>
        ) : projects.error ? (
          <p className="text-destructive">{t(errorKey(projects.error))}</p>
        ) : !projects.data.length ? (
          <EmptyState
            icon={<SquaresFour />}
            title={t('clients_empty_title')}
            description={t('clients_empty')}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild size="sm">
                  <Link to="/new">
                    <Plus />
                    {t('nav_new_client')}
                  </Link>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                  <FolderPlus />
                  {t('add_project')}
                </Button>
              </div>
            }
          />
        ) : (
          <EnterCtx.Provider value={enter}>
            <DistortionWave
              revealed={!!entering}
              source={entering?.from}
              type="center"
              // the wave takes the colour of the folder that was opened (D100)
              palette={pigmentOf(projects.data?.find((x) => x.id === entering?.id)?.name ?? '')}
              revealedContent={<WorkspaceOutline />}
              onFinish={(shown) => shown && entering && open(entering.to)}
              className="rounded-xl"
            >
              {view === 'list' ? (
                <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                  {projects.data.map((p) => (
                    <li key={p.id}>
                      <ProjectRow project={p} />
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {projects.data.map((p) => (
                    <li key={p.id}>
                      <ProjectCard project={p} />
                    </li>
                  ))}
                </ul>
              )}
            </DistortionWave>
          </EnterCtx.Provider>
        )}
        <AddProject open={adding} onClose={() => setAdding(false)} />
      </main>
    </>
  );
}

/** The list view (Vercel's, for many projects): one row a project, its state at a glance. */
function ProjectRow({ project: p }: { project: ProjectSummary }) {
  const { t, locale } = useI18n();
  const health = !p.health ? 'none' : p.health.ok ? 'up' : 'down';
  // a project from scratch has no health, versions or upgrades: its git line only (D126)
  const scratch = p.kind === 'scratch';
  return (
    <div className="flex h-14 items-center gap-3 px-4 transition-colors duration-100 hover:bg-accent/50">
      <Monogram name={p.name} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {p.found ? (
            <ProjectLink id={p.id} to={projectHome(p)} className="truncate text-sm font-medium hover:underline">
              {p.name}
            </ProjectLink>
          ) : (
            <span className="truncate text-sm font-medium">{p.name}</span>
          )}
          {scratch ? (
            <ScratchLabel />
          ) : p.found ? (
            <CoreSeal intact={p.core.intact} problems={p.core.problems.length} />
          ) : null}
        </div>
        <p className="truncate font-mono text-[11px] text-foreground-subtle" dir="ltr">
          {p.path}
        </p>
      </div>
      {p.found && scratch ? (
        <span className="hidden w-36 truncate text-xs text-muted-foreground lg:block">
          {p.git?.lastCommit
            ? relativeTime(p.git.lastCommit.date, locale)
            : t(p.git ? 'no_commit' : p.gitSlow ? 'git_slow' : 'no_git')}
        </span>
      ) : p.found ? (
        <>
          <span className="hidden w-40 items-center gap-2 text-xs text-muted-foreground md:flex">
            <StatusDot state={health} />
            <span className="truncate">
              {!p.health ? t('health_none') : p.health.ok ? t('health_up') : t('health_down')}
            </span>
          </span>
          <span className="hidden w-36 truncate text-xs text-muted-foreground lg:block">
            {p.git?.lastCommit
              ? relativeTime(p.git.lastCommit.date, locale)
              : t(!p.git && p.gitSlow ? 'git_slow' : 'no_commit')}
          </span>
          <span className="w-32 text-end text-xs">
            {p.install ? (
              <InstallLink project={p} />
            ) : p.upgrade.available ? (
              <Link to={`/projects/${p.id}?tab=upgrades`} className="font-medium text-primary-ink hover:underline">
                {t('upgrade_available')}
              </Link>
            ) : (
              <span className="text-foreground-subtle">{t('up_to_date')}</span>
            )}
          </span>
        </>
      ) : (
        <span className="text-xs text-destructive">{t('project_missing_short')}</span>
      )}
    </div>
  );
}

function ProjectCard({ project: p }: { project: ProjectSummary }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<'url' | 'remove' | null>(null);
  const stack = (s: string) =>
    s === 'express'
      ? t('stack_express')
      : s === 'nest'
        ? 'Nest'
        : s === 'spring'
          ? 'Spring Boot'
          : s === 'by-hand'
            ? t('stack_by_hand')
            : s;

  const health = !p.health ? 'none' : p.health.ok ? 'up' : 'down';
  const scratch = p.kind === 'scratch';
  const [hovered, setHovered] = useState(false);
  const [opening, setOpening] = useState(false);

  return (
    <article
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      className="relative flex h-full flex-col rounded-xl border bg-card transition-colors duration-100 hover:border-border-strong"
    >
      {/* Rare UI's folder in the project's own colour (D100): its papers lift on hover, fan out on open.
          The papers are clipped to the picture, or they would rise out of the wave's reach and stay behind.
          That clip must have square corners: with rounded ones the browser leaves out the flap's blur */}
      <div className="rounded-t-[calc(var(--radius)+3px)] border-b bg-background-subtle">
        <div className="flex h-52 items-center justify-center overflow-hidden">
          <Folder
            color={pigmentOf(p.name)}
            size="sm"
            hovered={hovered}
            open={opening}
            className="h-auto w-auto translate-y-2"
          />
        </div>
      </div>
      <header className="flex items-start gap-3 px-4 pt-4">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-[0.9375rem] font-medium">
              {p.found ? (
                <ProjectLink
                  id={p.id}
                  to={projectHome(p)}
                  onOpen={() => setOpening(true)}
                  className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
                >
                  {p.name}
                </ProjectLink>
              ) : (
                p.name
              )}
            </h2>
            {scratch ? (
              <ScratchLabel />
            ) : p.found ? (
              <CoreSeal intact={p.core.intact} problems={p.core.problems.length} />
            ) : null}
          </div>
          <p className="truncate font-mono text-xs text-foreground-subtle" dir="ltr" title={p.path}>
            {p.path}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger>
            <button
              type="button"
              aria-label={t('project_actions', { name: p.name })}
              className={buttonClass('ghost', 'icon-sm', 'relative z-10 -me-1.5 -mt-1')}
            >
              <DotsThree className="size-4" weight="bold" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {scratch ? null : (
              <DropdownMenuItem onSelect={() => setEditing('url')}>
                <Globe />
                {t('set_url')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onSelect={() => setEditing('remove')}>
              {t('remove_project')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {!p.found ? (
        <p className="px-4 pb-4 pt-3 text-sm text-destructive">{t('project_missing', { path: p.path })}</p>
      ) : scratch ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-4 pt-4 pb-4 text-xs">
          <dt className="text-foreground-subtle">Git</dt>
          <dd className="truncate text-muted-foreground">
            <GitLine project={p} />
          </dd>
        </dl>
      ) : (
        <>
          <p className="flex items-center gap-2 px-4 pt-4 text-sm">
            <StatusDot state={health} />
            <span className={health === 'none' ? 'text-muted-foreground' : 'text-foreground'}>
              {!p.health
                ? t('health_none')
                : !p.health.ok
                  ? t('health_down')
                  : p.health.version?.app
                    ? t('health_up_version', {
                        app: p.health.version.app,
                        frescokit: p.health.version.frescokit ?? '?',
                      })
                    : t('health_up')}
            </span>
          </p>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-4 pb-4 pt-3 text-xs">
            <dt className="text-foreground-subtle">{t('card_stack')}</dt>
            <dd className="truncate text-muted-foreground">
              {stack(p.stacks.backend)} · {stack(p.stacks.frontend)}
            </dd>
            <dt className="text-foreground-subtle">{t('versions')}</dt>
            <dd className="font-mono text-[11px] leading-4 text-muted-foreground" dir="ltr">
              {Object.entries(p.packages)
                .map(([name, v]) => `${shortName(name)} ${v}`)
                .join(' · ')}
            </dd>
            <dt className="text-foreground-subtle">Git</dt>
            <dd className="truncate text-muted-foreground">
              <GitLine project={p} />
            </dd>
          </dl>
          <footer className="mt-auto flex items-center gap-3 border-t px-4 py-3 text-xs">
            {p.upgrade.available ? (
              <Link
                to={`/projects/${p.id}?tab=upgrades`}
                className="relative z-10 inline-flex items-center gap-1.5 font-medium text-primary-ink hover:underline"
              >
                <ArrowCircleUp aria-hidden className="size-4" />
                {t('upgrade_available')}
              </Link>
            ) : (
              <span className="text-foreground-subtle">{t('up_to_date')}</span>
            )}
            {p.install ? (
              <InstallLink project={p} />
            ) : !p.installed ? (
              <span className="text-warning">{t('not_installed')}</span>
            ) : null}
            <span className="ms-auto truncate text-foreground-subtle">{t('last_deploy')}</span>
          </footer>
        </>
      )}
      <ProductionUrl project={p} open={editing === 'url'} onClose={() => setEditing(null)} />
      <RemoveProject project={p} open={editing === 'remove'} onClose={() => setEditing(null)} />
    </article>
  );
}

/** A project only Sinopis works on (D126, D178), made from scratch or imported, in place of the core's seal. */
function ScratchLabel() {
  const { t } = useI18n();
  return (
    <Badge variant="outline" className="shrink-0">
      {t('ai_page_title')}
    </Badge>
  );
}

/** To the project's page, where its install is shown, stopped or tried again. */
function InstallLink({ project: p }: { project: ProjectSummary }) {
  const { t } = useI18n();
  return (
    <Link
      to={`/projects/${p.id}`}
      className="relative z-10 rounded-sm font-medium text-warning outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {t(p.install === 'creating' || p.install === 'running' ? 'install_short_running' : 'install_short_again')}
    </Link>
  );
}

function GitLine({ project: { git, gitSlow } }: { project: ProjectSummary }) {
  const { t, locale } = useI18n();
  if (!git) return <>{t(gitSlow ? 'git_slow' : 'no_git')}</>;
  return (
    <>
      {`${git.lastCommit ? t('last_commit', { when: relativeTime(git.lastCommit.date, locale) }) : t('no_commit')} · ${
        git.changes ? t('changes', { n: git.changes }) : t('no_changes')
      }`}
    </>
  );
}

function AddProject({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [path, setPath] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const navigate = useNavigate();
  // after a folder is added: its earlier AI work, offered when some is found (D127)
  const [importing, setImporting] = useState<{ id: string; scan: ImportScan; then?: string } | null>(null);
  // the scan under way, if any: closing the dialog meanwhile drops it (its result is then ignored)
  const scanning = useRef<{ then?: string } | null>(null);
  const offerImport = (id: string, then?: string) => {
    const mine = { then };
    scanning.current = mine;
    const settle = (scan?: ImportScan) => {
      if (scanning.current !== mine) return;
      scanning.current = null;
      if (scan && foundAnything(scan)) setImporting({ id, scan, then });
      else finish(then);
    };
    return scanImport(id).then(settle, () => settle());
  };
  const finish = (then?: string) => {
    setImporting(null);
    onClose();
    if (then) navigate(then);
  };
  const close = () => {
    const waiting = scanning.current;
    scanning.current = null;
    // a project from scratch still opens when the dialog is closed while its folder is scanned
    if (importing || waiting) finish(importing?.then ?? waiting?.then);
    else onClose();
  };
  // a .zip dropped or browsed (D108): unpacked into the projects folder, then installed, as a job
  const [items, setItems] = useState<AttachmentUploadItem[]>([]);
  const mark = (status: AttachmentUploadItem['status'], error?: string) =>
    setItems((xs) => xs.map((x) => ({ ...x, status, error })));
  const job = useJob((e) => {
    void qc.invalidateQueries({ queryKey: ['projects'] });
    if (e.type === 'done') {
      mark('complete');
      const r = e.result as Pick<ProjectSummary, 'id' | 'kind'>;
      onClose();
      setItems([]);
      navigate(projectHome(r));
    } else mark('failed', t('upload_failed'));
  });
  const send = (file: File) => {
    mark('uploading');
    upload<{ job: string }>(`/api/projects/upload?name=${encodeURIComponent(file.name)}`, file)
      .then((r) => job.follow(r.job))
      .catch((e) => mark('failed', t(errorKey(e))));
  };
  // a GitHub link (D182): cloned into the projects folder, as a job that goes on when the window closes
  const isFolder = /^([a-z]:[\\/]|[\\/]|~)/i.test(path.trim());
  const [cloneError, setCloneError] = useState<MessageKey | null>(null);
  const cloning = useJob((e) => {
    void qc.invalidateQueries({ queryKey: ['projects'] });
    if (e.type === 'failed') {
      const key = errorKey(new PlatformError(0, e.error));
      setCloneError(key);
      if (!open) toast.error(t(key));
      return;
    }
    const r = e.result as Pick<ProjectSummary, 'id' | 'kind' | 'name'>;
    toast.success(t(r.kind === 'scratch' ? 'scratch_created' : 'project_added', { name: r.name }));
    setPath('');
    if (open) finish(projectHome(r));
  });
  const clone = useMutation({
    mutationFn: () => api<{ job: string }>('/api/projects/clone', { body: { url: path.trim() } }),
    onSuccess: (r) => cloning.follow(r.job),
    onError: (e) => setCloneError(errorKey(e)),
  });
  const busy = clone.isPending || cloning.running;
  // what git said was wrong, in its words
  const why = cloning.lines.filter((l) => /^(fatal|error):/i.test(l)).slice(-2);
  const add = useMutation({
    mutationFn: () => api<ProjectSummary>('/api/projects', { body: { path } }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['projects'] });
      // one without the template's fingerprint is Sinopis's (D178)
      toast.success(t(p.kind === 'scratch' ? 'scratch_created' : 'project_added', { name: p.name }));
      setPath('');
      void offerImport(p.id, projectHome(p));
    },
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className={importing ? 'sm:max-w-xl' : undefined}>
        {importing ? (
          <ImportStep projectId={importing.id} scan={importing.scan} onDone={() => finish(importing.then)} />
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (busy) return;
              setCloneError(null);
              if (isFolder) add.mutate();
              else clone.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('add_project')}</DialogTitle>
              <DialogDescription>{t('add_project_lead')}</DialogDescription>
            </DialogHeader>
            {/* beUI's attachment upload (D108): a project's .zip, an export of FrescoKit or a plain one */}
            <AttachmentUpload
              accept=".zip,application/zip,application/x-zip-compressed"
              multiple={false}
              maxFiles={1}
              maxFileSize={300 * 1024 * 1024}
              title={t('upload_project')}
              description={t('upload_project_lead')}
              value={items}
              onValueChange={setItems}
              onFilesAdded={(_added, files) => files[0] && send(files[0])}
              onRetry={(item) => item.file && send(item.file)}
              onFilesRejected={(_files, reason) =>
                toast.error(t(reason === 'too-large' ? 'upload_too_large' : 'upload_one'))
              }
              disabled={job.running || busy}
            />
            {job.running ? (
              <p className="truncate font-mono text-xs text-muted-foreground" dir="ltr" role="status">
                {job.lines.at(-1) ?? ''}
              </p>
            ) : null}
            <div className="flex items-center gap-3 text-xs text-foreground-subtle">
              <span className="h-px flex-1 bg-border" />
              {t('or_by_path')}
              <span className="h-px flex-1 bg-border" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="project-path">{t('import_where')}</Label>
              <div className="flex items-start gap-2">
                <Input
                  id="project-path"
                  dir="ltr"
                  className="flex-1"
                  value={path}
                  placeholder="https://github.com/…"
                  spellCheck={false}
                  disabled={busy}
                  onChange={(e) => {
                    setPath(e.target.value);
                    setCloneError(null);
                    add.reset();
                  }}
                  error={cloneError ? t(cloneError) : add.error ? t(errorKey(add.error)) : undefined}
                />
                {/* the system's own folder picker, in the desktop app and in a browser (D111, D114) */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  disabled={browsing || busy}
                  onClick={() => {
                    setBrowsing(true);
                    browseFolder(t('add_project'), path.trim() || undefined)
                      .then((f) => {
                        if (!f) return;
                        setPath(f);
                        setCloneError(null);
                        add.reset();
                      })
                      .catch((e) => toast.error(t(errorKey(e))))
                      .finally(() => setBrowsing(false));
                  }}
                >
                  {browsing ? <Spinner size={14} /> : <FolderOpen />}
                  {t('browse')}
                </Button>
              </div>
            </div>
            {cloneError && why.length ? (
              <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]" dir="ltr">
                {why.join('\n')}
              </p>
            ) : null}
            {busy ? (
              <div role="status" className="grid min-w-0 gap-1 text-sm">
                <span className="flex items-center gap-2">
                  <Spinner size={14} />
                  {t('import_cloning')}
                </span>
                <span className="truncate font-mono text-xs text-muted-foreground" dir="ltr">
                  {cloning.lines.at(-1) ?? ''}
                </span>
              </div>
            ) : null}
            <DialogFooter>
              <Button type="submit" disabled={add.isPending || busy || !path.trim()}>
                {t('import')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ProductionUrl({ project, open, onClose }: { project: ProjectSummary; open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [url, setUrl] = useState(project.health?.url ?? '');
  const save = useMutation({
    mutationFn: () => api(`/api/projects/${project.id}`, { method: 'PATCH', body: { url: url.trim() } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['projects'] });
      onClose();
    },
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('set_url')}</DialogTitle>
            <DialogDescription>{t('set_url_lead')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor={`url-${project.id}`}>{t('url')}</Label>
            <Input
              id={`url-${project.id}`}
              dir="ltr"
              type="url"
              placeholder="https://api.example.ma"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              error={save.error ? t(errorKey(save.error)) : undefined}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveProject({ project, open, onClose }: { project: ProjectSummary; open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('remove_project_title', { name: project.name })}</AlertDialogTitle>
          <AlertDialogDescription>{t('remove_project_text')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() =>
              void api(`/api/projects/${project.id}`, { method: 'DELETE' })
                .then(() => qc.invalidateQueries({ queryKey: ['projects'] }))
                .catch((e) => toast.error(t(errorKey(e))))
            }
          >
            {t('remove_project')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

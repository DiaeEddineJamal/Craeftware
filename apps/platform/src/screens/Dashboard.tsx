/*
 * The home dashboard (BRIEF §4.1): a card per client with its stacks, package versions, the state of
 * its core and its health. Only what is real (DECISIONS.md D47): "last deploy" waits for the DevOps
 * hand-off (phase 9).
 */
import { ArrowCircleUp, DotsThree, FolderPlus, Globe, Plus } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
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
import { Label } from '@frescokit/ui/label';
import { Loader } from '@frescokit/ui/loader';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey, useProjects, type ProjectSummary } from '@/api';
import { CoreSeal, StatusDot } from '@/CoreSeal';
import { relativeTime, shortName } from '@/format';
import { useI18n } from '@/i18n/i18n';

export function Dashboard() {
  const { t } = useI18n();
  const projects = useProjects();
  const [adding, setAdding] = useState(false);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium">{t('clients_title')}</h1>
          <p className="text-sm text-muted-foreground">{t('clients_lead')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setAdding(true)}>
            <FolderPlus />
            {t('add_project')}
          </Button>
          <Button asChild>
            <Link to="/new">
              <Plus />
              {t('nav_new_client')}
            </Link>
          </Button>
        </div>
      </header>
      {projects.isPending ? (
        <Loader className="py-16" />
      ) : projects.error ? (
        <p className="text-destructive">{t(errorKey(projects.error))}</p>
      ) : !projects.data.length ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
          <p className="text-muted-foreground">{t('clients_empty')}</p>
          <Button onClick={() => setAdding(true)}>
            <FolderPlus />
            {t('add_project')}
          </Button>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.data.map((p) => (
            <li key={p.id}>
              <ProjectCard project={p} />
            </li>
          ))}
        </ul>
      )}
      <AddProject open={adding} onClose={() => setAdding(false)} />
    </main>
  );
}

function ProjectCard({ project: p }: { project: ProjectSummary }) {
  const { t, locale } = useI18n();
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

  return (
    <article className="flex h-full flex-col rounded-xl border bg-card">
      <header className="flex items-start gap-3 px-4 pt-4">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-[0.9375rem] font-medium">
              {p.found ? (
                <Link to={`/projects/${p.id}`} className="hover:underline">
                  {p.name}
                </Link>
              ) : (
                p.name
              )}
            </h2>
            {p.found ? <CoreSeal intact={p.core.intact} problems={p.core.problems.length} /> : null}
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
              className={buttonClass('ghost', 'icon-sm', '-me-1.5 -mt-1')}
            >
              <DotsThree className="size-4" weight="bold" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setEditing('url')}>
              <Globe />
              {t('set_url')}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setEditing('remove')}>
              {t('remove_project')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {!p.found ? (
        <p className="px-4 pb-4 pt-3 text-sm text-destructive">{t('project_missing', { path: p.path })}</p>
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
              {!p.git
                ? t('no_git')
                : `${p.git.lastCommit ? t('last_commit', { when: relativeTime(p.git.lastCommit.date, locale) }) : t('no_commit')} · ${
                    p.git.changes ? t('changes', { n: p.git.changes }) : t('no_changes')
                  }`}
            </dd>
          </dl>
          <footer className="mt-auto flex items-center gap-3 border-t px-4 py-3 text-xs">
            {p.upgrade.available ? (
              <Link
                to={`/projects/${p.id}?tab=upgrades`}
                className="inline-flex items-center gap-1.5 font-medium text-primary-ink hover:underline"
              >
                <ArrowCircleUp aria-hidden className="size-4" />
                {t('upgrade_available')}
              </Link>
            ) : (
              <span className="text-foreground-subtle">{t('up_to_date')}</span>
            )}
            {!p.installed ? <span className="text-warning">{t('not_installed')}</span> : null}
            <span className="ms-auto truncate text-foreground-subtle">{t('last_deploy')}</span>
          </footer>
        </>
      )}
      <ProductionUrl project={p} open={editing === 'url'} onClose={() => setEditing(null)} />
      <RemoveProject project={p} open={editing === 'remove'} onClose={() => setEditing(null)} />
    </article>
  );
}

function AddProject({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [path, setPath] = useState('');
  const add = useMutation({
    mutationFn: () => api<ProjectSummary>('/api/projects', { body: { path } }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['projects'] });
      toast.success(t('project_added', { name: p.name }));
      setPath('');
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
            add.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('add_project')}</DialogTitle>
            <DialogDescription>{t('add_project_lead')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="project-path">{t('folder')}</Label>
            <Input
              id="project-path"
              dir="ltr"
              required
              value={path}
              onChange={(e) => setPath(e.target.value)}
              error={add.error ? t(errorKey(add.error)) : undefined}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={add.isPending || !path.trim()}>
              {t('add')}
            </Button>
          </DialogFooter>
        </form>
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

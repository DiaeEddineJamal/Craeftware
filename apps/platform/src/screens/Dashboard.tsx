/*
 * The home dashboard (BRIEF §4.1): a card per client with its stacks, package versions, the state of
 * its core and its health. Only what is real (DECISIONS.md D47): "last deploy" waits for the DevOps
 * hand-off (phase 9).
 */
import {
  ArrowCircleUp,
  CheckCircle,
  DotsThree,
  FolderPlus,
  GitCommit,
  Globe,
  Package,
  Plus,
  WarningCircle,
} from '@phosphor-icons/react';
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
import { Badge } from '@frescokit/ui/reui/badge';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey, useProjects, type ProjectSummary } from '@/api';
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
          <h1 className="text-xl font-semibold">{t('clients_title')}</h1>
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
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-16 text-center">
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

function Line({ ok, icon, children }: { ok?: boolean; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className={`flex items-center gap-2 ${ok === false ? 'text-warning' : 'text-muted-foreground'}`}>
      <span aria-hidden className="[&_svg]:size-4">
        {icon}
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </li>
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

  return (
    <article className="flex h-full flex-col gap-4 rounded-lg border bg-card p-4">
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">
            {p.found ? (
              <Link to={`/projects/${p.id}`} className="hover:underline">
                {p.name}
              </Link>
            ) : (
              p.name
            )}
          </h2>
          <p className="truncate text-xs text-muted-foreground" dir="ltr" title={p.path}>
            {p.path}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger>
            <button
              type="button"
              aria-label={t('project_actions', { name: p.name })}
              className={buttonClass('ghost', 'icon-sm')}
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
        <p className="text-sm text-destructive">{t('project_missing', { path: p.path })}</p>
      ) : (
        <>
          <dl className="flex flex-wrap gap-1.5 text-xs">
            <dt className="sr-only">{t('stack_backend')}</dt>
            <dd>
              <Badge variant="outline">
                {t('stack_backend')}: {stack(p.stacks.backend)}
              </Badge>
            </dd>
            <dt className="sr-only">{t('stack_frontend')}</dt>
            <dd>
              <Badge variant="outline">
                {t('stack_frontend')}: {stack(p.stacks.frontend)}
              </Badge>
            </dd>
          </dl>
          <div>
            <h3 className="sr-only">{t('versions')}</h3>
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" dir="ltr">
              {Object.entries(p.packages).map(([name, v]) => (
                <li key={name} className="flex items-center gap-1">
                  <Package aria-hidden className="size-3.5" />
                  {shortName(name)} {v}
                </li>
              ))}
            </ul>
          </div>
          <ul className="flex flex-col gap-1.5 text-sm">
            <Line ok={p.core.intact} icon={p.core.intact ? <CheckCircle /> : <WarningCircle />}>
              {p.core.intact ? t('core_intact') : t('core_changed', { n: p.core.problems.length })}
            </Line>
            <Line icon={<GitCommit />}>
              {!p.git
                ? t('no_git')
                : `${p.git.lastCommit ? t('last_commit', { when: relativeTime(p.git.lastCommit.date, locale) }) : t('no_commit')} · ${
                    p.git.changes ? t('changes', { n: p.git.changes }) : t('no_changes')
                  }`}
            </Line>
            <Line ok={p.health ? p.health.ok : undefined} icon={<Globe />}>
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
            </Line>
            <Line icon={<ArrowCircleUp />}>{t('last_deploy')}</Line>
          </ul>
          <footer className="mt-auto flex flex-wrap gap-1.5">
            {p.upgrade.available ? (
              <Badge variant="primary-light">{t('upgrade_available')}</Badge>
            ) : (
              <Badge variant="success-light">{t('up_to_date')}</Badge>
            )}
            {!p.installed ? <Badge variant="warning-light">{t('not_installed')}</Badge> : null}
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

/*
 * The Atelier's place in the platform (DECISIONS.md D115): its own entry in the sidebar. Opening it
 * goes back to the last project worked on, or asks which one; a switcher in its breadcrumb changes
 * project. A project's page has one way in, its Atelier button.
 */
import {
  CaretUpDown,
  CircleNotch,
  FolderPlus,
  PaintBrushBroad,
  PencilSimple,
  Plus,
  Trash,
} from '@phosphor-icons/react';
import { useEffect, useRef } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { AISidebar, type SidebarResource } from '@frescokit/ui/agents/ai-sidebar';
import { ResourceMenuAction } from '@frescokit/ui/agents/ai-sidebar/resource-menu-action';
import { toast } from '@frescokit/ui/toast';
import { Link, Navigate, useNavigate } from 'react-router';
import { buttonClass } from '@frescokit/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@frescokit/ui/dropdown-menu';
import { EmptyState } from '@frescokit/ui/empty-state';
import { Loader } from '@frescokit/ui/loader';
import { PageHeader } from '@frescokit/ui/page-header';
import { api, errorKey, useProjects } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { ProviderIcon } from './ProviderIcons';
import type { CliName } from './Choices';
import { Monogram } from '@/Monogram';

const LAST = 'fk-atelier-project';

/** The project worked on last in the Atelier, remembered for next time. */
export const rememberAtelierProject = (id: string) => localStorage.setItem(LAST, id);

/** The project in the Atelier's breadcrumb: its name, and a menu of the others. */
export function ProjectSwitcher({ id, name }: { id: string; name: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const projects = useProjects();
  const others = (projects.data ?? []).filter((p) => p.found);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <button
          type="button"
          title={t('atelier_switch', { name })}
          className="-mx-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Monogram name={name} />
          {name}
          <CaretUpDown aria-hidden className="size-3.5 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {others.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => navigate(`/atelier/${p.id}`)}>
            <Monogram name={p.name} />
            <span className={p.id === id ? 'font-medium' : undefined}>{p.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** /atelier: the last project, or the choice of one. */
export function AtelierHome() {
  const { t } = useI18n();
  const projects = useProjects();
  if (projects.isPending) return <Loader className="py-24" />;
  const found = (projects.data ?? []).filter((p) => p.found);
  const last = localStorage.getItem(LAST);
  if (last && found.some((p) => p.id === last)) return <Navigate to={`/atelier/${last}`} replace />;
  if (found.length === 1) return <Navigate to={`/atelier/${found[0]!.id}`} replace />;
  return (
    <>
      <PageHeader title={t('ai_page_title')} />
      <main className="mx-auto w-full max-w-3xl px-6 py-12">
        {found.length ? (
          <div className="grid gap-6">
            <div className="grid gap-1.5">
              <h2 className="text-xl font-medium tracking-tight">{t('atelier_pick_title')}</h2>
              <p className="text-muted-foreground">{t('atelier_pick_lead')}</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {found.map((p) => (
                <li key={p.id}>
                  <Link
                    to={`/atelier/${p.id}`}
                    className="flex items-center gap-3 rounded-lg border p-4 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <Monogram name={p.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block truncate font-mono text-xs text-muted-foreground" dir="ltr">
                        {p.path}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <EmptyState
            icon={<PaintBrushBroad />}
            title={t('atelier_none_title')}
            description={t('atelier_none_lead')}
            action={
              <Link to="/new" className={buttonClass('default', 'sm')}>
                <FolderPlus />
                {t('nav_new_client')}
              </Link>
            }
          />
        )}
      </main>
    </>
  );
}

type ConvSummary = {
  id: string;
  title: string;
  updatedAt: string;
  imported?: CliName;
  /** Running now, or with changes waiting for review (D130). */
  running?: boolean;
  review?: boolean;
};

/**
 * The Atelier's projects as folders, each with its own conversations inside, as in Claude's desktop
 * app (D116): beUI's AI Sidebar. A project's context (its conversations, instructions and memory) is
 * its own; picking a conversation opens it, picking a folder opens the project.
 */
export function ProjectTree({ projectId, cid, query }: { projectId: string; cid?: string; query: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const projects = useProjects();
  const found = (projects.data ?? []).filter((p) => p.found);
  const convs = useQueries({
    queries: found.map((p) => ({
      queryKey: ['conversations', p.id],
      queryFn: () => api<ConvSummary[]>(`/api/projects/${p.id}/conversations`),
      // followed closely while one of them runs (D130), so its mark and its end show without a reload;
      // and now and then otherwise, for a run started in another tab or window
      refetchInterval: (q: { state: { data?: ConvSummary[] } }) =>
        q.state.data?.some((c) => c.running) ? 2000 : 10_000,
    })),
  });
  // a conversation that ends while another one is open says so (D130): several can run at once
  const wasRunning = useRef<Set<string> | null>(null);
  useEffect(() => {
    const now = new Set<string>();
    const ended: { pid: string; c: ConvSummary }[] = [];
    found.forEach((p, i) =>
      (convs[i]?.data ?? []).forEach((c) => {
        const key = `${p.id}:${c.id}`;
        if (c.running) now.add(key);
        else if (wasRunning.current?.has(key) && c.id !== cid) ended.push({ pid: p.id, c });
      }),
    );
    if (convs.every((x) => !x.isPending)) wasRunning.current = now;
    for (const { pid, c } of ended)
      toast.success(
        t(c.review ? 'atelier_conv_done_review' : 'atelier_conv_done', { title: c.title || t('ai_conv_untitled') }),
        {
          action: { label: t('atelier_conv_open'), onClick: () => navigate(`/atelier/${pid}/${c.id}`) },
        },
      );
  });
  const q = query.trim().toLowerCase();
  const items: SidebarResource[] = found.map((p, i) => ({
    id: `p:${p.id}`,
    label: p.name,
    kind: 'project',
    children: (convs[i]?.data ?? [])
      .filter((c) => !q || (c.title || t('ai_conv_untitled')).toLowerCase().includes(q))
      .map((c) => ({ id: `c:${p.id}:${c.id}`, label: c.title || t('ai_conv_untitled'), kind: 'file' as const })),
  }));
  // an imported conversation shows the mark of the CLI it came from (D127)
  const importedFrom = new Map(
    found.flatMap((p, i) =>
      (convs[i]?.data ?? []).filter((c) => c.imported).map((c) => [`c:${p.id}:${c.id}`, c.imported!]),
    ),
  );
  const stateOf = new Map(
    found.flatMap((p, i) =>
      (convs[i]?.data ?? []).map((c) => [`c:${p.id}:${c.id}`, c.running ? 'running' : c.review ? 'review' : null]),
    ),
  );
  const remove = (pid: string, id: string) =>
    void api(`/api/projects/${pid}/conversations/${id}`, { method: 'DELETE' })
      .then(() => {
        void qc.invalidateQueries({ queryKey: ['conversations', pid] });
        if (id === cid) navigate(`/atelier/${pid}`, { replace: true });
      })
      .catch((e) => toast.error(t(errorKey(e))));
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between px-2 pt-1">
        <span className="text-xs text-foreground-subtle">{t('atelier_projects')}</span>
        <Link
          to="/new"
          title={t('nav_new_client')}
          className={buttonClass('ghost', 'icon-sm', 'text-muted-foreground')}
        >
          <FolderPlus />
        </Link>
      </div>
      <AISidebar
        // a new tree when the list or the search changes: the folder of the current project starts open
        key={`${found.length}:${q}`}
        items={items}
        activeId={cid ? `c:${projectId}:${cid}` : `p:${projectId}`}
        defaultExpandedIds={q ? items.map((x) => x.id) : [`p:${projectId}`]}
        ariaLabel={t('atelier_projects')}
        renderIcon={(item) => {
          // running, or changes waiting for review (D130); then the CLI an imported one came from (D127)
          const state = stateOf.get(item.id);
          if (state === 'running')
            return (
              <CircleNotch
                role="img"
                aria-label={t('atelier_conv_running')}
                className="size-4 text-primary motion-safe:animate-spin"
              />
            );
          if (state === 'review')
            return (
              <span role="img" aria-label={t('atelier_conv_review')} className="grid size-4 place-items-center">
                <span className="size-2 rounded-full bg-primary" />
              </span>
            );
          const cli = importedFrom.get(item.id);
          return cli ? <ProviderIcon cli={cli} className="size-4" /> : undefined;
        }}
        onActiveChange={(id) => {
          const [kind, pid, conv] = id.split(':');
          navigate(kind === 'c' ? `/atelier/${pid}/${conv}` : `/atelier/${pid}`);
        }}
        onRename={async (item, label) => {
          const [kind, pid, conv] = item.id.split(':');
          if (kind !== 'c') return;
          await api(`/api/projects/${pid}/conversations/${conv}`, { method: 'PATCH', body: { title: label } });
          void qc.invalidateQueries({ queryKey: ['conversations', pid] });
        }}
        // a + on each project starts a conversation there, without switching first (D116)
        renderActions={(item) => {
          const [kind, pid] = item.id.split(':');
          if (kind !== 'p') return null;
          return (
            <button
              type="button"
              aria-label={t('atelier_new_in', { name: item.label })}
              title={t('atelier_new_in', { name: item.label })}
              onClick={() => {
                rememberAtelierProject(pid!);
                navigate(`/atelier/${pid}`);
              }}
              className="grid size-7 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" />
            </button>
          );
        }}
        renderMenu={(item, controls) => {
          const [kind, pid, conv] = item.id.split(':');
          if (kind !== 'c') return null;
          return (
            <>
              <ResourceMenuAction icon={PencilSimple} onSelect={() => controls.rename()}>
                {t('ai_conv_rename_short')}
              </ResourceMenuAction>
              <ResourceMenuAction
                icon={Trash}
                onSelect={() => {
                  controls.close();
                  remove(pid!, conv!);
                }}
              >
                {t('ai_conv_delete_short')}
              </ResourceMenuAction>
            </>
          );
        }}
        labels={{ label: t('atelier_projects'), rename: t('ai_conv_rename_short') }}
      />
    </div>
  );
}

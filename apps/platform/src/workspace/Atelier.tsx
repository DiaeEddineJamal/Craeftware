/*
 * Sinopis's place in the platform (DECISIONS.md D115, D177): one side of the sidebar's switch. Opening it
 * goes back to the last project worked on, or asks which one; the conversations in the sidebar change
 * project. A project's page has one way in, its Sinopis button.
 */
import {
  Archive,
  BookmarkSimple,
  ChatCircleDots,
  ArrowSquareOut,
  CircleNotch,
  ClockCounterClockwise,
  DotsThree,
  Folder,
  FolderPlus,
  FolderSimplePlus,
  GearSix,
  GitMerge,
  GitPullRequest,
  Hourglass,
  MagnifyingGlass,
  NotePencil,
  IntersectThree,
  PencilSimple,
  Plus,
  Trash,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  AISidebar,
  type AISidebarMessages,
  type SidebarResource,
  type SidebarResourceMove,
} from '@frescokit/ui/agents/ai-sidebar';
import { ResourceMenuAction } from '@frescokit/ui/agents/ai-sidebar/resource-menu-action';
import { cn } from '@frescokit/ui/lib/utils';
import { ancestorIds, moveResource } from '@frescokit/ui/agents/ai-sidebar/tree';
import {
  AnimatedSidebarContent,
  AnimatedSidebarGroup,
  AnimatedSidebarGroupContent,
  AnimatedSidebarGroupLabel,
  AnimatedSidebarHeader,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuButton,
  AnimatedSidebarMenuItem,
  useAnimatedSidebar,
} from '@frescokit/ui/motion/animated-sidebar';
import { Input } from '@frescokit/ui/input';
import { toast } from '@frescokit/ui/toast';
import { Link, Navigate, useNavigate } from 'react-router';
import { buttonClass } from '@frescokit/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@frescokit/ui/dropdown-menu';
import { EmptyState } from '@frescokit/ui/empty-state';
import { PageHeader } from '@frescokit/ui/page-header';
import { api, errorKey, PlatformError, projectHome, useProjects, type ProjectSummary } from '@/api';
import { useConfirm } from '@/Confirm';
import { useI18n } from '@/i18n/i18n';
import { PicksSkeleton } from '@/Skeletons';
import type { MessageKey } from '@/i18n/messages';
import { ArchivedDialog, useArchive } from './Archived';
import { draftKey, updateDraft } from './drafts';
import { useForgeSettings } from './forge-settings';
import { ImportHistoryDialog } from './ImportHistory';
import { notify } from './notify';
import { watchText, type WatchNote } from './PullWatch';
import { MessageHits } from './Search';
import { ProviderIcon } from './ProviderIcons';
import type { CliName } from './Choices';
import { Monogram } from '@/Monogram';
import { openSettingsAt } from '@/settings-link';

const LAST = 'fk-atelier-project';

/** The project worked on last in the Atelier, remembered for next time. */
export const rememberAtelierProject = (id: string) => localStorage.setItem(LAST, id);

/** The project in Sinopis's breadcrumb: the way to its page, when it has one (D177). */
export function ProjectCrumb({ project: p }: { project: ProjectSummary }) {
  const { t } = useI18n();
  const name = (
    <>
      <Monogram name={p.name} />
      {p.name}
    </>
  );
  if (p.kind === 'scratch') return <span className="inline-flex items-center gap-1.5">{name}</span>;
  return (
    <Link
      to={projectHome(p)}
      title={t('atelier_open_project')}
      className="-mx-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
    >
      {name}
    </Link>
  );
}

/** /atelier: the last project, or the choice of one. */
export function AtelierHome() {
  const { t } = useI18n();
  const projects = useProjects();
  if (projects.isPending) return <PicksSkeleton />;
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
            icon={<IntersectThree />}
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

export type ConvSummary = {
  id: string;
  title: string;
  updatedAt: string;
  imported?: CliName;
  /** Running now, or with changes waiting for review (D130). */
  running?: boolean;
  review?: boolean;
  /** Its AI waits for the person's answer (D139). */
  asking?: boolean;
  /** A request goes on by itself then, after a usage limit (D154). */
  waitsUntil?: number;
  /** Its pull request, as last seen (D185). */
  pull?: { number: number; state: 'open' | 'merged' | 'closed' };
  /** What was last done of it by itself (D191). */
  watched?: WatchNote;
  /** The folder of its project it is filed in, and whether it is pinned (D132). */
  folder?: string | null;
  pinned?: boolean;
  /** Put away then (D188): in its own list, and found by the search. */
  archived?: string;
};

/** A folder of a project's conversations (D132). */
export type ConvFolder = { id: string; name: string; parent: string | null };

/**
 * The rows' ids: `p:<project>` for a project, `f:<project>:<folder>` for a folder, `c:<project>:<conversation>`
 * for a conversation, so a row always says which project it belongs to.
 */
const rowOf = (id: string) => {
  const [kind, pid = '', x = ''] = id.split(':');
  return { kind: kind as 'p' | 'f' | 'c', pid, x };
};

/**
 * The tree beUI's AI Sidebar shows (D132): each project, then in it its pinned conversations (beUI's bookmark
 * kind, first in their folder), its folders (by name, each with the same inside) and its other conversations,
 * newest first. One put away shows in a search only (D188). A search keeps the conversations whose title matches, the folders whose name matches (with
 * everything in them) and the folders on the way to a match.
 */
export function buildTree(
  projects: { id: string; name: string }[],
  convs: (ConvSummary[] | undefined)[],
  folders: (ConvFolder[] | undefined)[],
  query: string,
  untitled: string,
): SidebarResource[] {
  const q = query.trim().toLowerCase();
  const has = (text: string) => text.toLowerCase().includes(q);
  return projects.map((p, i) => {
    const fs = folders[i] ?? [];
    const known = new Set(fs.map((f) => f.id));
    // a folder or conversation filed in a folder that went shows at the project's root
    const parentOf = (x: string | null | undefined) => (x && known.has(x) ? x : null);
    const cs = (convs[i] ?? []).filter((c) => q || !c.archived);
    const seen = new Set<string>();
    const inside = (parent: string | null, all: boolean): SidebarResource[] => {
      const here = cs.filter((c) => parentOf(c.folder) === parent && (all || !q || has(c.title || untitled)));
      const conv = (c: ConvSummary): SidebarResource => ({
        id: `c:${p.id}:${c.id}`,
        label: c.title || untitled,
        kind: c.pinned ? 'bookmark' : 'file',
      });
      const subfolders = fs
        .filter((f) => parentOf(f.parent) === parent && !seen.has(f.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .flatMap((f) => {
          seen.add(f.id);
          const whole = all || !q || has(f.name);
          const children = inside(f.id, whole);
          return whole || children.length
            ? [{ id: `f:${p.id}:${f.id}`, label: f.name, kind: 'folder' as const, children }]
            : [];
        });
      return [...here.filter((c) => c.pinned).map(conv), ...subfolders, ...here.filter((c) => !c.pinned).map(conv)];
    };
    return { id: `p:${p.id}`, label: p.name, kind: 'project', children: inside(null, false) };
  });
}

/** A move the sidebar refuses before asking the server, with the reason to show. */
class Refused extends Error {
  constructor(readonly key: MessageKey) {
    super(key);
  }
}

/** beUI's AI Sidebar texts, from the catalogue; `{item}` and `{target}` are filled in by the sidebar. */
function useSidebarLabels(): Partial<AISidebarMessages> {
  const { t } = useI18n();
  return useMemo(
    () => ({
      label: t('atelier_projects'),
      rename: t('ai_conv_rename_short'),
      renameItem: t('ai_sb_rename_item'),
      actions: t('ai_sb_actions'),
      moveUp: t('ai_sb_move_up'),
      moveDown: t('ai_sb_move_down'),
      moveInto: t('ai_sb_move_into'),
      moveOut: t('ai_sb_move_out'),
      moveToTop: t('ai_sb_move_top'),
      movePending: t('ai_sb_move_pending'),
      movedBefore: t('ai_sb_moved_before'),
      movedInside: t('ai_sb_moved_inside'),
      movedAfter: t('ai_sb_moved_after'),
      movedToTop: t('ai_sb_moved_top'),
      moveFailed: t('ai_sb_move_failed'),
      renameFailed: t('ai_sb_rename_failed'),
      unnamedItem: t('ai_sb_unnamed'),
    }),
    [t],
  );
}

/**
 * The Atelier's projects as folders, each with its own conversations inside, as in Claude's desktop
 * app (D116): beUI's full AI Sidebar (D132), with the person's folders in each project, pinned
 * conversations, drag and menu moves within a project, and rename in place. A project's context (its
 * conversations, instructions and memory) is its own: a move into another project is refused by the
 * server and rolled back. Picking a conversation opens it; picking a project or folder opens or closes it.
 */
export function ProjectTree({ projectId, cid, query }: { projectId: string; cid?: string; query: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const projects = useProjects();
  const labels = useSidebarLabels();
  const found = useMemo(() => (projects.data ?? []).filter((p) => p.found), [projects.data]);
  const convs = useQueries({
    queries: found.map((p) => ({
      queryKey: ['conversations', p.id],
      queryFn: () => api<ConvSummary[]>(`/api/projects/${p.id}/conversations`),
      // followed closely while one of them runs (D130), so its mark and its end show without a reload;
      // and now and then otherwise, for a run started in another tab or window
      refetchInterval: (q: { state: { data?: ConvSummary[] } }) =>
        q.state.data?.some((c) => c.running) ? 2000 : 10_000,
    })),
    // the same array while the data is the same: a move shown before the server answers stays shown
    combine: (results) => ({ data: results.map((r) => r.data), pending: results.some((r) => r.isPending) }),
  });
  const folders = useQueries({
    queries: found.map((p) => ({
      queryKey: ['folders', p.id],
      queryFn: () => api<ConvFolder[]>(`/api/projects/${p.id}/folders`),
    })),
    combine: (results) => results.map((r) => r.data),
  });
  // a folder just made is named in place (D132)
  const [renameId, setRenameId] = useState<string | null>(null);
  const notifications = useForgeSettings(null).effective.notifications;
  // a question in a conversation other than the open one says so (D139), with a way to it; the open project's
  // system notifications come from its own stream (AiPage), so only the other projects' are sent here
  const wasAsking = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (convs.pending) return;
    const before = wasAsking.current;
    const now = new Set<string>();
    found.forEach((p, i) =>
      (convs.data[i] ?? []).forEach((c) => {
        const key = `${p.id}:${c.id}`;
        if (!c.asking) return;
        now.add(key);
        if (before?.has(key) || (p.id === projectId && c.id === cid)) return;
        const title = t('atelier_conv_asks', { title: c.title || t('ai_conv_untitled') });
        const open = () => navigate(`/atelier/${p.id}/${c.id}`);
        toast(title, { action: { label: t('atelier_conv_open'), onClick: open } });
        if (notifications && p.id !== projectId) void notify({ title, body: p.name, tag: `forge-ask-${key}`, open });
      }),
    );
    wasAsking.current = now;
  });
  // what a watched pull request had done by itself (D191): said where the person is, once
  const [opened] = useState(() => Date.now());
  const told = useRef(new Set<string>());
  useEffect(() => {
    found.forEach((p, i) =>
      (convs.data[i] ?? []).forEach((c) => {
        if (!c.watched || !c.pull) return;
        const key = `${p.id}:${c.id}`;
        // what was done before is on its card, not news
        if (Date.parse(c.watched.at) < opened || told.current.has(key + c.watched.at)) return;
        told.current.add(key + c.watched.at);
        const title = t('pw_news', { n: c.pull.number, title: c.title || t('ai_conv_untitled') });
        const text = watchText(t, c.watched);
        const open = () => navigate(`/atelier/${p.id}/${c.id}`);
        if (c.id !== cid) toast(title, { description: text, action: { label: t('atelier_conv_open'), onClick: open } });
        if (notifications) void notify({ title, body: text, tag: `forge-pull-${key}`, open });
      }),
    );
  });
  // a conversation that ends while another one is open says so (D130): several can run at once
  const wasRunning = useRef<Set<string> | null>(null);
  useEffect(() => {
    const before = wasRunning.current;
    const now = new Set<string>();
    const ended: { pid: string; c: ConvSummary }[] = [];
    found.forEach((p, i) =>
      (convs.data[i] ?? []).forEach((c) => {
        const key = `${p.id}:${c.id}`;
        if (c.running) now.add(key);
        else if (wasRunning.current?.has(key) && c.id !== cid) ended.push({ pid: p.id, c });
      }),
    );
    if (!convs.pending) wasRunning.current = now;
    // and, with Forge in the background, a system notification for each, the open one included (D136)
    if (notifications && !convs.pending)
      found.forEach((p, i) =>
        (convs.data[i] ?? []).forEach((c) => {
          if (c.running || !before?.has(`${p.id}:${c.id}`)) return;
          const title = c.title || t('ai_conv_untitled');
          void notify({
            title: t(c.review ? 'atelier_conv_done_review' : 'atelier_conv_done', { title }),
            body: p.name,
            tag: `forge-${p.id}-${c.id}`,
            open: () => navigate(`/atelier/${p.id}/${c.id}`),
          });
        }),
      );
    for (const { pid, c } of ended)
      toast.success(
        t(c.review ? 'atelier_conv_done_review' : 'atelier_conv_done', { title: c.title || t('ai_conv_untitled') }),
        {
          action: { label: t('atelier_conv_open'), onClick: () => navigate(`/atelier/${pid}/${c.id}`) },
        },
      );
  });
  const q = query.trim().toLowerCase();
  const items = useMemo(
    () => buildTree(found, convs.data, folders, q, t('ai_conv_untitled')),
    [found, convs.data, folders, q, t],
  );
  const convById = useMemo(
    () =>
      new Map<string, ConvSummary>(
        found.flatMap((p, i) => (convs.data[i] ?? []).map((c) => [`c:${p.id}:${c.id}`, c] as [string, ConvSummary])),
      ),
    [found, convs.data],
  );
  const foldersOf = (pid: string) => folders[found.findIndex((p) => p.id === pid)] ?? [];
  const refresh = (pid: string) => {
    void qc.invalidateQueries({ queryKey: ['conversations', pid] });
    void qc.invalidateQueries({ queryKey: ['folders', pid] });
  };
  const failed = (e: unknown) => toast.error(e instanceof Refused ? t(e.key) : t(errorKey(e)));

  /** File a conversation or a folder at the root of a project or in one of its folders (`null`: the root). */
  const place = async (id: string, project: string, folder: string | null) => {
    const row = rowOf(id);
    try {
      if (row.kind === 'c')
        await api(`/api/projects/${row.pid}/conversations/${row.x}`, { method: 'PATCH', body: { project, folder } });
      else
        await api(`/api/projects/${row.pid}/folders/${row.x}`, { method: 'PATCH', body: { project, parent: folder } });
    } finally {
      refresh(row.pid);
    }
  };

  /** A drag or a keyboard move (D132): within its project only; beUI rolls back what this rejects. */
  const onMove = async (move: SidebarResourceMove) => {
    const next = moveResource(items, move);
    if (!next) return;
    const row = rowOf(move.itemId);
    const was = ancestorIds(items, move.itemId)?.at(-1) ?? null;
    const now = ancestorIds(next, move.itemId)?.at(-1) ?? null;
    // the same place, another order: the list keeps its own (pinned, folders, newest), nothing to save
    if (was === now) return;
    if (row.kind === 'p') throw new Refused('atelier_move_project');
    // out of every project: refused as a move to another project would be
    if (!now) throw new PlatformError(400, 'move_other_project');
    const to = rowOf(now);
    await place(move.itemId, to.pid, to.kind === 'f' ? to.x : null);
  };

  const [deleteDialog, askDelete] = useConfirm();
  const remove = async (id: string, title: string) => {
    const row = rowOf(id);
    // an empty folder has nothing to lose; a conversation goes with what waits in it (D202)
    const ask = { title: t('ai_conv_delete_title', { title }), lead: t('ai_conv_delete_lead') };
    if (row.kind === 'c' && !(await askDelete({ ...ask, yes: t('ai_conv_delete_short') }))) return;
    const url =
      row.kind === 'c'
        ? `/api/projects/${row.pid}/conversations/${row.x}`
        : `/api/projects/${row.pid}/folders/${row.x}`;
    void api(url, { method: 'DELETE' })
      .then(() => {
        if (row.kind === 'c') updateDraft(draftKey(row.pid, row.x), () => ({ text: '', items: [] }));
        refresh(row.pid);
        if (row.kind === 'c' && row.x === cid) navigate(`/atelier/${row.pid}`, { replace: true });
      })
      .catch(failed);
  };

  const archive = useArchive();
  const newFolder = (pid: string, parent: string | null) =>
    void api<ConvFolder>(`/api/projects/${pid}/folders`, { body: { name: t('atelier_folder_new'), parent } })
      .then((f) => {
        refresh(pid);
        setRenameId(`f:${pid}:${f.id}`);
      })
      .catch(failed);

  /** Where "Move to" can send a row: its project's root and folders, not where it is, nor into itself. */
  const destinations = (item: SidebarResource) => {
    const row = rowOf(item.id);
    const all = foldersOf(row.pid);
    const current =
      row.kind === 'c' ? (convById.get(item.id)?.folder ?? null) : (all.find((f) => f.id === row.x)?.parent ?? null);
    // a folder cannot go inside itself or one of its own folders
    const below = new Set<string>(row.kind === 'f' ? [row.x] : []);
    for (let grew = true; grew;) {
      grew = false;
      for (const f of all)
        if (f.parent && below.has(f.parent) && !below.has(f.id)) {
          below.add(f.id);
          grew = true;
        }
    }
    const project = found.find((p) => p.id === row.pid);
    return [
      ...(current !== null && project ? [{ folder: null, label: t('atelier_move_root', { name: project.name }) }] : []),
      ...all
        .filter((f) => f.id !== current && !below.has(f.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((f) => ({ folder: f.id as string | null, label: f.name })),
    ];
  };

  const expanded = q
    ? items.flatMap(function open(x): string[] {
        return x.children ? [x.id, ...x.children.flatMap(open)] : [];
      })
    : [`p:${projectId}`, ...(cid ? (ancestorIds(items, `c:${projectId}:${cid}`) ?? []) : [])];

  return (
    <>
      {deleteDialog}
      <AISidebar
        // a new tree when the list, the search or the project changes: the folder of the current one starts open
        key={`${found.length}:${q}:${projectId}`}
        items={items}
        activeId={cid ? `c:${projectId}:${cid}` : `p:${projectId}`}
        defaultExpandedIds={expanded}
        renameId={renameId}
        ariaLabel={t('atelier_projects')}
        labels={labels}
        renderIcon={(item) => {
          // running, or changes waiting for review (D130); pinned (beUI's bookmark); then the CLI an
          // imported one came from (D127)
          const c = convById.get(item.id);
          // first of all, one whose AI waits for an answer (D139)
          if (c?.asking)
            return (
              <ChatCircleDots
                role="img"
                aria-label={t('atelier_conv_asking')}
                weight="fill"
                className="size-4 text-warning"
              />
            );
          if (c?.running)
            return (
              <CircleNotch
                role="img"
                aria-label={t('atelier_conv_running')}
                className="size-4 text-primary motion-safe:animate-spin"
              />
            );
          if (c?.waitsUntil)
            return (
              <Hourglass role="img" aria-label={t('atelier_conv_waits')} className="size-4 text-muted-foreground" />
            );
          // its pull request, as in Claude's app (D185); what waits for review is a dot on it
          if (c?.pull) {
            const Icon = c.pull.state === 'merged' ? GitMerge : GitPullRequest;
            const label = t(`atelier_conv_pull_${c.pull.state}`, { n: c.pull.number });
            return (
              <span
                role="img"
                aria-label={c.review ? `${label} · ${t('atelier_conv_review')}` : label}
                title={label}
                className="relative grid size-4 place-items-center"
              >
                <Icon
                  aria-hidden
                  className={cn(
                    'size-4',
                    // GitHub's own colours for the three
                    c.pull.state === 'open' && 'text-success',
                    c.pull.state === 'merged' && 'text-[#8250df] dark:text-[#a371f7]',
                    c.pull.state === 'closed' && 'text-destructive',
                  )}
                />
                {c.review ? (
                  <span className="absolute -end-0.5 -top-0.5 size-1.5 rounded-full bg-primary ring-2 ring-sidebar" />
                ) : null}
              </span>
            );
          }
          if (c?.review)
            return (
              <span role="img" aria-label={t('atelier_conv_review')} className="grid size-4 place-items-center">
                <span className="size-2 rounded-full bg-primary" />
              </span>
            );
          if (c?.pinned) return undefined;
          return c?.imported ? <ProviderIcon cli={c.imported} className="size-4" /> : undefined;
        }}
        onActiveChange={(id) => {
          const row = rowOf(id);
          if (row.kind === 'c') navigate(`/atelier/${row.pid}/${row.x}`);
          else if (row.kind === 'p') navigate(`/atelier/${row.pid}`);
        }}
        onRename={async (item, label) => {
          const row = rowOf(item.id);
          // a project keeps its name here; the rename rolls back
          if (row.kind === 'p') throw new Refused('atelier_move_project');
          try {
            if (row.kind === 'c')
              await api(`/api/projects/${row.pid}/conversations/${row.x}`, { method: 'PATCH', body: { title: label } });
            else await api(`/api/projects/${row.pid}/folders/${row.x}`, { method: 'PATCH', body: { name: label } });
          } catch (e) {
            failed(e);
            throw e;
          } finally {
            refresh(row.pid);
          }
        }}
        onMove={onMove}
        onMoveError={failed}
        // a + on each project starts a conversation there, without switching first (D116)
        renderActions={(item) => {
          const row = rowOf(item.id);
          if (row.kind !== 'p') return null;
          return (
            <button
              type="button"
              aria-label={t('atelier_new_in', { name: item.label })}
              title={t('atelier_new_in', { name: item.label })}
              onClick={() => {
                rememberAtelierProject(row.pid);
                navigate(`/atelier/${row.pid}`);
              }}
              className="grid size-7 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" />
            </button>
          );
        }}
        renderMenu={(item, controls) => {
          const row = rowOf(item.id);
          const run = (action: () => void) => () => {
            controls.close();
            action();
          };
          if (row.kind === 'p') {
            const p = found.find((x) => x.id === row.pid);
            return (
              <>
                {/* its page, on the other side of the switch (D177); a project from scratch has none */}
                {p && p.kind !== 'scratch' ? (
                  <ResourceMenuAction icon={ArrowSquareOut} onSelect={run(() => navigate(projectHome(p)))}>
                    {t('atelier_open_project')}
                  </ResourceMenuAction>
                ) : null}
                <ResourceMenuAction icon={FolderSimplePlus} onSelect={run(() => newFolder(row.pid, null))}>
                  {t('atelier_folder_new')}
                </ResourceMenuAction>
              </>
            );
          }
          const c = convById.get(item.id);
          // a folder is deleted only empty (the server says so too); the data, not the rows a search left
          const empty =
            row.kind === 'f' &&
            !foldersOf(row.pid).some((f) => f.parent === row.x) &&
            !(convs.data[found.findIndex((p) => p.id === row.pid)] ?? []).some(
              (x) => x.folder === row.x && !x.archived,
            );
          const to = destinations(item);
          return (
            <>
              <ResourceMenuAction icon={PencilSimple} onSelect={() => controls.rename()}>
                {t('ai_conv_rename_short')}
              </ResourceMenuAction>
              {row.kind === 'c' ? (
                <ResourceMenuAction
                  icon={BookmarkSimple}
                  onSelect={run(
                    () =>
                      void api(`/api/projects/${row.pid}/conversations/${row.x}`, {
                        method: 'PATCH',
                        body: { pinned: !c?.pinned },
                      })
                        .then(() => refresh(row.pid))
                        .catch(failed),
                  )}
                >
                  {c?.pinned ? t('atelier_unpin') : t('atelier_pin')}
                </ResourceMenuAction>
              ) : null}
              {row.kind === 'c' && c && !c.running ? (
                <ResourceMenuAction
                  icon={Archive}
                  onSelect={run(() => {
                    if (c.archived) return archive.back(row.pid, row.x);
                    void archive.away(row.pid, c).then((done) => {
                      // the open one makes room for a new conversation, as when it is deleted
                      if (done && row.x === cid) navigate(`/atelier/${row.pid}`);
                    });
                  })}
                >
                  {t(c.archived ? 'archive_back' : 'archive_do')}
                </ResourceMenuAction>
              ) : null}
              {row.kind === 'c' ? null : (
                <ResourceMenuAction icon={FolderSimplePlus} onSelect={run(() => newFolder(row.pid, row.x))}>
                  {t('atelier_folder_new')}
                </ResourceMenuAction>
              )}
              {to.length ? (
                <div role="group" aria-label={t('atelier_move_to')} className="mt-1 border-t pt-1">
                  <p aria-hidden className="px-3 pb-0.5 pt-1 text-[11px] text-foreground-subtle">
                    {t('atelier_move_to')}
                  </p>
                  <div className="max-h-40 overflow-y-auto">
                    {to.map((d) => (
                      <ResourceMenuAction
                        key={d.folder ?? 'root'}
                        icon={Folder}
                        onSelect={run(() => void place(item.id, row.pid, d.folder).catch(failed))}
                      >
                        {d.label}
                      </ResourceMenuAction>
                    ))}
                  </div>
                </div>
              ) : null}
              {row.kind === 'c' || empty ? (
                <div className="mt-1 border-t pt-1">
                  <ResourceMenuAction icon={Trash} onSelect={run(() => void remove(item.id, item.label))}>
                    {t('ai_conv_delete_short')}
                  </ResourceMenuAction>
                </div>
              ) : null}
            </>
          );
        }}
      />
    </>
  );
}

/**
 * Sinopis's part of the platform's sidebar (D177; its own column before, D132): New conversation and Search,
 * then the projects as folders with their conversations (beUI's AI Sidebar), the rest in a menu beside their
 * heading. Folded, the two first stay as icons.
 */
export function SinopisNav({ projectId, cid }: { projectId?: string; cid?: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const sidebar = useAnimatedSidebar();
  const folded = !sidebar.isMobile && !sidebar.open;
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);
  const [archived, setArchived] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const openSearch = () => {
    if (folded) sidebar.setOpen(true);
    setSearching(true);
    requestAnimationFrame(() => searchRef.current?.focus());
  };
  return (
    <nav aria-label={t('ai_conversations')} className="flex min-h-0 flex-1 flex-col">
      <AnimatedSidebarHeader className="pt-0">
        <AnimatedSidebarMenu>
          {projectId ? (
            <AnimatedSidebarMenuItem>
              <AnimatedSidebarMenuButton
                icon={<NotePencil />}
                href={`/atelier/${projectId}`}
                navigate={navigate}
                // in the rail, the highlight is the place's (D177)
                isActive={!cid && !folded}
              >
                {t('ai_conv_new')}
              </AnimatedSidebarMenuButton>
            </AnimatedSidebarMenuItem>
          ) : null}
          <AnimatedSidebarMenuItem>
            <AnimatedSidebarMenuButton icon={<MagnifyingGlass />} onSelect={openSearch} closeOnSelect={false}>
              {t('search')}
            </AnimatedSidebarMenuButton>
          </AnimatedSidebarMenuItem>
        </AnimatedSidebarMenu>
        {/* the search filters the tree, as the list's box did (D116) */}
        {(searching || query) && !folded ? (
          <Input
            ref={searchRef}
            // focused as it appears (the sidebar may unfold first); a later Search focuses it again
            autoFocus
            icon={<MagnifyingGlass />}
            placeholder={t('ai_conv_search')}
            aria-label={t('ai_conv_search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => !query && setSearching(false)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              setQuery('');
              setSearching(false);
            }}
            className="mt-1"
          />
        ) : null}
      </AnimatedSidebarHeader>
      <AnimatedSidebarContent className="pb-3">
        <AnimatedSidebarGroup className="group-data-[state=collapsed]/sidebar:hidden">
          <AnimatedSidebarGroupLabel className="justify-between pe-0">
            <span>{t('atelier_projects')}</span>
            <span className="flex">
              <Link
                to="/new"
                title={t('nav_new_client')}
                aria-label={t('nav_new_client')}
                className={buttonClass('ghost', 'icon-sm', 'text-muted-foreground')}
              >
                <FolderPlus />
              </Link>
              <DropdownMenu>
                <DropdownMenuTrigger>
                  <button
                    type="button"
                    title={t('atelier_more')}
                    aria-label={t('atelier_more')}
                    className={buttonClass('ghost', 'icon-sm', 'text-muted-foreground')}
                  >
                    <DotsThree weight="bold" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {projectId ? (
                    <DropdownMenuItem onSelect={() => setImporting(true)}>
                      <ClockCounterClockwise />
                      {t('atelier_import')}
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem onSelect={() => setArchived(true)}>
                    <Archive />
                    {t('archive_title')}
                  </DropdownMenuItem>
                  {/* Sinopis's own settings (D134), opened on this project's */}
                  <DropdownMenuItem onSelect={() => openSettingsAt('forge', projectId)}>
                    <GearSix />
                    {t('forge_settings')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          </AnimatedSidebarGroupLabel>
          <AnimatedSidebarGroupContent>
            <ProjectTree projectId={projectId ?? ''} cid={cid} query={query} />
            {/* and what was said in them (D155) */}
            {searching || query ? <MessageHits query={query} /> : null}
          </AnimatedSidebarGroupContent>
        </AnimatedSidebarGroup>
      </AnimatedSidebarContent>
      <ArchivedDialog open={archived} onClose={() => setArchived(false)} cid={cid} />
      {projectId ? (
        <ImportHistoryDialog projectId={projectId} open={importing} onClose={() => setImporting(false)} />
      ) : null}
    </nav>
  );
}

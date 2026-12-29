/*
 * A project's workspace (BRIEF §4.1): the canvas of its real blocks (React Flow, DECISIONS.md D48)
 * and a side panel with a block's fields, links, version and hooks. Blocks can be moved; where they
 * sit is kept per project in ~/.craeftware (D45). The canvas is the one place allowed a little play.
 */
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  useNodesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  DownloadSimple,
  Cube,
  Database,
  FileText,
  Gear,
  Lightning,
  ListChecks,
  X,
  type Icon,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { buttonClass } from '@craeftware/ui/button';
import { Button } from '@craeftware/ui/button';
import { Badge } from '@craeftware/ui/reui/badge';
import { Tabs, TabsContent } from '@craeftware/ui/tabs';
import { useTheme } from '@craeftware/ui/theme/theme';
import { api, errorKey, projectHome, type ProjectSummary } from '@/api';
import { CoreSeal } from '@/CoreSeal';
import { Monogram } from '@/Monogram';
import { Crumb, PageHeader } from '@craeftware/ui/page-header';
import { shortName } from '@/format';
import { AiButton } from '@/workspace/AiHelper';
import { BackOfficeButton, BackOfficeTab } from '@/workspace/BackOffice';
import { useI18n } from '@/i18n/i18n';
import { TabSkeleton, WorkspaceSkeleton } from '@/Skeletons';
import { ProjectInstall } from './Install';
import type { MessageKey } from '@/i18n/messages';
import {
  buildGraph,
  defaultLayout,
  type Block,
  type BlockKind,
  type FieldSummary,
  type SiteSummary,
} from '@/workspace/model';

export type ProjectDetail = ProjectSummary & {
  site:
    | { ok: true; site: SiteSummary }
    | { ok: false; reason: 'not-installed' | 'build-failed' | 'read-failed'; output: string }
    | null;
  hooks: string[];
  canvas: Record<string, { x: number; y: number }>;
};

// Monaco is large: the code tab loads when it is opened
const CodeTab = lazy(() => import('@/workspace/CodeTab'));
const UpgradesTab = lazy(() => import('@/workspace/UpgradesTab'));
const ModulesTab = lazy(() => import('@/workspace/ModulesTab'));
const BrandTab = lazy(() => import('@/workspace/brand/BrandTab'));
const ActivityTab = lazy(() => import('@/workspace/ActivityTab'));
const UI_DEFAULT_LOCALES = [
  { code: 'fr', label: 'Français', dir: 'ltr' as const },
  { code: 'en', label: 'English', dir: 'ltr' as const },
  { code: 'ar', label: 'العربية', dir: 'rtl' as const },
];

export const useProject = (id: string) =>
  useQuery({ queryKey: ['project', id], queryFn: () => api<ProjectDetail>(`/api/projects/${id}`) });

const ICON: Record<BlockKind, Icon> = {
  platform: Cube,
  page: FileText,
  settings: Gear,
  collection: Database,
  form: ListChecks,
};
/**
 * Each kind of block wears a pigment (D95): the client's own pages, collections and forms in fresco
 * colours, the core the platform owns (platform modules, settings) in plain grey. Defined in styles.css.
 */
const PIGMENT: Record<BlockKind, string> = {
  platform: 'var(--pigment-core)',
  settings: 'var(--pigment-core)',
  page: 'var(--pigment-ochre)',
  collection: 'var(--pigment-verdigris)',
  form: 'var(--pigment-lapis)',
};
const KIND: Record<BlockKind, MessageKey> = {
  platform: 'kind_platform',
  page: 'kind_page',
  settings: 'kind_settings',
  collection: 'kind_collection',
  form: 'kind_form',
};

function useBlockText() {
  const { t, label } = useI18n();
  return (b: Block) => ('key' in b.title ? t(b.title.key) : label(b.title.label));
}

const fieldCount = (b: Block) => b.formFields?.length ?? b.fields.reduce((n, g) => n + g.fields.length, 0);

type BlockNode = Node<{ block: Block; selected: boolean }, 'block'>;

function BlockCard({ data }: NodeProps<BlockNode>) {
  const { t } = useI18n();
  const text = useBlockText();
  const { block: b } = data;
  const Glyph = ICON[b.kind];
  const n = fieldCount(b);
  const meta = [
    n ? t('fields_n', { n }) : null,
    b.module ? t('module_badge', { version: b.module.version }) : null,
  ].filter(Boolean);
  return (
    <div
      className={`flex w-52 flex-col gap-2 rounded-xl border bg-card p-3 text-start transition-colors ${
        data.selected ? 'border-primary shadow-[0_0_0_1px_var(--primary)]' : 'hover:border-border-strong'
      }`}
    >
      <Handle type="target" position={Position.Left} className="opacity-0" isConnectable={false} />
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md"
          style={{ color: PIGMENT[b.kind], background: `color-mix(in oklab, ${PIGMENT[b.kind]} 16%, transparent)` }}
        >
          <Glyph className="size-3.5" weight={data.selected ? 'fill' : 'regular'} />
        </span>
        <span className="truncate text-xs text-muted-foreground">{t(KIND[b.kind])}</span>
      </div>
      <p className="truncate text-sm font-medium">{text(b)}</p>
      {meta.length || b.hooks.length ? (
        <p className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
          {meta.length ? <span className="truncate">{meta.join(' · ')}</span> : null}
          {b.hooks.length ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-primary-ink">
              <Lightning aria-hidden className="size-3" weight="fill" />
              {t('hooks_n', { n: b.hooks.length })}
            </span>
          ) : null}
        </p>
      ) : null}
      <Handle type="source" position={Position.Right} className="opacity-0" isConnectable={false} />
    </div>
  );
}
const nodeTypes = { block: BlockCard };

export function Workspace() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const project = useProject(id);
  // the section is in the address, chosen in the sidebar under the project (D116)
  const [params, setParams] = useSearchParams();
  const tab = ['canvas', 'modules', 'brand', 'code', 'upgrades', 'activity', 'backoffice'].includes(
    params.get('tab') ?? '',
  )
    ? params.get('tab')!
    : 'canvas';
  const setTab = (v: string) => setParams(v === 'canvas' ? {} : { tab: v });

  if (project.isPending) return <WorkspaceSkeleton tab={tab} />;
  if (project.error) return <p className="p-6 pt-16 text-destructive">{t(errorKey(project.error))}</p>;
  const p = project.data;
  // a project from scratch has no workspace: an old link or a typed address opens Forge (D126)
  if (p.kind === 'scratch') return <Navigate to={projectHome(p)} replace />;
  return (
    <Tabs variant="underline" value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        crumbs={
          <Crumb>
            <Link to="/">{t('clients_title')}</Link>
          </Crumb>
        }
        title={
          <>
            <Monogram name={p.name} />
            <span className="truncate">{p.name}</span>
          </>
        }
        after={<CoreSeal intact={p.core.intact} problems={p.core.problems.length} />}
        meta={
          <span className="font-mono" dir="ltr" title={p.path}>
            {p.path}
          </span>
        }
        actions={
          <>
            <AiButton projectId={p.id} />
            {/* its back office, run here or in production (D109) */}
            <BackOfficeButton project={p} />
            {/* the code is already here (Code tab): the header exports the whole project (D101) */}
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/projects/${p.id}/export`} download title={t('export_lead')}>
                <DownloadSimple />
                {t('export')}
              </a>
            </Button>
          </>
        }
      ></PageHeader>
      <ProjectInstall id={p.id} known={!!p.install} />
      <main className="flex min-h-0 flex-1 flex-col">
        <TabsContent value="canvas" className="flex min-h-0 flex-1 flex-col">
          {p.install ? null : !p.site?.ok ? (
            <p className="m-6 rounded-xl border px-4 py-10 text-center text-muted-foreground">
              {t(
                p.site?.reason === 'build-failed'
                  ? 'site_build_failed'
                  : p.site?.reason === 'read-failed'
                    ? 'site_read_failed'
                    : 'site_not_installed',
              )}
            </p>
          ) : (
            // a new map when the project's blocks change (a module saved, the site edited): the
            // nodes are React Flow's own state, made once from the graph
            <Canvas key={JSON.stringify([p.site.site, p.hooks])} project={p} site={p.site.site} />
          )}
        </TabsContent>
        <TabsContent value="modules" className="flex min-h-0 flex-1 flex-col">
          {tab === 'modules' ? (
            <Suspense fallback={<TabSkeleton tab="modules" />}>
              <ModulesTab
                projectId={p.id}
                craeftware={p.craeftware}
                backend={p.stacks.backend}
                locales={p.site?.ok ? p.site.site.locales : UI_DEFAULT_LOCALES}
                collections={p.site?.ok ? p.site.site.collections.filter((c) => !c.module).map((c) => c.name) : []}
              />
            </Suspense>
          ) : null}
        </TabsContent>
        <TabsContent value="brand" className="mt-0 flex flex-1 flex-col rounded-none">
          {tab === 'brand' ? (
            <Suspense fallback={<TabSkeleton tab="brand" />}>
              <BrandTab projectId={p.id} />
            </Suspense>
          ) : null}
        </TabsContent>
        <TabsContent value="code" className="flex min-h-0 flex-1 flex-col">
          {tab === 'code' ? (
            <Suspense fallback={<TabSkeleton tab="code" />}>
              <CodeTab projectId={p.id} />
            </Suspense>
          ) : null}
        </TabsContent>
        <TabsContent value="backoffice" className="flex min-h-0 flex-1 flex-col">
          {tab === 'backoffice' ? <BackOfficeTab project={p} /> : null}
        </TabsContent>
        <TabsContent value="activity" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {tab === 'activity' ? (
            <Suspense fallback={<TabSkeleton tab="activity" />}>
              <ActivityTab projectId={p.id} />
            </Suspense>
          ) : null}
        </TabsContent>
        <TabsContent value="upgrades" className="flex min-h-0 flex-1 flex-col">
          {tab === 'upgrades' ? (
            <Suspense fallback={<TabSkeleton tab="upgrades" />}>
              <UpgradesTab projectId={p.id} name={p.name} />
            </Suspense>
          ) : null}
        </TabsContent>
      </main>
    </Tabs>
  );
}

function Canvas({ project, site }: { project: ProjectDetail; site: SiteSummary }) {
  const { t } = useI18n();
  const { dark } = useTheme();
  const text = useBlockText();
  const graph = useMemo(() => buildGraph(site, project.hooks), [site, project.hooks]);
  const [selected, setSelected] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<BlockNode>(
    (() => {
      const layout = { ...defaultLayout(graph.blocks), ...project.canvas };
      return graph.blocks.map((b) => ({
        id: b.id,
        type: 'block',
        position: layout[b.id]!,
        data: { block: b, selected: false },
        ariaLabel: `${t(KIND[b.kind])}: ${text(b)}`,
      }));
    })(),
  );
  const edges: Edge[] = useMemo(
    () =>
      graph.links.map((l) => ({
        id: l.id,
        source: l.source,
        target: l.target,
        animated: selected !== null && (l.source === selected || l.target === selected),
      })),
    [graph.links, selected],
  );
  const save = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(save.current), []);

  const keepLayout = () => {
    clearTimeout(save.current);
    save.current = setTimeout(() => {
      setNodes((ns) => {
        const canvas = Object.fromEntries(
          ns.map((n) => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }]),
        );
        void api(`/api/projects/${project.id}`, { method: 'PATCH', body: { canvas } });
        return ns;
      });
    }, 400);
  };
  const block = graph.blocks.find((b) => b.id === selected) ?? null;

  return (
    <div className="flex min-h-[32rem] flex-1">
      <div className="relative min-w-0 flex-1" aria-label={t('canvas_label', { name: project.name })} role="region">
        <ReactFlow
          nodes={nodes.map((n) => ({ ...n, data: { ...n.data, selected: n.id === selected } }))}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeDragStop={keepLayout}
          onNodeClick={(_, n) => setSelected(n.id)}
          onPaneClick={() => setSelected(null)}
          onSelectionChange={({ nodes: chosen }) => chosen[0] && setSelected(chosen[0].id)}
          nodesConnectable={false}
          forceColorMode={dark ? 'dark' : 'light'}
          fitView
          fitViewOptions={{ padding: '40px', minZoom: 0.3, maxZoom: 1 }}
          // fit again once the tab and side panel have their final width, so no block opens cut off
          onInit={(rf) => requestAnimationFrame(() => void rf.fitView({ padding: '40px', minZoom: 0.3, maxZoom: 1 }))}
          minZoom={0.3}
        >
          {/* squared paper: the canvas is a plan of the site */}
          <Background variant={BackgroundVariant.Lines} gap={24} lineWidth={1} />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
      </div>
      <SidePanel project={project} block={block} onClose={() => setSelected(null)} graph={graph} />
    </div>
  );
}

function Fields({ fields, depth = 0 }: { fields: FieldSummary[]; depth?: number }) {
  const { t, label } = useI18n();
  return (
    <ul className={depth ? 'ms-3 border-s ps-3' : ''}>
      {fields.map((f) => (
        <li key={f.name} className="py-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm">{label(f.label)}</span>
            <code className="text-xs text-muted-foreground" dir="ltr">
              {f.name}: {f.type}
              {f.multiple ? '[]' : ''}
            </code>
          </div>
          {f.collection ? (
            <p className="text-xs text-muted-foreground">{t('refers_to', { name: f.collection })}</p>
          ) : null}
          {f.fields?.length ? <Fields fields={f.fields} depth={depth + 1} /> : null}
        </li>
      ))}
    </ul>
  );
}

function SidePanel({
  project,
  block,
  graph,
  onClose,
}: {
  project: ProjectDetail;
  block: Block | null;
  graph: ReturnType<typeof buildGraph>;
  onClose(): void;
}) {
  const { t, label } = useI18n();
  const text = useBlockText();
  if (!block)
    return (
      <aside className="hidden w-72 shrink-0 border-s p-5 text-sm text-muted-foreground xl:block">
        {t('panel_hint')}
      </aside>
    );
  const Glyph = ICON[block.kind];
  const linked = graph.links
    .filter((l) => l.source === block.id || l.target === block.id)
    .map((l) => graph.blocks.find((b) => b.id === (l.source === block.id ? l.target : l.source))!);
  return (
    <aside className="w-72 shrink-0 overflow-y-auto border-s p-5 text-sm" aria-label={text(block)}>
      <header className="mb-4 flex items-start gap-2">
        <span
          aria-hidden
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md"
          style={{
            color: PIGMENT[block.kind],
            background: `color-mix(in oklab, ${PIGMENT[block.kind]} 16%, transparent)`,
          }}
        >
          <Glyph className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">{t(KIND[block.kind])}</p>
          <h2 className="font-medium">{text(block)}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('panel_close')}
          className={buttonClass('ghost', 'icon-xs')}
        >
          <X className="size-4" />
        </button>
      </header>
      <dl className="flex flex-col gap-4">
        {block.lead ? <p className="text-muted-foreground">{t(block.lead.key, block.lead.params)}</p> : null}
        {block.route ? (
          <div>
            <dt className="text-xs font-medium text-muted-foreground">{t('panel_route')}</dt>
            <dd dir="ltr">{block.route}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-xs font-medium text-muted-foreground">{t('panel_version')}</dt>
          <dd dir="ltr">
            {block.provider === 'engine'
              ? `${shortName('@craeftware/api')} ${project.packages['@craeftware/api'] ?? ''}`
              : block.provider === 'module'
                ? `custom/modules/${block.id.split(':')[1]}.module.json · v${block.module?.version}`
                : 'custom/site/index.ts'}
          </dd>
        </div>
        {block.fields.some((g) => g.fields.length) || block.formFields?.length ? (
          <div>
            <dt className="text-xs font-medium text-muted-foreground">{t('panel_fields')}</dt>
            <dd>
              {block.formFields ? (
                <ul>
                  {block.formFields.map((f) => (
                    <li key={f.name} className="flex flex-wrap items-baseline gap-x-2 py-1">
                      <span>{label(f.label)}</span>
                      <code className="text-xs text-muted-foreground" dir="ltr">
                        {f.name}
                      </code>
                      {f.required ? <span className="text-xs text-muted-foreground">{t('required')}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                block.fields.map((g, i) => (
                  <section key={i} className="mt-1">
                    {g.group ? <h3 className="text-xs font-medium">{label(g.group)}</h3> : null}
                    <Fields fields={g.fields} />
                  </section>
                ))
              )}
            </dd>
          </div>
        ) : null}
        {linked.length ? (
          <div>
            <dt className="text-xs font-medium text-muted-foreground">{t('panel_links')}</dt>
            <dd>
              <ul className="flex flex-wrap gap-1 pt-1">
                {linked.map((b) => (
                  <li key={b.id}>
                    <Badge variant="outline">{text(b)}</Badge>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="text-xs font-medium text-muted-foreground">{t('panel_hooks')}</dt>
          <dd>
            {block.hooks.length ? (
              <ul className="pt-1" dir="ltr">
                {block.hooks.map((h) => (
                  <li key={h}>
                    <code className="text-xs">{h}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">{t('panel_no_hooks')}</p>
            )}
          </dd>
        </div>
      </dl>
    </aside>
  );
}

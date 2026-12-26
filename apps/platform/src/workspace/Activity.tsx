/*
 * A project's activity in Sinopis (DECISIONS.md D196), as quiet rows: where it works, its instructions and memory,
 * what was used, its connectors, the changes that wait and what is at work. It is the project's start page, above
 * the message box, and a tab of the right panel in a conversation, for that conversation alone.
 */
import {
  Brain,
  CaretRight,
  Coins,
  Folder,
  FolderSimpleDashed,
  GitBranch,
  GithubLogo,
  Key,
  NotePencil,
  PencilSimpleLine,
  Plugs,
  Pulse,
  X,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@frescokit/ui/button';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { openSettingsAt } from '@/settings-link';
import { Bone } from '@/Skeletons';
import { useActiveConnectors } from './Connectors';
import { ContextPanel, useShared, type ContextPart } from './Context';
import { FileName } from './FileName';
import { useTasks } from './tasks';
import { usageText } from './Thread';

type Waiting = { id: string; title: string; files: string[] };
type Behind = {
  project: string;
  /** The conversation's own copy of the project, when it has one. */
  copy: string | null;
  git: { branch: string | null; changes: number } | null;
  repo: string | null;
  variables: string[];
  used: { input: number; output: number; cost: number };
  waiting: Waiting[];
  working: { id: string; title: string }[];
};
/** The names of files a row shows before it counts the others. */
const FILES = 6;

const line = 'flex min-h-9 w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-sm outline-none';
const press = `${line} hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring`;

function Inside({
  icon,
  label,
  children,
  more,
}: {
  icon: ReactNode;
  label: string;
  children?: ReactNode;
  more?: boolean;
}) {
  return (
    <>
      <span aria-hidden className="shrink-0 text-muted-foreground [&_svg]:size-4">
        {icon}
      </span>
      <span className="shrink-0">{label}</span>
      <span className="ms-auto flex min-w-0 items-center gap-1.5 text-muted-foreground">
        {children}
        {more ? <CaretRight aria-hidden className="size-3.5 shrink-0 rtl:-scale-x-100" /> : null}
      </span>
    </>
  );
}
const Value = ({ children, code }: { children: ReactNode; code?: boolean }) => (
  <span dir={code ? 'ltr' : 'auto'} className={code ? 'truncate font-mono text-xs' : 'truncate'}>
    {children}
  </span>
);

/** A value on its way: git takes a moment. */
const Coming = () => <Bone className="h-3 w-24" />;

function Path({
  icon,
  label,
  path,
  onCopy,
}: {
  icon: ReactNode;
  label: string;
  path?: string;
  onCopy(p: string): void;
}) {
  return (
    <button type="button" className={press} title={path} disabled={!path} onClick={() => onCopy(path!)}>
      <Inside icon={icon} label={label}>
        {path ? <Value code>{path}</Value> : <Coming />}
      </Inside>
    </button>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)]">
      <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function Activity({ projectId, cid }: { projectId: string; cid?: string }) {
  const { t, locale } = useI18n();
  const tasks = useTasks();
  const shared = useShared(projectId);
  const connectors = useActiveConnectors(projectId);
  const [context, setContext] = useState<ContextPart | null>(null);
  const { data, error } = useQuery({
    queryKey: ['activity', projectId, cid ?? ''],
    queryFn: () => api<Behind>(`/api/projects/${projectId}/atelier/activity${cid ? `?conversation=${cid}` : ''}`),
    // what works and waits changes by itself
    refetchInterval: (q) => (q.state.data?.working.length ? 3000 : 15_000),
  });
  const copyPath = (path: string) =>
    void navigator.clipboard.writeText(path).then(
      () => toast.success(t('copied')),
      () => toast.error(t('act_not_copied')),
    );
  const first = (text = '') => text.trim().split(/\r?\n/)[0];
  const all = first(shared.data?.everyone?.text);
  const mine = first(shared.data?.instructions);
  const notes = (shared.data?.memory.length ?? 0) + (shared.data?.shared.length ?? 0);
  const asked = shared.data?.proposals.length ?? 0;
  const title = (x: { title: string }) => x.title || t('act_untitled');
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <ContextPanel
        key={context ?? 'closed'}
        projectId={projectId}
        open={!!context}
        start={context ?? undefined}
        onOpenChange={(o) => !o && setContext(null)}
      />
      {error ? <p className="px-2 text-sm text-destructive">{t(errorKey(error))}</p> : null}

      {data?.working.length || data?.waiting.length ? (
        <Section title={t('act_now')}>
          <ul>
            {data.working.map((x) => (
              <li key={x.id}>
                {cid ? (
                  <button type="button" className={press} onClick={() => tasks?.open()}>
                    <Inside icon={<Pulse />} label={t('act_working')} more>
                      <Value>{t('tasks_title')}</Value>
                    </Inside>
                  </button>
                ) : (
                  <Link to={`/atelier/${projectId}/${x.id}`} className={press}>
                    <Inside icon={<Pulse />} label={t('act_working')} more>
                      <Value>{title(x)}</Value>
                    </Inside>
                  </Link>
                )}
              </li>
            ))}
            {data.waiting.map((x) => (
              <li key={x.id}>
                {cid ? (
                  <>
                    <div className={line}>
                      <Inside icon={<PencilSimpleLine />} label={t('act_waiting')}>
                        <Value>{t('act_files', { n: x.files.length })}</Value>
                      </Inside>
                    </div>
                    <ul className="ps-8 text-xs text-muted-foreground">
                      {x.files.slice(0, FILES).map((f) => (
                        <li key={f} className="truncate py-0.5 font-mono" dir="ltr">
                          <FileName name={f}>{f}</FileName>
                        </li>
                      ))}
                      {x.files.length > FILES ? (
                        <li className="py-0.5">{t('act_more', { n: x.files.length - FILES })}</li>
                      ) : null}
                    </ul>
                  </>
                ) : (
                  <Link to={`/atelier/${projectId}/${x.id}`} className={press}>
                    <Inside icon={<PencilSimpleLine />} label={t('act_waiting')} more>
                      <Value>{title(x)}</Value>
                      <span className="shrink-0 text-xs">{t('act_files', { n: x.files.length })}</span>
                    </Inside>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title={t('act_environment')}>
        <Path icon={<Folder />} label={t('act_folder')} path={data?.project} onCopy={copyPath} />
        {data?.copy ? (
          <Path icon={<FolderSimpleDashed />} label={t('act_copy')} path={data.copy} onCopy={copyPath} />
        ) : null}
        <div className={line}>
          <Inside icon={<GitBranch />} label={t('act_branch')}>
            {data ? <Value code={!!data.git?.branch}>{data.git?.branch ?? t('act_no_git')}</Value> : <Coming />}
            {data?.git?.changes ? (
              <span className="shrink-0 text-xs">{t('act_uncommitted', { n: data.git.changes })}</span>
            ) : null}
          </Inside>
        </div>
        {data?.repo ? (
          <a className={press} href={`https://github.com/${data.repo}`} target="_blank" rel="noreferrer">
            <Inside icon={<GithubLogo />} label={t('act_repo')} more>
              <Value code>{data.repo}</Value>
            </Inside>
          </a>
        ) : null}
        <button type="button" className={press} onClick={() => openSettingsAt('forge', projectId)}>
          <Inside icon={<Key />} label={t('act_variables')} more>
            {data ? (
              <Value code={!!data.variables.length}>{data.variables.join(', ') || t('act_none')}</Value>
            ) : (
              <Coming />
            )}
          </Inside>
        </button>
      </Section>

      <Section title={t('act_knows')}>
        <button type="button" className={press} onClick={() => setContext(all || !mine ? 'everyone' : 'instructions')}>
          <Inside icon={<NotePencil />} label={t('atelier_instructions')} more>
            {shared.data ? <Value>{all || mine || t('act_none')}</Value> : <Coming />}
          </Inside>
        </button>
        <button type="button" className={press} onClick={() => setContext(asked ? 'shared' : 'memory')}>
          <Inside icon={<Brain />} label={t('atelier_memory')} more>
            {shared.data ? <Value>{notes ? t('act_notes', { n: notes }) : t('act_none')}</Value> : <Coming />}
            {asked ? <span className="shrink-0 text-xs text-primary-ink">{t('mem_waiting', { n: asked })}</span> : null}
          </Inside>
        </button>
        <button type="button" className={press} onClick={() => openSettingsAt('connectors')}>
          <Inside icon={<Plugs />} label={t('act_connectors')} more>
            <Value>{connectors.names.map((n) => n.replace(/^claude\.ai:/, '')).join(', ') || t('act_none')}</Value>
          </Inside>
        </button>
        <div className={line}>
          <Inside icon={<Coins />} label={t(cid ? 'act_used_here' : 'act_used')}>
            {data ? (
              <Value code>
                {data.used.input + data.used.output
                  ? usageText({ ...data.used, cost: data.used.cost || undefined }, locale)
                  : t('act_none')}
              </Value>
            ) : (
              <Coming />
            )}
          </Inside>
        </div>
      </Section>
    </div>
  );
}

/** The activity of a conversation, in the right panel. */
export function ActivityPanel({ projectId, cid, onClose }: { projectId: string; cid?: string; onClose(): void }) {
  const { t } = useI18n();
  return (
    <section aria-label={t('act_title')} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b px-2">
        <h2 className="min-w-0 flex-1 truncate px-1.5 text-sm font-medium">{t('act_title')}</h2>
        <Button size="icon-sm" variant="ghost" aria-label={t('act_close')} title={t('act_close')} onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <Activity projectId={projectId} cid={cid} />
      </div>
    </section>
  );
}

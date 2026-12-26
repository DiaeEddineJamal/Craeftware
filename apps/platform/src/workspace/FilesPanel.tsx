/*
 * The files beside a conversation (DECISIONS.md D188), in the right panel with the browser and the terminal: those
 * of the AI's copy when it has one, the project's otherwise, and the panel says which. An edit in the copy joins the
 * AI's changes: it is seen in the review and reaches the project with Apply. Nothing typed is lost: what is not
 * saved stays with its conversation while the page is open, and a file changed meanwhile is never written over
 * without a word.
 */
import { DotsThree, FileCode, FloppyDisk, Lock, MagnifyingGlass, Plus, X } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Button } from '@frescokit/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@frescokit/ui/dropdown-menu';
import { Input } from '@frescokit/ui/input';
import { cn } from '@frescokit/ui/lib/utils';
import { Loader } from '@frescokit/ui/loader';
import { Badge } from '@frescokit/ui/reui/badge';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { useFileActions } from './FileName';

const FileEditor = lazy(() => import('./FileEditor'));

/** A name asked for from the conversation; `at` tells a second click from the first. */
export type AskedFile = { name: string; at: number };
type Opened = {
  path: string;
  where: 'copy' | 'project';
  locked: 'busy' | 'core' | 'text' | null;
  kind: 'text' | 'picture' | 'other';
  content: string;
  picture?: string;
  version: string;
  line?: number;
};
type Answer = Opened | { choices: string[]; line?: number };
type Tab = { path: string; line?: { number: number; at: number } };
/** `version`: what the text was typed over. */
type Typed = { content: string; version: string };
type Kept = { tabs: Tab[]; active: string | null; typed: Record<string, Typed> };

/** What each conversation had open, for this visit. */
const kept = new Map<string, Kept>();
const NONE: Kept = { tabs: [], active: null, typed: {} };
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const isDirty = (typed: Typed | undefined, file?: Opened) =>
  !!typed && (!file || typed.content !== file.content || typed.version !== file.version);

export function FilesPanel({
  projectId,
  cid,
  asked,
  onAsked,
  onClose,
}: {
  projectId: string;
  cid?: string;
  asked: AskedFile | null;
  onAsked(): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const place = `${projectId}:${cid ?? 'new'}`;
  const [state, setState] = useState<Kept>(() => kept.get(place) ?? NONE);
  useEffect(() => void kept.set(place, state), [place, state]);
  const { tabs, active, typed } = state;
  const [finding, setFinding] = useState(false);
  const [choices, setChoices] = useState<{ names: string[]; line?: number } | null>(null);
  const keyOf = (path: string) => ['atelier-file', projectId, cid ?? '', path];
  const read = (path: string) =>
    api<Answer>(
      `/api/projects/${projectId}/atelier/file?path=${encodeURIComponent(path)}${cid ? `&conversation=${cid}` : ''}`,
    );

  const show = (path: string, line?: number) => {
    setFinding(false);
    setChoices(null);
    setState((s) => {
      const tab: Tab = { path, ...(line ? { line: { number: line, at: Date.now() } } : {}) };
      const has = s.tabs.some((x) => x.path === path);
      return {
        ...s,
        tabs: has ? s.tabs.map((x) => (x.path === path && line ? tab : x)) : [...s.tabs, tab],
        active: path,
      };
    });
  };
  // a name clicked in the conversation: the file it means, or a choice between those it can
  const ask = useMutation({
    mutationFn: read,
    onSuccess: (a) => {
      if ('choices' in a) return setChoices({ names: a.choices, line: a.line });
      qc.setQueryData(keyOf(a.path), a);
      show(a.path, a.line);
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const { mutate } = ask;
  useEffect(() => {
    if (!asked) return;
    mutate(asked.name);
    onAsked();
  }, [asked, mutate, onAsked]);

  const file = useQuery({
    queryKey: keyOf(active ?? ''),
    queryFn: async () => {
      const a = await read(active!);
      if ('choices' in a) throw new PlatformError(404, 'file_unknown');
      return a;
    },
    enabled: !!active,
    // the AI may be writing it
    refetchInterval: 4000,
    retry: false,
  });
  const f = active && file.data?.path === active ? file.data : undefined;
  const mine = active ? typed[active] : undefined;
  const dirty = isDirty(mine, f) && mine?.content !== f?.content;
  // it changed since the person started typing over it
  const moved = dirty && !!f && mine!.version !== f.version;
  const forget = (path: string) =>
    setState((s) => ({ ...s, typed: Object.fromEntries(Object.entries(s.typed).filter(([k]) => k !== path)) }));

  const save = useMutation({
    mutationFn: (v: { path: string; content: string; version: string; where: string }) =>
      api<Opened>(`/api/projects/${projectId}/atelier/file`, {
        method: 'PUT',
        body: { ...v, conversation: cid ?? null },
      }),
    onSuccess: (saved) => {
      qc.setQueryData(keyOf(saved.path), saved);
      // typed on while it was being saved: that stays, over what is there now
      setState((s) => {
        const now = s.typed[saved.path];
        if (now && now.content !== saved.content)
          return { ...s, typed: { ...s.typed, [saved.path]: { ...now, version: saved.version } } };
        return { ...s, typed: Object.fromEntries(Object.entries(s.typed).filter(([k]) => k !== saved.path)) };
      });
      toast.success(t(saved.where === 'copy' ? 'file_saved_copy' : 'file_saved'));
      if (cid) void qc.invalidateQueries({ queryKey: ['conversation', projectId, cid] });
      void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
    },
    onError: (e, v) => {
      toast.error(t(errorKey(e)));
      void qc.invalidateQueries({ queryKey: keyOf(v.path) });
    },
  });
  const canSave = dirty && !!f && !f.locked && !moved && !save.isPending;
  const doSave = (over = false) => {
    if (!f || !mine || save.isPending || f.locked || (!over && moved)) return;
    save.mutate({
      path: f.path,
      content: mine.content,
      version: over ? f.version : mine.version,
      where: f.where,
    });
  };
  // leaving the page with something typed and not saved asks first, as browsers do
  const unsaved = Object.keys(typed).length > 0;
  useEffect(() => {
    if (!unsaved) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stop);
    return () => window.removeEventListener('beforeunload', stop);
  }, [unsaved]);

  const close = (path: string) => {
    if (typed[path]) {
      const back = state;
      toast(t('file_closed_unsaved', { name: nameOf(path) }), {
        duration: 10_000,
        action: { label: t('file_undo'), onClick: () => setState(back) },
      });
    }
    setState((s) => {
      const i = s.tabs.findIndex((x) => x.path === path);
      const left = s.tabs.filter((x) => x.path !== path);
      return {
        tabs: left,
        active: s.active === path ? (left[Math.min(i, left.length - 1)]?.path ?? null) : s.active,
        typed: Object.fromEntries(Object.entries(s.typed).filter(([k]) => k !== path)),
      };
    });
  };
  const searching = finding || (!tabs.length && !choices);

  return (
    <section aria-label={t('files_title')} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        <div
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto overflow-y-hidden"
          role="group"
          aria-label={t('files_open')}
        >
          {tabs.map((x) => (
            <span
              key={x.path}
              className={cn(
                'group flex h-7 shrink-0 items-center rounded-md text-xs text-muted-foreground',
                x.path === active && !searching && !choices && 'bg-accent text-foreground',
              )}
            >
              <button
                type="button"
                title={x.path}
                aria-pressed={x.path === active && !searching && !choices}
                onClick={() => show(x.path)}
                className="flex max-w-48 items-center gap-1.5 rounded-md py-1 ps-2 pe-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span dir="ltr" className="truncate font-mono">
                  {nameOf(x.path)}
                </span>
                {typed[x.path] ? (
                  <span
                    role="img"
                    aria-label={t('file_unsaved')}
                    title={t('file_unsaved')}
                    className="size-1.5 shrink-0 rounded-full bg-primary"
                  />
                ) : null}
              </button>
              <button
                type="button"
                aria-label={t('file_close_named', { name: nameOf(x.path) })}
                onClick={() => close(x.path)}
                className="me-1 grid size-5 place-items-center rounded-sm outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden className="size-3" />
              </button>
            </span>
          ))}
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('file_find')}
          title={t('file_find')}
          aria-pressed={searching}
          onClick={() => {
            setChoices(null);
            setFinding((o) => !o);
          }}
        >
          <Plus />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label={t('files_close')} title={t('files_close')} onClick={onClose}>
          <X />
        </Button>
      </div>
      {choices ? (
        <Choices names={choices.names} onPick={(name) => show(name, choices.line)} />
      ) : searching ? (
        <Find projectId={projectId} focus={finding} onPick={(name) => mutate(name)} />
      ) : active ? (
        <>
          <FileBar
            projectId={projectId}
            cid={cid}
            path={active}
            file={f}
            canSave={canSave}
            saving={save.isPending}
            onSave={() => doSave()}
          />
          {moved ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 border-b bg-warning/10 px-3 py-2 text-xs">
              <p className="min-w-0 flex-[1_1_12rem] text-pretty">{t('file_moved')}</p>
              <Button size="xs" variant="outline" onClick={() => forget(active)}>
                {t('file_take_theirs')}
              </Button>
              {f?.locked ? null : (
                <Button size="xs" onClick={() => doSave(true)}>
                  {t('file_keep_mine')}
                </Button>
              )}
            </div>
          ) : null}
          {file.error && !f ? (
            <p className="p-6 text-sm text-pretty text-muted-foreground">{t(errorKey(file.error))}</p>
          ) : !f ? (
            <Loader className="py-24" />
          ) : f.kind === 'picture' ? (
            <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-4">
              <img src={f.picture} alt={nameOf(f.path)} className="max-h-full max-w-full object-contain" />
            </div>
          ) : f.kind === 'other' ? (
            <p className="p-6 text-sm text-muted-foreground">{t('file_binary')}</p>
          ) : (
            <div className="min-h-0 flex-1" dir="ltr">
              <Suspense fallback={<Loader className="py-24" />}>
                <FileEditor
                  key={active}
                  path={`sinopis/${place.replace(':', '/')}/${active}`}
                  value={mine?.content ?? f.content}
                  readOnly={f.locked ? t(`file_locked_${f.locked}`) : undefined}
                  line={tabs.find((x) => x.path === active)?.line}
                  onChange={(content) => {
                    // the editor tells of a new version it was given too, before this page has drawn it: not typing
                    const there = qc.getQueryData<Opened>(keyOf(active)) ?? f;
                    if (there.locked) return;
                    setState((s) => {
                      const was = s.typed[active];
                      // typed back to what is there: nothing to save
                      if (content === there.content)
                        return was
                          ? { ...s, typed: Object.fromEntries(Object.entries(s.typed).filter(([k]) => k !== active)) }
                          : s;
                      const version = was?.version ?? there.version;
                      return { ...s, typed: { ...s.typed, [active]: { content, version } } };
                    });
                  }}
                  onSave={() => canSave && doSave()}
                />
              </Suspense>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}

/** The open file: its path, whose version it is, Save, and the rest in a menu. */
function FileBar({
  projectId,
  cid,
  path,
  file,
  canSave,
  saving,
  onSave,
}: {
  projectId: string;
  cid?: string;
  path: string;
  file?: Opened;
  canSave: boolean;
  saving: boolean;
  onSave(): void;
}) {
  const { t } = useI18n();
  const actions = useFileActions({ projectId, cid }, path);
  return (
    <div className="flex min-h-11 items-center gap-2 border-b px-3 py-1.5">
      <code dir="ltr" title={path} className="min-w-0 flex-1 truncate text-start text-xs text-muted-foreground">
        {path}
      </code>
      {file?.locked === 'busy' || file?.locked === 'core' ? (
        <Badge variant="outline" title={t(`file_locked_${file.locked}`)}>
          <Lock />
          {t('file_read_only')}
        </Badge>
      ) : null}
      {file ? (
        <Badge variant="outline" title={t(file.where === 'copy' ? 'file_of_copy_lead' : 'file_of_project_lead')}>
          {t(file.where === 'copy' ? 'file_of_copy' : 'file_of_project')}
        </Badge>
      ) : null}
      {file?.kind === 'text' && !file.locked ? (
        <Button size="sm" disabled={!canSave || saving} onClick={onSave}>
          <FloppyDisk />
          {t('save')}
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger>
          <button
            type="button"
            aria-label={t('file_more')}
            title={t('file_more')}
            className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <DotsThree aria-hidden weight="bold" className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {actions.map((a) => (
            <DropdownMenuItem key={a.key} onSelect={a.run}>
              {a.icon}
              {a.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const ROW =
  'flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring';

function Rows({ names, onPick }: { names: string[]; onPick(name: string): void }) {
  return (
    <ul className="grid gap-0.5">
      {names.map((n) => (
        <li key={n} className="min-w-0">
          <button type="button" onClick={() => onPick(n)} className={ROW}>
            <FileCode aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span dir="ltr" className="truncate font-mono">
              {n}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Several files a name can mean. */
function Choices({ names, onPick }: { names: string[]; onPick(name: string): void }) {
  const { t } = useI18n();
  return (
    <div className="grid content-start gap-2 overflow-y-auto p-3">
      <p className="px-2 pt-1 text-sm">{t('file_which')}</p>
      <Rows names={names} onPick={onPick} />
    </div>
  );
}

/** A file found by a few letters of its name. */
function Find({ projectId, focus, onPick }: { projectId: string; focus: boolean; onPick(name: string): void }) {
  const { t } = useI18n();
  const [words, setWords] = useState('');
  const q = words.trim();
  const found = useQuery({
    queryKey: ['atelier-paths', projectId, q],
    queryFn: () => api<string[]>(`/api/projects/${projectId}/atelier/paths?q=${encodeURIComponent(q)}`),
    enabled: q.length > 0,
    placeholderData: (before) => before,
  });
  const names = q ? (found.data ?? []) : [];
  return (
    <div className="grid content-start gap-2 overflow-y-auto p-3">
      <Input
        // only when it was asked for: the message box keeps the cursor otherwise
        autoFocus={focus}
        icon={<MagnifyingGlass />}
        placeholder={t('file_find')}
        aria-label={t('file_find')}
        value={words}
        onChange={(e) => setWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && names[0]) onPick(names[0]);
        }}
      />
      {names.length ? (
        <Rows names={names} onPick={onPick} />
      ) : (
        <p role="status" className="px-2 text-xs text-pretty text-muted-foreground">
          {t(q && found.isSuccess ? 'file_none_found' : 'file_find_hint')}
        </p>
      )}
    </div>
  );
}

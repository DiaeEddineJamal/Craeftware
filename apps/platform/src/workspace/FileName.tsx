/*
 * A file's name in the conversation, which opens it beside it (DECISIONS.md D188): a click shows it in the Files
 * panel, a right-click offers the person's own editor, its folder, its path, and to name it in the message.
 */
import { At, Copy, FileCode, FolderOpen, PencilLine } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { ReplyFiles } from '@craeftware/ui/agents/reply-markdown';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@craeftware/ui/context-menu';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { draftKey, updateDraft } from './drafts';

type Files = { projectId: string; cid?: string; open(name: string): void };
const Ctx = createContext<Files | null>(null);

/** The code editor this computer has, by name; null when it has none Sinopis knows. */
export const useEditorName = () =>
  useQuery({
    queryKey: ['editor'],
    queryFn: () => api<{ name: string | null }>('/api/editor'),
    staleTime: 5 * 60_000,
  }).data?.name ?? null;

export function FilesProvider({
  projectId,
  cid,
  onOpen,
  children,
}: {
  projectId: string;
  cid?: string;
  onOpen(name: string): void;
  children: ReactNode;
}) {
  const files = useMemo(() => ({ projectId, cid, open: onOpen }), [projectId, cid, onOpen]);
  const draw = useCallback((name: string, drawn: ReactNode) => <FileName name={name}>{drawn}</FileName>, []);
  return (
    <Ctx.Provider value={files}>
      <ReplyFiles.Provider value={draw}>{children}</ReplyFiles.Provider>
    </Ctx.Provider>
  );
}

/** What can be done with a file besides reading it here. */
export function useFileActions({ projectId, cid }: Pick<Files, 'projectId' | 'cid'>, name: string) {
  const { t } = useI18n();
  const editor = useEditorName();
  const path = name.replace(/:\d+(?:[-:–]\d+)*$/, '');
  const openIn = (where: 'editor' | 'folder') =>
    void api(`/api/projects/${projectId}/atelier/file/open`, {
      body: { path: name, conversation: cid ?? null, in: where },
    }).catch((e) => toast.error(t(errorKey(e))));
  return [
    ...(editor
      ? [{ key: 'editor', icon: <PencilLine />, label: t('file_in_editor', { editor }), run: () => openIn('editor') }]
      : []),
    { key: 'folder', icon: <FolderOpen />, label: t('file_in_folder'), run: () => openIn('folder') },
    {
      key: 'copy',
      icon: <Copy />,
      label: t('file_copy_path'),
      run: () =>
        void navigator.clipboard.writeText(path).then(
          () => toast.success(t('copied')),
          () => toast.error(t('error_server')),
        ),
    },
    {
      key: 'mention',
      icon: <At />,
      label: t('file_mention'),
      run: () => {
        const said = /\s/.test(path) ? `@"${path}"` : `@${path}`;
        updateDraft(draftKey(projectId, cid), (d) => ({ text: `${d.text}${/\S$/.test(d.text) ? ' ' : ''}${said} ` }));
      },
    },
  ];
}

export function FileName({ name, children }: { name: string; children: ReactNode }) {
  const files = useContext(Ctx);
  // where no files are shown (a conversation drawn elsewhere), a name is words
  return files ? <Named files={files} name={name} drawn={children} /> : <>{children}</>;
}

function Named({ files, name, drawn }: { files: Files; name: string; drawn: ReactNode }) {
  const { t } = useI18n();
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button
          type="button"
          title={t('file_open_named', { name })}
          onClick={() => files.open(name)}
          className="inline max-w-full cursor-pointer rounded-md text-start underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {drawn}
        </button>
      </ContextMenuTrigger>
      <Menu files={files} name={name} />
    </ContextMenu>
  );
}

function Menu({ files, name }: { files: Files; name: string }) {
  const { t } = useI18n();
  const actions = useFileActions(files, name);
  return (
    <ContextMenuContent>
      <ContextMenuItem icon={<FileCode />} onSelect={() => files.open(name)}>
        {t('file_open')}
      </ContextMenuItem>
      {actions.map((a) => (
        <ContextMenuItem key={a.key} icon={a.icon} onSelect={a.run}>
          {a.label}
        </ContextMenuItem>
      ))}
    </ContextMenuContent>
  );
}

/*
 * The code tab (BRIEF §4.1, §2.2): the project's files as a tree, Monaco for light edits, and
 * "Open in VS Code" for real work. core/ and the fingerprinted files are read-only (the server
 * refuses to write them too); the client's files save with Ctrl+S or the button.
 */
import Editor from '@monaco-editor/react';
import { FloppyDisk, Lock } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@frescokit/ui/button';
import { Loader } from '@frescokit/ui/loader';
import { FileTree, FileTreeFile, FileTreeFolder } from '@frescokit/ui/motion/file-tree';
import { Badge } from '@frescokit/ui/reui/badge';
import { toast } from '@frescokit/ui/toast';
import { useTheme } from '@frescokit/ui/theme/theme';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { languageOf } from './monaco';
import { CodeBlock } from '@frescokit/ui/rare/code-block';
import { FRESCOKIT_ACCENT } from '@frescokit/ui/theme/brand';

/** Prism's name for a file's language (the code block), from Monaco's. */
const prismLanguage = (file: string) =>
  ({ typescript: 'tsx', html: 'markup', shell: 'bash', dockerfile: 'docker', plaintext: 'text' })[languageOf(file)] ??
  languageOf(file);

type Entry = { path: string; dir: boolean; readOnly: boolean };
type FileContent = { path: string; readOnly: boolean; binary: boolean; content: string };

const EXPANDED = ['custom'];

function Tree({ entries, prefix }: { entries: Entry[]; prefix: string }): ReactNode {
  const level = entries.filter((e) => {
    const rest = prefix ? e.path.slice(prefix.length + 1) : e.path;
    return (!prefix || e.path.startsWith(prefix + '/')) && rest && !rest.includes('/');
  });
  return level.map((e) => {
    const name = e.path.split('/').pop()!;
    return e.dir ? (
      <FileTreeFolder key={e.path} value={e.path} name={name}>
        {Tree({ entries, prefix: e.path })}
      </FileTreeFolder>
    ) : (
      <FileTreeFile
        key={e.path}
        value={e.path}
        name={name}
        icon={e.readOnly ? <Lock className="size-3.5" /> : undefined}
      />
    );
  });
}

export default function CodeTab({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const { dark } = useTheme();
  const qc = useQueryClient();
  const files = useQuery({
    queryKey: ['files', projectId],
    queryFn: () => api<Entry[]>(`/api/projects/${projectId}/files`),
  });
  const [selected, setSelected] = useState<string | null>('custom/hooks.ts');
  const isFile = !!selected && !!files.data?.some((f) => f.path === selected && !f.dir);
  const file = useQuery({
    queryKey: ['file', projectId, selected],
    queryFn: () => api<FileContent>(`/api/projects/${projectId}/file?path=${encodeURIComponent(selected!)}`),
    enabled: isFile,
  });
  // unsaved changes, per file: switching files keeps them
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = selected ? drafts[selected] : undefined;
  const dirty = draft !== undefined && draft !== file.data?.content;

  const save = useMutation({
    mutationFn: (v: { path: string; content: string }) =>
      api(`/api/projects/${projectId}/file`, { method: 'PUT', body: v }),
    onSuccess: (_r, v) => {
      qc.setQueryData<FileContent>(['file', projectId, v.path], (old) => old && { ...old, content: v.content });
      setDrafts(({ [v.path]: _saved, ...rest }) => rest);
      toast.success(t('file_saved'));
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const canSave = dirty && !file.data?.readOnly && !save.isPending;
  const doSave = () => {
    if (selected && draft !== undefined) save.mutate({ path: selected, content: draft });
  };
  // Monaco's Ctrl+S is registered once: it reads the latest state through a ref
  const latest = useRef({ canSave, doSave });
  useEffect(() => {
    latest.current = { canSave, doSave };
  });

  if (files.isPending) return <Loader className="py-24" />;
  if (files.error) return <p className="p-6 text-destructive">{t(errorKey(files.error))}</p>;

  return (
    <div className="flex min-h-[32rem] flex-1">
      {/* file paths read left to right in every language */}
      <div className="w-64 shrink-0 overflow-auto border-e py-2" dir="ltr">
        <FileTree
          value={selected}
          onValueChange={setSelected}
          defaultExpandedIds={EXPANDED}
          ariaLabel={t('files')}
          classNames={{ item: 'text-xs' }}
        >
          {Tree({ entries: files.data, prefix: '' })}
        </FileTree>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b px-3 py-2 text-sm">
          <code className="min-w-0 flex-1 truncate text-xs" dir="ltr">
            {selected}
          </code>
          {file.data?.readOnly ? (
            <Badge variant="outline" title={t('core_read_only_lead')}>
              <Lock />
              {t('core_read_only')}
            </Badge>
          ) : null}
          {file.data && !file.data.readOnly ? (
            <Button size="sm" disabled={!canSave} onClick={doSave}>
              <FloppyDisk />
              {t('save')}
            </Button>
          ) : null}
        </div>
        {!isFile ? (
          <p className="p-6 text-sm text-muted-foreground">{t('choose_file')}</p>
        ) : file.isPending ? (
          <Loader className="py-24" />
        ) : file.error ? (
          <p className="p-6 text-destructive">{t(errorKey(file.error))}</p>
        ) : file.data.binary ? (
          <p className="p-6 text-sm text-muted-foreground">{t('file_binary')}</p>
        ) : file.data.readOnly ? (
          // the core, read-only: Rare UI's code block (D100) instead of an editor that can't be typed in
          <div className="min-h-0 flex-1 overflow-auto p-4">
            <CodeBlock
              key={selected}
              code={file.data.content}
              language={prismLanguage(selected!)}
              filename={selected!}
              accent={FRESCOKIT_ACCENT}
              showHeader={false}
              labels={{ copy: t('copy_code'), copied: t('copied'), code: t('code_word') }}
            />
          </div>
        ) : (
          <div className="min-h-0 flex-1" dir="ltr">
            <Editor
              key={selected}
              path={selected!}
              language={languageOf(selected!)}
              value={draft ?? file.data.content}
              theme={dark ? 'vs-dark' : 'vs'}
              onChange={(v) => setDrafts((d) => ({ ...d, [selected!]: v ?? '' }))}
              onMount={(editor, monaco) =>
                editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
                  if (latest.current.canSave) latest.current.doSave();
                })
              }
              options={{
                readOnly: file.data.readOnly,
                readOnlyMessage: { value: t('core_read_only_lead') },
                minimap: { enabled: false },
                fontSize: 13,
                scrollBeyondLastLine: false,
                automaticLayout: true,
              }}
              loading={<Loader />}
            />
          </div>
        )}
      </div>
    </div>
  );
}

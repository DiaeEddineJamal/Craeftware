/*
 * Monaco on one file, for the code tab and Sinopis's Files panel (DECISIONS.md D188): Ctrl+S saves, a line can be
 * shown. Loaded on demand, as Monaco is large.
 */
import Editor from '@monaco-editor/react';
import type { editor } from 'monaco-editor';
import { useEffect, useRef, useState } from 'react';
import { Loader } from '@craeftware/ui/loader';
import { useTheme } from '@craeftware/ui/theme/theme';
import { languageOf } from './monaco';

export default function FileEditor({
  path,
  value,
  readOnly,
  line,
  onChange,
  onSave,
}: {
  /** The editor's own name for the file: two places never share one. */
  path: string;
  value: string;
  /** Why it cannot be typed in, said when the person tries. */
  readOnly?: string;
  /** The line to bring into view; `at` tells a second visit to it from the first. */
  line?: { number: number; at: number };
  onChange(value: string): void;
  onSave(): void;
}) {
  const { dark } = useTheme();
  const [mounted, setMounted] = useState<editor.IStandaloneCodeEditor | null>(null);
  // Ctrl+S is registered once: it calls the latest save
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  });
  useEffect(() => {
    if (!mounted || !line) return;
    mounted.revealLineInCenter(line.number);
    mounted.setPosition({ lineNumber: line.number, column: 1 });
    const marked = mounted.createDecorationsCollection([
      {
        range: { startLineNumber: line.number, endLineNumber: line.number, startColumn: 1, endColumn: 1 },
        options: { isWholeLine: true, className: 'fk-line-shown' },
      },
    ]);
    return () => marked.clear();
  }, [mounted, line]);
  return (
    <Editor
      path={path}
      language={languageOf(path)}
      value={value}
      theme={dark ? 'vs-dark' : 'vs'}
      onChange={(v) => onChange(v ?? '')}
      onMount={(e, monaco) => {
        e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => save.current());
        setMounted(e);
      }}
      options={{
        readOnly: !!readOnly,
        ...(readOnly ? { readOnlyMessage: { value: readOnly } } : {}),
        minimap: { enabled: false },
        fontSize: 13,
        scrollBeyondLastLine: false,
        automaticLayout: true,
      }}
      loading={<Loader />}
    />
  );
}

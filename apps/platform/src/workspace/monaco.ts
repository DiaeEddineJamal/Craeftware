/*
 * Monaco, bundled with the platform instead of fetched from a CDN (a local tool, D44), with its
 * language workers. Imported only by the code tab, which loads on demand.
 */
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import CssWorker from 'monaco-editor/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === 'json') return new JsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker();
    if (label === 'html') return new HtmlWorker();
    if (label === 'typescript' || label === 'javascript') return new TsWorker();
    return new EditorWorker();
  },
};
loader.config({ monaco });

// The editor can't see a project's installed packages, so type errors would be noise here: syntax
// errors stay, and the project's own build checks the types.
for (const defaults of [monaco.typescript.typescriptDefaults, monaco.typescript.javascriptDefaults])
  defaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });

/** Monaco's language for a file, by its name. */
export function languageOf(file: string): string {
  const name = file.split('/').pop() ?? '';
  if (name === 'Dockerfile') return 'dockerfile';
  if (name === 'pre-commit' || name.endsWith('.sh')) return 'shell';
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  return (
    {
      ts: 'typescript',
      tsx: 'typescript',
      mts: 'typescript',
      js: 'javascript',
      mjs: 'javascript',
      cjs: 'javascript',
      json: 'json',
      md: 'markdown',
      yml: 'yaml',
      yaml: 'yaml',
      css: 'css',
      html: 'html',
    }[ext] ?? 'plaintext'
  );
}

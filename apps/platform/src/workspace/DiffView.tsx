/*
 * A unified diff, shown by the upgrades view and the AI's proposals: one beUI File Diff per file
 * (D122; packages/ui/src/agents/file-diff.tsx), with its +/- counts, both line numbers, the hunk
 * headers, syntax colours, a copy button, and a fold per file.
 */
import { useI18n } from '@/i18n/i18n';
import type { AgentCodeLanguage } from '@craeftware/ui/agents/agent-code';
import { FileDiff, type FileDiffLine, type FileDiffProps } from '@craeftware/ui/agents/file-diff';

export type Row = {
  kind: 'ctx' | 'add' | 'del' | 'hunk';
  text: string;
  /** The line's number on its side: the new file's for context and additions, the old one's for removals. */
  num: number | null;
  oldNum: number | null;
  newNum: number | null;
};
/** `binary`: git only says the file differs (an image, a font); it has no lines to show. */
type ParsedFile = { name: string; rows: Row[]; binary?: boolean };

/** git's own lines around a file's diff: its header, modes, renames, and the missing-newline note. */
const GIT_HEADER =
  /^(diff |index |(new|deleted) file mode |(old|new) mode |similarity index |dissimilarity index |rename (from|to) |copy (from|to) |\\ No newline)/;

/** Splits a unified diff into files and numbered rows. */
export function parseDiff(diff: string): ParsedFile[] {
  const files: ParsedFile[] = [];
  let file: ParsedFile | null = null;
  let oldN = 0;
  let newN = 0;
  // lines the current hunk still holds on each side (its @@ -a,b +c,d header): while some are left, a
  // line starting "--- " or "+++ " is a removed "-- …" or added "++ …" line, not a new file's header
  let oldLeft = 0;
  let newLeft = 0;
  // the final newline ends the last line; it is not a line of its own
  for (const line of diff.replace(/\r?\n$/, '').split(/\r?\n/)) {
    const inHunk = (oldLeft > 0 || newLeft > 0) && /^[-+ ]|^$/.test(line);
    if (!inHunk && GIT_HEADER.test(line)) continue;
    // a binary file has no ---/+++ lines: its name is in git's note, the b/ side unless it was deleted
    const binary = /^Binary files (.+) and (.+) differ$/.exec(line);
    if (binary) {
      const [, from = '', to = ''] = binary;
      const name = to === '/dev/null' ? from.replace(/^a\//, '') : to.replace(/^b\//, '');
      // a --- line from the same file came first only if git printed one; otherwise start a new file
      if (file && !file.rows.length && file.name === name) file.binary = true;
      else files.push({ name, rows: [], binary: true });
      file = null;
      continue;
    }
    if (!inHunk && line.startsWith('--- ')) {
      file = { name: line.slice(4).replace(/^a\//, ''), rows: [] };
      files.push(file);
      continue;
    }
    if (!inHunk && line.startsWith('+++ ')) {
      const name = line.slice(4).replace(/^b\//, '');
      if (file && name !== '/dev/null') file.name = name;
      continue;
    }
    if (!file) {
      file = { name: '', rows: [] };
      files.push(file);
    }
    const hunk = inHunk ? null : /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?/.exec(line);
    if (hunk) {
      oldN = Number(hunk[1]);
      newN = Number(hunk[3]);
      oldLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
      newLeft = hunk[4] === undefined ? 1 : Number(hunk[4]);
      file.rows.push({ kind: 'hunk', text: line, num: null, oldNum: null, newNum: null });
    } else if (line.startsWith('+')) {
      file.rows.push({ kind: 'add', text: line.slice(1), num: newN, oldNum: null, newNum: newN });
      newN++;
      newLeft--;
    } else if (line.startsWith('-')) {
      file.rows.push({ kind: 'del', text: line.slice(1), num: oldN, oldNum: oldN, newNum: null });
      oldN++;
      oldLeft--;
    } else if (line || file.rows.length) {
      file.rows.push({ kind: 'ctx', text: line.slice(1), num: newN, oldNum: oldN, newNum: newN });
      oldN++;
      newN++;
      oldLeft--;
      newLeft--;
    }
  }
  return files.filter((f) => f.rows.length || f.name || f.binary);
}

const TYPE = { ctx: 'context', add: 'added', del: 'removed', hunk: 'hunk' } as const;

/** The highlighter's language for a file name; anything it does not load stays plain. */
export function diffLanguage(name: string): AgentCodeLanguage {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  if (ext === 'tsx' || ext === 'jsx') return 'tsx';
  if (['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'].includes(ext)) return 'typescript';
  if (ext === 'json') return 'json';
  if (['sh', 'bash', 'zsh'].includes(ext)) return 'bash';
  if (['html', 'htm'].includes(ext)) return 'html';
  if (['css', 'scss', 'java', 'php'].includes(ext)) return ext as AgentCodeLanguage;
  if (['py', 'pyi'].includes(ext)) return 'python';
  return 'text';
}

/** A file's rows as File Diff lines. */
export function diffLines(rows: Row[]): FileDiffLine[] {
  return rows.map((r, i) => ({
    id: String(i),
    type: TYPE[r.kind],
    oldLine: r.oldNum ?? undefined,
    newLine: r.newNum ?? undefined,
    content: r.text,
  }));
}

/** A unified diff, its added and removed lines marked; its lines can be pointed at (D150, DiffNotes.tsx). */
export function DiffView({ diff, ...lines }: { diff: string } & Pick<FileDiffProps, 'lineProps' | 'afterLine'>) {
  const { t } = useI18n();
  const files = parseDiff(diff);
  const labels = {
    changes: t('diff_changes'),
    copy: t('diff_copy'),
    copied: t('copied'),
    applying: t('diff_applying'),
    applied: t('diff_applied'),
  };
  return (
    <div className="flex flex-col gap-3">
      {files.map((f, i) => (
        <FileDiff
          key={i}
          file={f.name || t('diff_untitled')}
          lines={f.binary ? [{ id: 'binary', type: 'hunk', content: t('diff_binary') }] : diffLines(f.rows)}
          status="complete"
          showStatus={false}
          defaultOpen
          maxHeight={448}
          language={diffLanguage(f.name)}
          copyText={
            f.binary ? f.name : f.rows.map((r) => (r.kind === 'hunk' ? r.text : `${MARK[r.kind]}${r.text}`)).join('\n')
          }
          labels={labels}
          {...(f.binary ? {} : lines)}
        />
      ))}
    </div>
  );
}

export const MARK = { ctx: ' ', add: '+', del: '-' } as const;

import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/i18n/i18n';
import { DiffView, diffLanguage, diffLines, parseDiff } from './DiffView';

// the highlighter stays loading: code shows plain (happy-dom cannot read shiki's inlined wasm)
vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));

const DIFF = ['--- a/core/server.ts', '+++ b/core/server.ts', '@@ -1,2 +1,2 @@', ' keep', '-old', '+new'].join('\n');

describe('a unified diff', () => {
  it('splits files and numbers their lines', () => {
    const [file] = parseDiff(DIFF);
    expect(file!.name).toBe('core/server.ts');
    expect(file!.rows.map((r) => [r.kind, r.num])).toEqual([
      ['hunk', null],
      ['ctx', 1],
      ['del', 2],
      ['add', 2],
    ]);
  });

  it('leaves out git’s header lines and the final newline', () => {
    const added = [
      'diff --git a/AI.md b/AI.md',
      'new file mode 100644',
      'index 0000000..e69de29',
      '--- /dev/null',
      '+++ b/AI.md',
      '@@ -0,0 +1 @@',
      '+outside custom',
      '\\ No newline at end of file',
      '',
    ].join('\n');
    const files = parseDiff(added);
    expect(files.map((f) => f.name)).toEqual(['AI.md']);
    expect(files[0]!.rows.map((r) => r.kind)).toEqual(['hunk', 'add']);
  });

  it('reads a removed "-- …" or added "++ …" line inside a hunk as a line, not a new file (D122)', () => {
    const sql = [
      'diff --git a/db/seed.sql b/db/seed.sql',
      'index 1111111..2222222 100644',
      '--- a/db/seed.sql',
      '+++ b/db/seed.sql',
      '@@ -1,3 +1,3 @@',
      ' select 1;',
      '--- old comment',
      '+++ new counter',
      ' select 2;',
      '--- a/next.ts',
      '+++ b/next.ts',
      '@@ -1 +1 @@',
      '-a',
      '+b',
    ].join('\n');
    const files = parseDiff(sql);
    expect(files.map((f) => f.name)).toEqual(['db/seed.sql', 'next.ts']);
    expect(files[0]!.rows.map((r) => [r.kind, r.text, r.oldNum, r.newNum])).toEqual([
      ['hunk', '@@ -1,3 +1,3 @@', null, null],
      ['ctx', 'select 1;', 1, 1],
      ['del', '-- old comment', 2, null],
      ['add', '++ new counter', null, 2],
      ['ctx', 'select 2;', 3, 3],
    ]);
    expect(files[1]!.rows.map((r) => r.kind)).toEqual(['hunk', 'del', 'add']);
  });

  it('names a binary file from git’s note and gives it no rows, even after a text file (D122)', () => {
    const diff = [
      ...DIFF.split('\n'),
      'diff --git a/hero.png b/hero.png',
      'new file mode 100644',
      'index 0000000..1b2c3d4',
      'Binary files /dev/null and b/hero.png differ',
      'diff --git a/old.woff2 b/old.woff2',
      'deleted file mode 100644',
      'index 1b2c3d4..0000000',
      'Binary files a/old.woff2 and /dev/null differ',
      '',
    ].join('\n');
    const files = parseDiff(diff);
    expect(files.map((f) => [f.name, f.rows.length, !!f.binary])).toEqual([
      ['core/server.ts', 4, false],
      ['hero.png', 0, true],
      ['old.woff2', 0, true],
    ]);
  });

  it('shows a binary file by name with a note, not as an unnamed file of mangled text (D122)', () => {
    const { container, getByText, queryByText } = render(
      <I18nProvider>
        <DiffView
          diff={
            'diff --git a/hero.png b/hero.png\nnew file mode 100644\nBinary files /dev/null and b/hero.png differ\n'
          }
        />
      </I18nProvider>,
    );
    expect(container.querySelectorAll('[data-slot="file-diff"]')).toHaveLength(1);
    expect(getByText('hero.png')).toBeTruthy();
    expect(queryByText(/inary files/)).toBeNull();
    expect(container.querySelector('[data-kind="hunk"]')!.textContent).toMatch(/\S/);
  });

  it('gives File Diff both line numbers: the old file’s and the new one’s', () => {
    const [file] = parseDiff(DIFF);
    expect(diffLines(file!.rows).map((l) => [l.type, l.oldLine, l.newLine])).toEqual([
      ['hunk', undefined, undefined],
      ['context', 1, 1],
      ['removed', 2, undefined],
      ['added', undefined, 2],
    ]);
  });

  it('highlights the languages it loads, and keeps the rest plain', () => {
    expect(diffLanguage('src/App.tsx')).toBe('tsx');
    expect(diffLanguage('core/server.ts')).toBe('typescript');
    expect(diffLanguage('package.json')).toBe('json');
    for (const [name, language] of [
      ...[
        ['styles.css', 'css'],
        ['index.html', 'html'],
        ['A.java', 'java'],
        ['view.blade.php', 'php'],
        ['a.py', 'python'],
      ],
      ...[['a.xyz', 'text']],
    ])
      expect(diffLanguage(name!)).toBe(language);
  });

  it('draws each file as beUI’s File Diff: added and removed lines marked, counted, context plain (D122)', () => {
    const { container, getByText, getByRole } = render(
      <I18nProvider>
        <DiffView diff={DIFF} />
      </I18nProvider>,
    );
    expect(container.querySelector('[data-slot="file-diff"]')).toBeTruthy();
    const row = (kind: string) => container.querySelector(`[data-kind="${kind}"]`)!;
    expect(row('removed').className).toContain('bg-destructive');
    expect(row('added').className).toContain('bg-success');
    expect(row('context').className).not.toMatch(/bg-(success|destructive)/);
    expect(row('hunk').textContent).toBe('@@ -1,2 +1,2 @@');
    expect(row('removed').textContent).toContain('old');
    expect(getByText('core/server.ts')).toBeTruthy();
    expect(getByText('+1')).toBeTruthy();
    expect(getByText('−1')).toBeTruthy();
    // the line viewport scrolls with the keyboard, and each file folds from its header
    expect(container.querySelector('[data-slot="file-diff-viewport"]')!.getAttribute('tabindex')).toBe('0');
    const header = getByRole('button', { name: /core\/server\.ts/ });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('a job’s log', () => {
  it('can go away even where scrolling returns a Promise', async () => {
    const { JobLog } = await import('@/jobs');
    const original = Element.prototype.scrollTo;
    Element.prototype.scrollTo = (() => Promise.resolve()) as never;
    try {
      const { rerender, unmount } = render(
        <I18nProvider>
          <JobLog lines={['$ npm install']} />
        </I18nProvider>,
      );
      rerender(
        <I18nProvider>
          <JobLog lines={['$ npm install', 'added 3 packages']} />
        </I18nProvider>,
      );
      expect(() => unmount()).not.toThrow();
    } finally {
      Element.prototype.scrollTo = original;
    }
    // the code block and its highlighter load on first use: slow while the whole suite runs at once
  }, 90_000);
});

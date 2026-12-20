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
    expect(diffLanguage('styles.css')).toBe('text');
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

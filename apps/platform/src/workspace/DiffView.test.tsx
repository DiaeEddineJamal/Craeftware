import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DiffView, parseDiff } from './DiffView';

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

  it('marks added and removed lines, counts them, and keeps context plain', () => {
    const { container, getByText } = render(<DiffView diff={DIFF} />);
    const code = (kind: string) => container.querySelector(`code[data-kind="${kind}"]`)!.className;
    expect(code('del')).toContain('text-destructive');
    expect(code('add')).toContain('text-success');
    expect(code('ctx')).toContain('text-foreground');
    expect(getByText('core/server.ts')).toBeTruthy();
    expect(getByText('+1')).toBeTruthy();
    expect(getByText('−1')).toBeTruthy();
  });
});

describe('a job’s log', () => {
  it('can go away even where scrolling returns a Promise', async () => {
    const { JobLog } = await import('@/jobs');
    const { I18nProvider } = await import('@/i18n/i18n');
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

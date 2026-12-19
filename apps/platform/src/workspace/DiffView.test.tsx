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
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = () => Promise.resolve() as never;
    try {
      const { rerender, unmount } = render(<JobLog lines={['$ npm install']} />);
      rerender(<JobLog lines={['$ npm install', 'added 3 packages']} />);
      expect(() => unmount()).not.toThrow();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

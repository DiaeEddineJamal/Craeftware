import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DiffView } from './UpgradesTab';

describe('the upgrade diff', () => {
  it('marks added and removed lines, and keeps headers and context plain', () => {
    const { container } = render(
      <DiffView
        diff={['--- a/core/server.ts', '+++ b/core/server.ts', '@@ -1,2 +1,2 @@', ' keep', '-old', '+new'].join('\n')}
      />,
    );
    const lines = [...container.querySelectorAll('code')];
    const cls = (text: string) => lines.find((l) => l.textContent === text)!.className;
    expect(cls('-old')).toContain('text-destructive');
    expect(cls('+new')).toContain('text-success');
    expect(cls('--- a/core/server.ts')).toContain('font-semibold');
    expect(cls(' keep')).toContain('text-foreground');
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

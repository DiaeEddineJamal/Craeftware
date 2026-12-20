/* The AI's reply (D116): a markdown table is drawn as a table, its columns aligned as the rule says. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StreamingResponse } from './streaming-response';

const labels = {
  copy: 'Copy',
  copied: 'Copied',
  copyCode: 'Copy code',
  code: 'Code',
  retry: 'Retry',
  good: 'Good',
  bad: 'Bad',
};

afterEach(cleanup);

describe('a reply with a table', () => {
  it('draws the header, the rows and the alignment, not the pipes', () => {
    const text =
      'Sales by month:\n| Month | Sales |\n|---|---:|\n| January | 120 |\n| **March** | 143 |\n\nThat is all.';
    const { container } = render(<StreamingResponse text={text} status="done" actions={false} labels={labels} />);
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Month', 'Sales']);
    const cells = screen.getAllByRole('cell');
    expect(cells.map((c) => c.textContent)).toEqual(['January', '120', 'March', '143']);
    expect(cells[1]!.className).toContain('text-end');
    expect(screen.getByText('March').closest('strong')).toBeTruthy();
    expect(container.textContent).not.toContain('|');
    expect(container.textContent).toContain('That is all.');
  });
});

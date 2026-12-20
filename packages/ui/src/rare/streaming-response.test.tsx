/* The AI's reply (D116): a markdown table is drawn as a table, its columns aligned as the rule says. */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StreamingResponse } from './streaming-response';

// the highlighter stays loading: code shows plain (happy-dom cannot read shiki's inlined wasm)
vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));

const labels = {
  copy: 'Copy',
  copied: 'Copied',
  copyCode: 'Copy code',
  code: 'Code',
  codeWriting: 'Writing',
  codeReady: 'Ready',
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

describe('a reply with code (D122)', () => {
  it("shows a fenced block in beUI's Code Block: its language, its lines, Ready, and a copy button", () => {
    const text = 'Run this:\n```ts\nconst a = 1;\nconst b = 2;\n```\nDone.';
    const { container } = render(<StreamingResponse text={text} status="done" actions={false} labels={labels} />);
    const block = container.querySelector('[data-slot="code-block"]')!;
    expect(block).toBeTruthy();
    expect(block.getAttribute('data-state')).toBe('complete');
    expect(block.textContent).toContain('ts');
    expect(block.textContent).toContain('const a = 1;');
    expect(block.textContent).toContain('Ready');
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy();
    expect(container.textContent).toContain('Done.');
  });

  it('marks a block still being written as Writing', async () => {
    const text = '```bash\nnpm install';
    const { container } = render(<StreamingResponse text={text} status="streaming" actions={false} labels={labels} />);
    // the reveal shows words over a few frames; the block that holds the caret is the one being written
    await waitFor(() => expect(container.querySelector('[data-slot="code-block"]')?.textContent).toContain('npm'));
    expect(container.querySelector('[data-slot="code-block"]')!.getAttribute('data-state')).toBe('streaming');
    expect(container.textContent).toContain('Writing');
  });
});

describe("a fence's language", () => {
  it('maps to what the highlighter loads, else plain', async () => {
    const { codeLanguage } = await import('./streaming-response');
    expect(codeLanguage('tsx')).toBe('tsx');
    expect(codeLanguage('JS')).toBe('typescript');
    expect(codeLanguage('sh')).toBe('bash');
    expect(codeLanguage('json')).toBe('json');
    expect(codeLanguage('python')).toBe('text');
  });
});

/* Forge's replies drawn inside beUI's Streaming Response (D133): tables, code in beUI's Code Block, lists,
 * safe links, paths and mentions, and the streaming rules; with Streaming Response's new `contentStyles`
 * and `rating`. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { codeLanguage, parseReply, ReplyMarkdown } from './reply-markdown';
import { StreamingResponse } from './streaming-response';

// the highlighter stays loading (happy-dom cannot read shiki's inlined wasm)
vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
MotionGlobalConfig.skipAnimations = true;

afterEach(cleanup);

const labels = { code: 'Code', writing: 'Écriture', ready: 'Prêt', copy: 'Copier le code', copied: 'Copié' };

describe('a reply in Markdown', () => {
  it('draws a table, its header, its rows and the columns’ alignment', () => {
    render(
      <ReplyMarkdown
        labels={labels}
        text={[
          'Here are the routes:',
          '',
          '| Route | Method | Calls |',
          '|:--|:--:|--:|',
          '| /news | GET | 12 |',
          '| /essais | POST | 3 |',
        ].join('\n')}
      />,
    );
    const table = screen.getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Route', 'Method', 'Calls']);
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(
      within(rows[2]!)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['/essais', 'POST', '3']);
    const [, method, calls] = within(rows[1]!).getAllByRole('cell');
    expect(method!.className).toContain('text-center');
    // logical sides, numbers right-aligned in their own direction
    expect(calls!.className).toContain('text-end');
    expect(screen.getByText('Here are the routes:').tagName).toBe('P');
    // each block takes its own words' direction: an English reply in the Arabic interface reads left to right
    expect(screen.getByText('Here are the routes:').getAttribute('dir')).toBe('auto');
    expect(table.getAttribute('dir')).toBe('auto');
  });

  it('puts fenced code in beUI’s Code Block, with its language, and Writing while an open fence streams', () => {
    const { rerender, container } = render(
      <ReplyMarkdown labels={labels} streaming text={'Try:\n\n```bash\nnpm test'} />,
    );
    expect(screen.getByText('bash')).toBeTruthy();
    expect(screen.getAllByText('Écriture').length).toBeGreaterThan(0);
    rerender(<ReplyMarkdown labels={labels} text={'Try:\n\n```bash\nnpm test\n```'} />);
    expect(screen.getAllByText('Prêt').length).toBeGreaterThan(0);
    expect(container.querySelector('[data-slot="reply-caret"]')).toBeNull();
    expect(codeLanguage('TSX')).toBe('tsx');
    expect(codeLanguage('py')).toBe('python');
    expect(codeLanguage('cobol')).toBe('text');
  });

  it('draws lists, headings, quotes and inline marks; only safe links are links', () => {
    render(
      <ReplyMarkdown
        labels={labels}
        text={[
          '## Plan',
          '',
          '1. Read `custom/hooks.ts`',
          '2. Write **the hook** and *test* it',
          '',
          '- see [the docs](https://docs.nestjs.com)',
          '- not [this](javascript:alert(1))',
          '',
          '> Ask @Codex for a review at https://example.com/review.',
        ].join('\n')}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
    const [ordered, bullets] = screen.getAllByRole('list');
    expect(ordered!.tagName).toBe('OL');
    expect(ordered!.className).toContain('ps-5');
    expect(bullets!.tagName).toBe('UL');
    // a file reads apart from other code
    expect(screen.getByText('custom/hooks.ts').className).toContain('bg-primary/10');
    expect(screen.getByText('the hook').tagName).toBe('STRONG');
    expect(screen.getByText('test').tagName).toBe('EM');
    expect(screen.getByRole('link', { name: 'the docs' }).getAttribute('href')).toBe('https://docs.nestjs.com');
    expect(screen.queryByRole('link', { name: 'this' })).toBeNull();
    expect(screen.getByRole('link', { name: 'https://example.com/review' })).toBeTruthy();
    expect(screen.getByText('@Codex').style.color).toBeTruthy();
    expect(screen.getByText(/Ask/).closest('blockquote')!.className).toContain('border-s-2');
  });

  it('makes a link of an address written as code, and of nothing else in code', () => {
    render(<ReplyMarkdown labels={labels} text={'At `http://localhost:8080/`, with `curl http://localhost:8080/`.'} />);
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['http://localhost:8080/']);
    cleanup();
    render(<ReplyMarkdown labels={labels} streaming text={'At `http://localhost:80'} />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('while streaming, reads an open marker as closed and follows the last word with a dot', () => {
    const { container } = render(<ReplyMarkdown labels={labels} streaming text="It is **almost" />);
    expect(screen.getByText('almost').tagName).toBe('STRONG');
    expect(container.querySelector('[data-slot="reply-caret"]')).toBeTruthy();
    cleanup();
    render(<ReplyMarkdown labels={labels} text="It is **almost" />);
    expect(screen.getByText('It is **almost')).toBeTruthy();
  });

  it('parses a paragraph, a rule and an indented list line', () => {
    expect(parseReply('one\ntwo\n\n---\n- a\n  more').map((b) => b.kind)).toEqual(['p', 'rule', 'list']);
    const list = parseReply('- a\n  more')[0] as { items: string[] };
    expect(list.items).toEqual(['a\nmore']);
  });
});

describe('Streaming Response with Forge’s renderer', () => {
  it('drops beUI’s content styles and the rating when asked, keeping copy and sources', () => {
    const { container } = render(
      <StreamingResponse
        status="complete"
        contentStyles={false}
        rating={false}
        copyText="Done."
        sources={[{ id: 'a', title: 'MDN', url: 'https://developer.mozilla.org/' }]}
        labels={{ copy: 'Copier', source: '1 source', sources: '1 source' }}
      >
        <ReplyMarkdown labels={labels} text="Done." />
      </StreamingResponse>,
    );
    expect(container.querySelector('[aria-live]')!.className).not.toContain('[&_code]');
    expect(screen.getByRole('button', { name: 'Copier' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Helpful' })).toBeNull();
    expect(screen.getByRole('button', { name: /1 source/ })).toBeTruthy();
  });

  it('keeps beUI’s styles and the rating by default', () => {
    const { container } = render(<StreamingResponse status="complete">Done.</StreamingResponse>);
    expect(container.querySelector('[aria-live]')!.className).toContain('[&_code]:bg-muted');
    expect(screen.getByRole('button', { name: 'Helpful' })).toBeTruthy();
  });
});

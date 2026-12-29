/** The files a chat makes (D199): real Word, PowerPoint and Excel files, their results, their errors, and reading them. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { CHATS } from '../server/chats.js';
import { formatsOf, make, nameOf, problemOf, titleOf, wordsOf } from '../server/office/index.js';
import { printer } from '../server/office/page.js';
import { readBook, viewOf } from '../server/office/sheet.js';
import { slidesPage } from '../server/office/slides.js';
import { pictureOf } from '../server/office/text.js';
import { serve } from './serve.js';

const none = () => null;
const DOT = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const REPORT = `---
title: The report
author: Sara
---
## Part <one>
Some **bold** text & a [link](https://example.com) and [a trap](javascript:alert(1)).

1. First
2. Second

| Item | Cost |
|---|---:|
| Bread | 5 |

![dot](dot.png)
`;
const part = (b: Buffer, name: string) => strFromU8(unzipSync(b)[name]!);

describe('the files', () => {
  it('are named after what was asked, not what they are made from', () => {
    expect(nameOf('a/report.docx.md')).toBe('report.docx');
    expect(titleOf('report.docx.md', REPORT)).toBe('The report');
    expect(titleOf('report.docx.md', 'No title')).toBe('report.docx');
    expect(formatsOf('report.md')).toEqual(['docx', 'pdf', 'html', 'md']);
    expect(formatsOf('deck.pptx.json')).toEqual(['pptx', 'pdf', 'html', 'md']);
    expect(formatsOf('x.pdf.html')).toEqual(['pdf', 'html', 'md']);
  });

  it('a Word document has real headings, lists, tables, links and pictures', async () => {
    const b = await make('report.docx.md', REPORT, 'docx', (n) => (n === 'dot.png' ? pictureOf(DOT) : null));
    const xml = part(b, 'word/document.xml');
    for (const s of [
      'w:val="Title"',
      'w:val="Heading2"',
      '<w:numPr>',
      '<w:tbl>',
      '<w:hyperlink',
      '<w:drawing>',
      '&lt;one&gt;',
    ])
      expect(xml, s).toContain(s);
    expect(JSON.stringify(Object.values(unzipSync(b)).map((p) => strFromU8(p)))).not.toContain('javascript:');
    // and it can be read back, as one the person attaches is
    expect(wordsOf('report.docx', b)).toContain('## Part <one>');
  });

  it('Arabic is written from right to left', async () => {
    const xml = part(await make('a.docx.md', '# تقرير\n\nهذا نص عربي.\n\n- نقطة', 'docx', none), 'word/document.xml');
    expect(xml).toContain('<w:bidi/>');
    expect(xml).toContain('<w:rtl/>');
  });

  it('a workbook keeps its formulas, with their results', async () => {
    const book = {
      sheets: [
        {
          name: 'Costs',
          columns: [
            { header: 'Item' },
            { header: 'Units' },
            { header: 'Price', format: 'currency:MAD' },
            { header: 'Total', format: 'currency:MAD' },
          ],
          rows: [
            ['Flour', 3, 10.5, '=B2*C2'],
            ['Salt', 2, 4, '=B3*C3'],
          ],
          totals: ['Total', 'sum', '', 'sum'],
        },
        {
          name: 'Checks',
          columns: ['A', 'B'],
          rows: [
            ['if', '=IF(Costs!D4>30,"high","low")'],
            ['zero', '=1/0'],
            ['safe', '=IFERROR(1/0,-2^2)'],
            ['average', '=ROUND(AVERAGE(Costs!D2:D3),1)'],
            ['countif', '=COUNTIF(Costs!B2:B3,">2")'],
            ['unknown', '=VLOOKUP("Salt",Costs!A2:D3,4)'],
            ['text', '="a"&" b"'],
            ['percent', '=50%*(1+3)'],
          ],
        },
      ],
    };
    const source = JSON.stringify(book);
    const seen = viewOf(readBook(source));
    expect(seen[0]!.rows.map((r) => r[3]!.text)).toEqual(['31.50 MAD', '8.00 MAD', '39.50 MAD']);
    expect(seen[1]!.rows.map((r) => r[1]!.text)).toEqual([
      ...['high', '#DIV/0!', '4', '19.8', '1', '=VLOOKUP("Salt",Costs!A2:D3,4)', 'a b', '2'],
    ]);
    const b = await make('costs.xlsx.json', source, 'xlsx', none);
    const xml = part(b, 'xl/worksheets/sheet1.xml');
    expect(xml).toContain('<f>B2*C2</f><v>31.5</v>');
    expect(xml).toContain('<f>SUM(D2:D3)</f><v>39.5</v>');
    expect(wordsOf('costs.xlsx', b)).toContain('Flour,3,10.5,31.5');
    expect(wordsOf('costs.xlsx', b)).toContain('Sheet "Checks"');
    // a plain table is a workbook too, a code with a zero in front stays one
    const t = part(await make('t.csv', 'Code,Price\n007,3.5\n', 'xlsx', none), 'xl/worksheets/sheet1.xml');
    expect(t).toContain('>007<');
    expect(t).toContain('<v>3.5</v>');
  });

  it('a presentation has its texts, notes, a chart that can be changed, and the same in its page', async () => {
    const deck = JSON.stringify({
      title: 'Bread',
      theme: { accent: '#B4532A' },
      slides: [
        { title: 'Bread', subtitle: 'A plan' },
        { title: 'Why', points: ['One', { text: 'Two', points: ['Inside'] }], notes: 'Smile.' },
        {
          title: 'Sales',
          chart: { type: 'column', labels: ['Jan', 'Feb'], series: [{ name: 'Loaves', values: [3, 5] }] },
        },
        { title: '<b>Costs</b>', table: { head: ['Item'], rows: [['Flour']] } },
      ],
    });
    const b = await make('deck.pptx.json', deck, 'pptx', none);
    const names = Object.keys(unzipSync(b));
    expect(names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(4);
    expect(names.some((n) => /charts\/chart\d+\.xml$/.test(n))).toBe(true);
    expect(wordsOf('deck.pptx', b)).toContain('Inside');
    const page = slidesPage(deck, none);
    expect(page.match(/<section/g)).toHaveLength(4);
    expect(page).toContain('&lt;b&gt;Costs&lt;/b&gt;');
    expect(page).toContain("default-src 'none'");
  });

  it('everything can be taken as Markdown and as a page, each whole by itself', async () => {
    const as = async (file: string, text: string, format: 'md' | 'html') =>
      String(await make(file, text, format, (n) => (n === 'dot.png' ? pictureOf(DOT) : null)));
    const md = await as('report.docx.md', REPORT, 'md');
    expect(md.startsWith('# The report\n\nSara\n\n## Part <one>')).toBe(true);
    expect(md).toContain('![dot](data:image/png;base64,');
    expect(md).toContain('| Bread | 5 |');
    expect(await as('n.md', '# T\n\n*Hi*', 'md')).toBe('# T\n\n*Hi*');
    expect(await as('report.pdf.md', REPORT, 'html')).toContain('<h1 class="title"');
    const deck = JSON.stringify({
      title: 'Bread',
      slides: [
        { title: 'Bread', subtitle: 'A plan' },
        { title: 'Why', points: ['1. One', { text: 'Two', points: ['Inside'] }], notes: 'Smile.' },
        { title: 'Sales', chart: { type: 'bar', labels: ['Jan'], series: [{ name: 'Loaves', values: [3] }] } },
        { title: 'Costs', table: { head: ['Item'], rows: [['a|b']] } },
      ],
    });
    const slides = await as('d.pptx.json', deck, 'md');
    for (const s of [
      '# Bread',
      '\n---\n',
      '## Why',
      '- 1\\. One',
      '  - Inside',
      '| Jan | 3 |',
      'a\\|b',
      '<!--\nSmile.',
    ])
      expect(slides, s).toContain(s);
    expect(await as('d.pptx.json', deck, 'html')).toContain('<section');
    const table = await as('t.csv', 'Item,Price\nBread,3.5\n', 'md');
    expect(table).toContain('| --- | ---: |\n| Bread | 3.5 |');
    expect(await as('t.csv', 'Item,Price\nBread,3.5\n', 'html')).toContain('Bread</td>');
    const page =
      '<style>p{}</style><h1>Hi</h1><p>A <b>word</b></p><script>x()</script><table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>';
    expect(await as('p.html', page, 'md')).toBe('# Hi\n\nA **word**\n\n| A |\n| --- |\n| 1 |\n');
    expect(await as('p.html', '<title>A &amp; B</title><script>draw()</script>', 'md')).toBe('# A & B\n');
    expect(await as('d.svg', '<svg viewBox="0 0 9 9"></svg>', 'html')).toContain('<svg');
  });

  it('what cannot be made is said to the AI, in words it can act on', () => {
    expect(problemOf('report.rtf', '{\\rtf1 x}')).toContain('report.docx.md');
    expect(problemOf('deck.pptx', 'x')).toContain('deck.pptx.json');
    expect(problemOf('deck.pptx.json', '{"slides": [')).toContain('not valid JSON');
    expect(
      problemOf(
        'd.pptx.json',
        JSON.stringify({ slides: [{ chart: { labels: ['a'], series: [{ values: [1, 2] }] } }] }),
      ),
    ).toContain('Slide 1');
    expect(
      problemOf('b.xlsx.json', JSON.stringify({ sheets: [{ name: 'S', columns: ['A'], rows: [['=A2']] }] })),
    ).toContain('back to itself');
    expect(problemOf('notes.md', 'x')).toBeNull();
  });
});

describe('in a chat', () => {
  let dir: string;
  let s: Awaited<ReturnType<typeof serve>>;
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-office-'));
    s = await serve(dir);
  }, 60_000);
  afterAll(async () => {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const get = (p: string) => fetch(s.base + p, { headers: { authorization: `Bearer ${s.token}` } });

  it('gives an attached file back to be looked at, as bytes and never as a page', async () => {
    const up = await fetch(`${s.base}/projects/${CHATS}/atelier/uploads?name=page.html`, {
      method: 'POST',
      headers: { authorization: `Bearer ${s.token}`, 'content-type': 'application/octet-stream' },
      body: '<script>1</script>',
    });
    const { upload } = (await up.json()) as { upload: string };
    const r = await get(`/projects/${CHATS}/atelier/uploads/${upload}`);
    expect(await r.text()).toBe('<script>1</script>');
    expect(r.headers.get('content-type')).toBe('application/octet-stream');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-disposition')).toContain('attachment');
    expect((await get(`/projects/${CHATS}/atelier/uploads/00000000-no.txt`)).status).toBe(404);
  });

  it('shows a picture kept in a folder whose name begins with a dot, as ~/.craeftware', async () => {
    const own = await serve(dir, {}, { home: path.join(dir, '.craeftware') });
    try {
      const headers = { authorization: `Bearer ${own.token}` };
      const at = `${own.base}/projects/${CHATS}/atelier`;
      const up = await fetch(`${at}/uploads?name=dot.png`, { method: 'POST', headers, body: DOT });
      const r = await fetch(`${at}/images/${((await up.json()) as { upload: string }).upload}`, { headers });
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toBe('image/png');
      expect(r.headers.get('cache-control')).toBe('private, max-age=3600');
      expect(Buffer.from(await r.arrayBuffer()).equals(DOT)).toBe(true);
    } finally {
      await own.close();
    }
  });

  it('sends back what cannot be made, and gives the real file', async () => {
    const id = (await s.api(`/projects/${CHATS}/conversations`, {})).body.id as string;
    const at = `/projects/${CHATS}/conversations/${id}`;
    const ask = async (prompt: string) =>
      s.app.jobs.wait((await s.api(`${at}/turns`, { cli: 'codex', prompt })).body.job);
    // an RTF for a Word document, as one once was: not kept, and its AI is told
    await ask('write report.rtf: {\\rtf1 Hello}');
    let c = (await s.api(at)).body;
    expect(c.artifacts).toEqual([]);
    expect(c.turns[1]).toMatchObject({ fix: ['report.rtf'] });
    await ask('write report.docx.md: # The report\\nHello.');
    c = (await s.api(at)).body;
    expect(c.artifacts).toMatchObject([{ kind: 'word', name: 'report.docx', title: 'The report' }]);
    const a = `/chats/${id}/artifacts/${c.artifacts[0].id}`;
    const r = await get(`${a}/as/docx`);
    expect(r.headers.get('content-disposition')).toContain('report.docx');
    expect(Buffer.from(await r.arrayBuffer()).toString('latin1', 0, 2)).toBe('PK');
    expect((await get(`${a}/as/pptx`)).status).toBe(422);
    expect((await get(`${a}/as/nothing`)).status).toBe(404);
  }, 60_000);

  it.skipIf(!printer())(
    'prints a PDF',
    async () => {
      const b = await make('report.pdf.md', REPORT, 'pdf', none);
      expect(b.toString('latin1', 0, 5)).toBe('%PDF-');
    },
    90_000,
  );
});

/* A Word document from what the AI wrote (DECISIONS.md D199): real styles, lists, tables and links, to go on with in Word. */
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  LineRuleType,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableOfContents,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type IParagraphOptions,
  type IRunOptions,
  type ParagraphChild,
} from 'docx';
import type { Token, Tokens } from 'marked';
import { isRtl, PAGE_BREAK, plain, type Pictures, readText, stray } from './text.js';

const PAPER = { A4: [11906, 16838], Letter: [12240, 15840] } as const;
const MARGIN = 1304;
/** A colour lightened towards white, for a ground under text. */
const light = (hex: string, by: number) =>
  [1, 3, 5]
    .map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16);
      return Math.round(v + (255 - v) * by)
        .toString(16)
        .padStart(2, '0');
    })
    .join('');

export async function makeWord(source: string, pictures: Pictures): Promise<Buffer> {
  const { meta, tokens, rtl } = readText(source);
  const accent = meta.accent.slice(1);
  const [short, long] = PAPER[meta.paper];
  const room = (meta.landscape ? long : short) - 2 * MARGIN;
  let lists = 0;

  const inline = (list: Token[], style: IRunOptions = {}): ParagraphChild[] =>
    list.flatMap((t): ParagraphChild[] => {
      const run = (text: string, more: IRunOptions = {}) =>
        new TextRun({ ...style, ...more, text, ...(isRtl(text) ? { rightToLeft: true } : {}) });
      const inner = (t as { tokens?: Token[] }).tokens;
      switch (t.type) {
        case 'strong':
          return inline(inner!, { ...style, bold: true });
        case 'em':
          return inline(inner!, { ...style, italics: true });
        case 'del':
          return inline(inner!, { ...style, strike: true });
        case 'codespan':
          return [
            run(plain((t as Tokens.Codespan).text), {
              font: 'Consolas',
              shading: { type: ShadingType.CLEAR, fill: 'F2F2F2' },
            }),
          ];
        case 'br':
          return [new TextRun({ break: 1 })];
        case 'link': {
          const { href } = t as Tokens.Link;
          const words = inline(inner!, { ...style, color: '0563C1', underline: {} });
          return /^(https?:|mailto:)/i.test(href) ? [new ExternalHyperlink({ link: href, children: words })] : words;
        }
        case 'image': {
          const { href, text } = t as Tokens.Image;
          const p = pictures(href);
          if (!p) return text ? [run(`[${text}]`, { italics: true, color: '767676' })] : [];
          // at 96 to the inch, never wider than the text nor taller than most of a page
          const scale = Math.min(1, room / 15 / p.width, 620 / p.height);
          return [
            new ImageRun({
              type: p.type,
              data: p.data,
              transformation: { width: Math.round(p.width * scale), height: Math.round(p.height * scale) },
              altText: { name: text || 'image', description: text, title: text },
            }),
          ];
        }
        case 'html':
          return /^<br\s*\/?>$/i.test(t.raw.trim()) ? [new TextRun({ break: 1 })] : stray(t.raw) ? [run(t.raw)] : [];
        case 'escape':
          return [run(plain((t as Tokens.Escape).text))];
        default:
          return inner ? inline(inner, style) : [run(plain((t as Tokens.Text).text ?? t.raw))];
      }
    });

  const para = (words: Token[], text: string, more: IParagraphOptions = {}, style: IRunOptions = {}) =>
    new Paragraph({ ...more, ...(isRtl(text) ? { bidirectional: true } : {}), children: inline(words, style) });

  const line = { style: BorderStyle.SINGLE, size: 4, color: 'D0D0D0' };
  type Block = Paragraph | Table | TableOfContents;
  const blocks = (list: Token[], more: IParagraphOptions = {}, style: IRunOptions = {}): Block[] =>
    list.flatMap((t): Block[] => {
      switch (t.type) {
        case 'heading': {
          const h = t as Tokens.Heading;
          const level = [
            HeadingLevel.HEADING_1,
            HeadingLevel.HEADING_2,
            HeadingLevel.HEADING_3,
            HeadingLevel.HEADING_4,
          ];
          return [para(h.tokens, h.text, { ...more, heading: level[Math.min(h.depth, 4) - 1], keepNext: true })];
        }
        case 'paragraph': {
          const p = t as Tokens.Paragraph;
          if (PAGE_BREAK.test(p.raw)) return [new Paragraph({ children: [new PageBreak()] })];
          const alone = p.tokens.length === 1 && p.tokens[0]!.type === 'image';
          return [para(p.tokens, p.text, { ...more, ...(alone ? { alignment: AlignmentType.CENTER } : {}) }, style)];
        }
        case 'html':
          if (PAGE_BREAK.test(t.raw)) return [new Paragraph({ children: [new PageBreak()] })];
          return stray(t.raw) ? [new Paragraph({ children: [new TextRun(t.raw.trim())] })] : [];
        case 'list':
          return listOf(t as Tokens.List, 0, style);
        case 'blockquote':
          return blocks(
            (t as Tokens.Blockquote).tokens,
            {
              indent: { start: 360 },
              border: { [rtl ? 'right' : 'left']: { style: BorderStyle.SINGLE, size: 18, color: accent, space: 12 } },
            },
            { italics: true, color: '555555' },
          );
        case 'code':
          return [
            new Paragraph({
              shading: { type: ShadingType.CLEAR, fill: 'F5F5F5' },
              spacing: { before: 80, after: 200, line: 252 },
              indent: { start: 120, end: 120 },
              children: (t as Tokens.Code).text
                .split('\n')
                .map((l, i) => new TextRun({ text: l, font: 'Consolas', size: 19, ...(i ? { break: 1 } : {}) })),
            }),
          ];
        case 'table':
          return [tableOf(t as Tokens.Table), new Paragraph({ spacing: { after: 120 }, children: [] })];
        case 'hr':
          return [
            new Paragraph({
              border: { bottom: { ...line, space: 1 } },
              spacing: { before: 120, after: 240 },
              children: [],
            }),
          ];
        case 'space':
        case 'def':
          return [];
        default: {
          const words = (t as Tokens.Text).tokens ?? [t];
          return [para(words, t.raw, more, style)];
        }
      }
    });
  const listOf = (l: Tokens.List, level: number, style: IRunOptions): Block[] => {
    const instance = ++lists;
    return l.items.flatMap((item) => {
      let first = true;
      return item.tokens.flatMap((t): Block[] => {
        if (t.type === 'list') return listOf(t as Tokens.List, Math.min(level + 1, 3), style);
        if (t.type !== 'text' && t.type !== 'paragraph')
          return blocks([t], { indent: { start: 720 * (level + 1) } }, style);
        const words = (t as Tokens.Text).tokens ?? [t];
        const mark = first
          ? { numbering: { reference: l.ordered ? 'numbers' : 'dots', level, instance } }
          : { indent: { start: 500 + 400 * level } };
        const box = first && item.task ? [new TextRun({ text: item.checked ? '\u2611 ' : '\u2610 ' })] : [];
        first = false;
        return [
          new Paragraph({
            ...mark,
            spacing: { after: 60 },
            ...(isRtl(t.raw) ? { bidirectional: true } : {}),
            children: [...box, ...inline(words, style)],
          }),
        ];
      });
    });
  };
  const tableOf = (t: Tokens.Table) => {
    // as wide as what each holds, none too narrow to read
    const longest = t.header.map((h, i) =>
      Math.min(42, Math.max(7, ...[h, ...t.rows.map((r) => r[i]!)].map((c) => plain(c.text).length))),
    );
    const all = longest.reduce((a, b) => a + b, 0);
    const widths = longest.map((n) => Math.floor((n / all) * room));
    const cell = (c: Tokens.TableCell, i: number, head: boolean, odd: boolean) =>
      new TableCell({
        width: { size: widths[i]!, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        margins: { top: 70, bottom: 70, left: 110, right: 110 },
        ...(head
          ? { shading: { type: ShadingType.CLEAR, fill: accent } }
          : odd
            ? { shading: { type: ShadingType.CLEAR, fill: light(meta.accent, 0.94) } }
            : {}),
        children: [
          para(
            c.tokens,
            c.text,
            {
              spacing: { after: 0 },
              alignment:
                c.align === 'center'
                  ? AlignmentType.CENTER
                  : c.align === 'right'
                    ? AlignmentType.END
                    : AlignmentType.START,
            },
            { size: 20, ...(head ? { bold: true, color: 'FFFFFF' } : {}) },
          ),
        ],
      });
    return new Table({
      width: { size: room, type: WidthType.DXA },
      columnWidths: widths,
      layout: TableLayoutType.FIXED,
      visuallyRightToLeft: rtl,
      borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line },
      rows: [
        new TableRow({ tableHeader: true, cantSplit: true, children: t.header.map((c, i) => cell(c, i, true, false)) }),
        ...t.rows.map(
          (r, n) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, i, false, n % 2 === 1)) }),
        ),
      ],
    });
  };

  const said = (text: string, style: IRunOptions, more: IParagraphOptions = {}) =>
    new Paragraph({
      ...more,
      ...(isRtl(text) ? { bidirectional: true } : {}),
      children: [new TextRun({ ...style, text, ...(isRtl(text) ? { rightToLeft: true } : {}) })],
    });
  const by = [meta.author, meta.date].filter(Boolean).join('  ·  ');
  const top: Block[] = [
    ...(meta.title ? [said(meta.title, {}, { heading: HeadingLevel.TITLE })] : []),
    ...(meta.subtitle ? [said(meta.subtitle, { size: 28, color: '666666' }, { spacing: { after: 120 } })] : []),
    ...(by ? [said(by, { size: 20, color: '767676' }, { spacing: { after: 320 } })] : []),
  ];
  const heads = tokens.filter((t): t is Tokens.Heading => t.type === 'heading' && t.depth <= 3);
  if (meta.contents && heads.length)
    top.push(
      new TableOfContents('Contents', {
        hyperlink: true,
        headingStyleRange: '1-3',
        // filled in from the headings; clean, so Word opens it without a question
        beginDirty: false,
      }),
      new Paragraph({ children: [new PageBreak()] }),
    );
  const small = { size: 18, color: '767676' };
  const heading = (size: number, before: number, after: number, color = accent) => ({
    run: { size, bold: true, color, font: meta.font },
    paragraph: { spacing: { before, after, line: 264, lineRule: LineRuleType.AUTO } },
  });
  const level = (n: number, ordered: boolean) => ({
    level: n,
    format: ordered
      ? [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN, LevelFormat.DECIMAL][n]!
      : LevelFormat.BULLET,
    text: ordered ? `%${n + 1}.` : ['\u2022', '\u25e6', '\u25aa', '\u2022'][n]!,
    alignment: AlignmentType.START,
    style: { paragraph: { indent: { start: 500 + 400 * n, hanging: 300 } } },
  });
  const doc = new Document({
    ...(meta.title ? { title: meta.title } : {}),
    creator: meta.author ?? '',
    lastModifiedBy: meta.author ?? '',
    styles: {
      default: {
        document: { run: { font: meta.font, size: 22 }, paragraph: { spacing: { after: 140, line: 283 } } },
        title: heading(52, 0, 100),
        heading1: heading(34, 360, 120),
        heading2: heading(27, 280, 90),
        heading3: heading(23, 220, 70, '333333'),
        heading4: heading(22, 180, 60, '555555'),
      },
    },
    numbering: {
      config: [
        { reference: 'dots', levels: [0, 1, 2, 3].map((n) => level(n, false)) },
        { reference: 'numbers', levels: [0, 1, 2, 3].map((n) => level(n, true)) },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: short,
              height: long,
              orientation: meta.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
            margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
          },
        },
        ...(meta.header ? { headers: { default: new Header({ children: [said(meta.header, small)] }) } } : {}),
        ...(meta.footer || meta.numbers
          ? {
              footers: {
                default: new Footer({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        ...(meta.footer
                          ? [new TextRun({ ...small, text: `${meta.footer}${meta.numbers ? '  ·  ' : ''}` })]
                          : []),
                        ...(meta.numbers ? [new TextRun({ ...small, children: [PageNumber.CURRENT] })] : []),
                      ],
                    }),
                  ],
                }),
              },
            }
          : {}),
        children: [...top, ...blocks(tokens)],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

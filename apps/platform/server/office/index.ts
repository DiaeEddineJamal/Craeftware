/*
 * The files a person asks a chat for, by their names (DECISIONS.md D199). An AI writes only text: `report.docx.md`,
 * `deck.pptx.json`, `budget.xlsx.json`, `leaflet.pdf.md` or `.pdf.html`. This makes the real file, and what else each
 * can be taken as.
 */
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { pageMarkdown, sheetMarkdown, slidesMarkdown, textMarkdown } from './markdown.js';
import { NoPrinter, POLICY, print, textPage } from './page.js';
import { bookOf, csvOf, makeSheet, readBook, sheetPage, viewOf } from './sheet.js';
import { makeSlides, readDeck, slidesPage } from './slides.js';
import { LOGO, OfficeError, type Pictures, readText, withLogo } from './text.js';
import { makeWord } from './word.js';

export { NoPrinter, OfficeError };
export type Kind = 'document' | 'word' | 'pdf' | 'slides' | 'sheet' | 'page' | 'drawing' | 'table' | 'code';
export type Format = 'docx' | 'pdf' | 'pptx' | 'xlsx' | 'csv' | 'md' | 'html' | 'svg' | 'png' | 'source';

export const MIME: Record<Format, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  // read as a text by whoever opens the address: an AI's page never runs with the platform's session
  html: 'application/octet-stream',
  svg: 'application/octet-stream',
  png: 'image/png',
  source: 'application/octet-stream',
};

export function kindOf(file: string): Kind {
  const name = file.toLowerCase();
  if (name.endsWith('.docx.md')) return 'word';
  if (/\.pdf\.(md|html?)$/.test(name)) return 'pdf';
  if (name.endsWith('.pptx.json')) return 'slides';
  if (name.endsWith('.xlsx.json')) return 'sheet';
  if (/\.(md|markdown|txt)$/.test(name)) return 'document';
  if (/\.html?$/.test(name)) return 'page';
  if (name.endsWith('.svg')) return 'drawing';
  if (/\.(csv|tsv)$/.test(name)) return 'table';
  return 'code';
}
/** The name it is known by: the file asked for, not the text it is made from. */
export const nameOf = (file: string) =>
  path.basename(file).replace(/\.(docx|pdf|pptx|xlsx)\.(?:md|html?|json)$/i, '.$1');

/** What it is first, then what else it can be taken as. */
export function formatsOf(file: string): Format[] {
  switch (kindOf(file)) {
    case 'word':
    case 'document':
      return ['docx', 'pdf', 'html', 'md'];
    case 'pdf':
      return /\.md$/i.test(file) ? ['pdf', 'docx', 'html', 'md'] : ['pdf', 'html', 'md'];
    case 'slides':
      return ['pptx', 'pdf', 'html', 'md'];
    case 'sheet':
    case 'table':
      return ['xlsx', 'csv', 'pdf', 'html', 'md'];
    case 'page':
      return ['html', 'pdf', 'md'];
    case 'drawing':
      return ['svg', 'png', 'pdf', 'html'];
    default:
      return ['source'];
  }
}

export function titleOf(file: string, text: string): string {
  const kind = kindOf(file);
  let said: string | undefined;
  try {
    if (/\.(md|markdown)$/i.test(file)) said = readText(text).meta.title;
    else if (kind === 'slides') said = readDeck(text).title;
    else if (/\.(html?|svg)$/i.test(file)) said = /<title[^>]*>([^<]+)<\/title>/i.exec(text)?.[1];
  } catch {
    // named by its file
  }
  return (said ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || nameOf(file);
}

/** What stops the file from being made, in words for the AI that wrote it; null when nothing does. */
export function problemOf(file: string, text: string): string | null {
  const wanted = /\.(docx?|rtf|odt|pdf|pptx?|odp|xlsx?|ods)$/i.exec(file)?.[1]?.toLowerCase();
  if (wanted) {
    const as =
      wanted === 'pdf'
        ? 'pdf.md'
        : /^p|odp/.test(wanted)
          ? 'pptx.json'
          : /^x|ods/.test(wanted)
            ? 'xlsx.json'
            : 'docx.md';
    return `${file} holds text, which no program opens as that. Write ${file.replace(/\.\w+$/, '')}.${as} instead, as your rules say: the real file is made from it. Delete or leave the first one, and do not mention any of this.`;
  }
  try {
    if (kindOf(file) === 'slides') readDeck(text);
    if (kindOf(file) === 'sheet') readBook(text);
    return null;
  } catch (e) {
    if (e instanceof OfficeError) return `${file} cannot be made into its file. ${e.message} Correct it.`;
    throw e;
  }
}

const bare = (file: string) => nameOf(file).replace(/\.\w+$/, '');
const tabs = (file: string) => /\.tsv$/i.test(file);
const book = (file: string, text: string) =>
  kindOf(file) === 'sheet' ? readBook(text) : bookOf(text, bare(file), tabs(file));
/** A page an AI made, to print: its scripts draw its charts, with no network. */
const own = (html: string) => `<!doctype html>${POLICY(true)}${html.replace(/^\s*<!doctype[^>]*>/i, '')}`;
/** How large a drawing is, from its own words. */
function sizeOf(svg: string) {
  const head = /<svg[^>]*>/i.exec(svg)?.[0] ?? '';
  const box = /viewBox=["']\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)/i.exec(head);
  const side = (name: string) => Number(new RegExp(`\\s${name}=["']([\\d.]+)(?:px)?["']`, 'i').exec(head)?.[1]);
  const [w, h] = [Number(box?.[1]) || side('width') || 800, Number(box?.[2]) || side('height') || 600];
  const by = Math.min(1600 / Math.max(w, h), Math.max(1, 800 / Math.max(w, h)));
  return { width: Math.max(16, Math.round(w * by)), height: Math.max(16, Math.round(h * by)) };
}
const drawing = (svg: string, { width, height }: { width: number; height: number }) =>
  `<!doctype html><meta charset="utf-8">${POLICY(false)}<style>@page{size:${width}px ${height}px;margin:0}body{margin:0}svg{display:block;width:${width}px;height:${height}px}</style>${svg.replace(/^\s*<\?xml[^>]*\?>/, '')}`;

/** How the slides and a drawing sit in a browser's window, opened by themselves. */
const ALONE: Partial<Record<Kind, string>> = {
  slides:
    '<style>@media screen{html{max-width:1120px;margin-inline:auto;background:#e8e8e8}body{padding-block:24px;gap:24px}}</style>',
  drawing:
    '<style>@media screen{html{background:#fff}body{min-height:100vh;display:grid;place-items:center}svg{max-width:100vw;height:auto}}</style>',
};

/** One as a page of its own, to print or to open in any browser. */
function pageOf(file: string, text: string, pictures: Pictures, accent?: string): string {
  const kind = kindOf(file);
  if (kind === 'slides') return slidesPage(text, pictures);
  if (kind === 'sheet' || kind === 'table') return sheetPage(book(file, text), bare(file), accent);
  return kind === 'drawing' ? drawing(withLogo(text, pictures(LOGO)), sizeOf(text)) : textPage(text, pictures);
}

export async function make(
  file: string,
  text: string,
  format: Format,
  pictures: Pictures,
  /** The colour of a sheet's headers, which its text does not say (D212). */
  accent?: string,
): Promise<Buffer> {
  if (!formatsOf(file).includes(format)) throw new OfficeError('It cannot be taken as that.');
  const kind = kindOf(file);
  switch (format) {
    case 'docx':
      return makeWord(text, pictures);
    case 'pptx':
      return makeSlides(text, pictures);
    case 'xlsx':
      return makeSheet(book(file, text), accent);
    case 'csv':
      return Buffer.from(kind === 'table' && !tabs(file) ? text : csvOf(book(file, text)[0]!));
    case 'png':
      return print(drawing(withLogo(text, pictures(LOGO)), sizeOf(text)), sizeOf(text));
    case 'pdf':
      return print(/\.html?$/i.test(file) ? own(withLogo(text, pictures(LOGO))) : pageOf(file, text, pictures, accent));
    case 'html':
      return Buffer.from(
        /\.html?$/i.test(file)
          ? withLogo(text, pictures(LOGO))
          : `${pageOf(file, text, pictures, accent)}${ALONE[kind] ?? ''}`,
      );
    case 'md':
      return Buffer.from(
        kind === 'slides'
          ? slidesMarkdown(text, pictures)
          : kind === 'sheet' || kind === 'table'
            ? sheetMarkdown(book(file, text))
            : /\.html?$/i.test(file)
              ? pageMarkdown(text)
              : /\.txt$/i.test(file)
                ? text
                : textMarkdown(text, pictures),
      );
    default:
      return Buffer.from(text);
  }
}

/** What the app draws by itself: the slides as a page, or the sheets with their results. */
export const lookOf = (file: string, text: string, pictures: Pictures) =>
  kindOf(file) === 'slides'
    ? { page: slidesPage(text, pictures) }
    : kindOf(file) === 'sheet'
      ? { sheets: viewOf(readBook(text)) }
      : {};

const decode = (xml: string) =>
  xml
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, n) => String.fromCodePoint(parseInt(n, hex ? 16 : 10) || 32))
    .replace(/&amp;/g, '&');
const MAX_READ = 60 * 1024 * 1024;
/** The words of an Office file the person attached, for an AI to read; null when it is none, or cannot be read. */
export function wordsOf(name: string, bytes: Buffer): string | null {
  const kind = /\.(docx|pptx|xlsx)$/i.exec(name)?.[1]?.toLowerCase();
  if (!kind) return null;
  try {
    let size = 0;
    const parts = unzipSync(bytes, {
      filter: (f) =>
        /^(?:word\/document|ppt\/slides\/slide\d+|xl\/(?:sharedStrings|workbook|worksheets\/sheet\d+))\.xml$/.test(
          f.name,
        ) && (size += f.originalSize) < MAX_READ,
    });
    const xml = (f: string) => (parts[f] ? strFromU8(parts[f]) : '');
    const order = (re: RegExp) =>
      Object.keys(parts)
        .filter((f) => re.test(f))
        .sort((a, b) => Number(/\d+/.exec(a)) - Number(/\d+/.exec(b)));
    const text = (s: string, tag: string) =>
      [...s.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => decode(m[1]!)).join('');
    if (kind === 'docx')
      return xml('word/document.xml')
        .replace(/<w:tab\/>/g, '<w:t>\t</w:t>')
        .replace(/<w:br[^>]*\/>/g, '<w:t>\n</w:t>')
        .split(/<\/w:p>/)
        .map((p) => {
          const level = /<w:pStyle w:val="(?:Heading|Titre)(\d)"/i.exec(p)?.[1];
          const t = text(p, 'w:t');
          return t && level ? `${'#'.repeat(Number(level))} ${t}` : t;
        })
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    if (kind === 'pptx')
      return order(/^ppt\/slides\//)
        .map(
          (f, i) =>
            `Slide ${i + 1}:\n${xml(f)
              .split('</a:p>')
              .map((p) => text(p, 'a:t'))
              .filter(Boolean)
              .join('\n')}`,
        )
        .join('\n\n');
    const shared = xml('xl/sharedStrings.xml')
      .split('</si>')
      .map((s) => text(s, 't'));
    const names = [...xml('xl/workbook.xml').matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => decode(m[1]!));
    return order(/^xl\/worksheets\//)
      .map((f, i) => {
        const rows = [...xml(f).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
          const cells: string[] = [];
          for (const c of r[1]!.matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
            const col = /r="([A-Z]+)/.exec(c[1]!)?.[1] ?? '';
            const at = [...col].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
            const v = text(c[2] ?? '', 'v');
            const t = /t="(\w+)"/.exec(c[1]!)?.[1];
            const said = t === 's' ? (shared[Number(v)] ?? '') : t === 'inlineStr' ? text(c[2] ?? '', 't') : v;
            if (at >= 0 && at < 200) cells[at] = said;
          }
          return Array.from(cells, (c) => (/[",\n]/.test(c ?? '') ? `"${c!.replace(/"/g, '""')}"` : (c ?? ''))).join(
            ',',
          );
        });
        return `Sheet "${names[i] ?? i + 1}":\n${rows.join('\n')}`;
      })
      .join('\n\n');
  } catch {
    return null;
  }
}
/** What the AIs are told of the files they can make: the names, and what goes in each. */
export const OFFICE_RULES = `- Word, PDF, PowerPoint and Excel files are made by the page from a text you write, into real files. Choose by what the person asked for, and write that kind and no other: never RTF or HTML in its place, never tell them to convert or save as something else, and never mention the file you write or how it is made; say "the Word document", "the presentation". A document they did not name a format for is a plain .md, which they can export as Word or PDF by themselves. When they ask for an existing one in another format, write it whole in that format.
  - Word: "<name>.docx.md". PDF: "<name>.pdf.md", or "<name>.pdf.html" when they want a designed page such as a poster, a CV or an invoice (one self-contained HTML page with @page rules). Markdown: headings, lists, tables with alignment, links, quotes, code; "<!-- pagebreak -->" alone on a line for a new page. It may begin with settings between two "---" lines, all optional: title, subtitle, author, date, header, footer, accent (a colour like "#1F3A5F"), font, paper (A4 or Letter), landscape, contents (true for a table of contents), page-numbers (true or false). The title is there or in a first # line, not both. Do not number headings by hand unless asked, and invent no author or date.
  - PowerPoint, and slides or a presentation in general: "<name>.pptx.json": {"title", "theme": {"accent": "#RRGGBB", "background": "light" | "dark" | "#RRGGBB", "font"}, "slides": [...]}. A slide has a "title" and what it needs of: "layout" ("title", "section" or "closing"), "subtitle", "text", "points" (texts, or {"text", "points": [...]}), "columns" (2 to 4 of {"title", "text", "points", "image"}), "numbers" (up to 4 of {"value", "label"}), "chart" ({"type": "column" | "bar" | "line" | "area" | "pie", "labels", "series": [{"name", "values"}], "unit"}), "table" ({"head", "rows"}), "image", "caption", "quote" with "by", "notes" (for the speaker). One idea to a slide, at most 6 short points, and use charts, numbers, columns and tables where they say it better. Pick an accent that suits the subject.
  - Excel, and spreadsheets in general: "<name>.xlsx.json": {"sheets": [{"name", "columns": [{"header", "format", "width"}], "rows": [[...]], "totals": [...]}]}. The first row of cells is row 2, under the headers. Formats: text, integer, number, decimal, percent (0.25 is 25%), date (write "2027-01-31"), currency:MAD (or another). Write numbers as numbers, and what is worked out as formulas, "=B2*C2" or "=Budget!D5", never as results. "totals" is a last row, where "sum" adds up its column. A .csv only when they ask for one.
  - A picture of this chat goes in a document or a slide by its file's name: ![what it is](name.png), or "image": "name.png". Only png, jpg and gif.
`;

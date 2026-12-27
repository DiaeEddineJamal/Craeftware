/*
 * Everything a chat makes, as Markdown to take away (DECISIONS.md D200): one file that stands by itself, with its
 * pictures inside and without the settings only this app reads.
 */
import TurndownService from 'turndown';
// @ts-expect-error it comes without types
import { gfm } from 'turndown-plugin-gfm';
import type { Token } from 'marked';
import { viewOf, type Sheet } from './sheet.js';
import { readDeck } from './slides.js';
import { dataUrl, PAGE_BREAK, plain, type Pictures, readText } from './text.js';

const cell = (text: unknown) =>
  String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/</g, '&lt;')
    .replace(/\s*\n\s*/g, '<br>');
function table(head: string[], rows: string[][], right: boolean[] = []) {
  const line = (cells: unknown[]) => `| ${head.map((_, i) => cell(cells[i])).join(' | ')} |`;
  return [line(head), `| ${head.map((_, i) => (right[i] ? '---:' : '---')).join(' | ')} |`, ...rows.map(line)].join(
    '\n',
  );
}
/** Words that are only words: what they hold is not taken for a heading, a list or a page's own tag. */
const words = (text: string) =>
  text
    .replace(/[\\`*_[\]]/g, '\\$&')
    .replace(/</g, '&lt;')
    .replace(
      /^(\s*)([#>+-]|\d+[.)])(?=\s)/gm,
      (_, space: string, mark: string) => `${space}${mark.slice(0, -1)}\\${mark.slice(-1)}`,
    );

/** A picture of the chat goes inside the file; one that is not there is left as it was written. */
const picture = (alt: string, name: string, pictures: Pictures) => {
  const p = pictures(name);
  return p ? `![${alt}](${dataUrl(p)})` : null;
};

export function textMarkdown(source: string, pictures: Pictures): string {
  const { meta, tokens, settings } = readText(source);
  const raw = (t: Token) =>
    t.type === 'code'
      ? t.raw
      : PAGE_BREAK.test(t.raw)
        ? ''
        : t.raw.replace(
            /!\[([^\]\n]*)\]\(<?([^)>\n]+?)>?(?:\s+"[^"\n]*")?\)/g,
            (whole: string, alt: string, name: string) => picture(alt, name, pictures) ?? whole,
          );
  const by = [meta.author, meta.date].filter(Boolean).join(' · ');
  const top = [meta.title && `# ${meta.title}`, meta.subtitle && `*${meta.subtitle}*`, by].filter(Boolean).join('\n\n');
  // with no settings, its title is where the person has it
  if (!settings && !tokens.some((t) => t.type !== 'code' && (/!\[/.test(t.raw) || PAGE_BREAK.test(t.raw))))
    return source;
  return `${top}${top ? '\n\n' : ''}${tokens.map(raw).join('').trim()}\n`;
}

export function slidesMarkdown(source: string, pictures: Pictures): string {
  const deck = readDeck(source);
  const list = (points: (string | { text: string; points?: string[] })[] = []) =>
    points
      .map((p) =>
        typeof p === 'string'
          ? `- ${words(p)}`
          : [`- ${words(p.text)}`, ...(p.points ?? []).map((x) => `  - ${words(x)}`)].join('\n'),
      )
      .join('\n');
  const slides = deck.slides.map((s, n) =>
    [
      s.title && `${n ? '##' : '#'} ${words(s.title)}`,
      s.subtitle && `*${words(s.subtitle)}*`,
      s.text && words(s.text),
      list(s.points),
      s.numbers?.map((x) => `- **${words(x.value)}** ${words(x.label)}`).join('\n'),
      ...(s.columns ?? []).flatMap((c) => [
        c.title && `### ${words(c.title)}`,
        c.image && picture(words(c.title ?? ''), c.image, pictures),
        c.text && words(c.text),
        list(c.points),
      ]),
      s.quote && `> ${words(s.quote).replace(/\n/g, '\n> ')}${s.by ? `\n>\n> — ${words(s.by)}` : ''}`,
      // a chart is its figures
      s.chart &&
        table(
          ['', ...s.chart.series.map((x) => `${x.name ?? ''}${s.chart!.unit ? ` (${s.chart!.unit})` : ''}`.trim())],
          s.chart.labels.map((l, i) => [l, ...s.chart!.series.map((x) => String(x.values[i] ?? ''))]),
          [false, ...s.chart.series.map(() => true)],
        ),
      s.table && table(s.table.head, s.table.rows),
      s.image && picture(words(s.caption ?? s.title ?? ''), s.image, pictures),
      s.caption && `*${words(s.caption)}*`,
      // for the speaker, as most Markdown slides have them: there, and not shown
      s.notes && `<!--\n${s.notes.replace(/--+>?/g, '—')}\n-->`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
  return `${slides.join('\n\n---\n\n')}\n`;
}

export const sheetMarkdown = (sheets: Sheet[]) =>
  `${viewOf(sheets)
    .map((s) => {
      const rows = s.rows.map((r) => r.map((c) => c.text));
      const right = s.head.map((_, i) => s.rows.some((r) => r[i]?.number));
      return `${sheets.length > 1 ? `## ${words(s.name)}\n\n` : ''}${table(s.head, rows, right)}`;
    })
    .join('\n\n')}\n`;

/** What a page says, without its look. */
export function pageMarkdown(html: string): string {
  const service = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  service.use(gfm as TurndownService.Plugin);
  // a drawing, a script or a field has no words to keep
  service.remove(['script', 'style', 'title', 'noscript', 'template', 'canvas', 'select', 'textarea']);
  service.addRule('drawing', { filter: (n) => n.nodeName.toLowerCase() === 'svg', replacement: () => '' });
  // a page its script draws has its title, at least
  const title = /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1]?.trim();
  return `${service.turndown(html).trim() || (title ? `# ${plain(title)}` : '')}\n`;
}

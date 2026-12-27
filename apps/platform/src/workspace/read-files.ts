/*
 * What an attached file holds, read in the page to be shown before it is sent (DECISIONS.md D201): a workbook's
 * sheets as Excel shows them, the words of older or open formats, the names in an archive. Nothing here runs a file.
 */
import { strFromU8, unzipSync, type UnzipFileInfo } from 'fflate';
import { rowsOf } from './Artifacts';
import type { Look } from './chats';

export type Sheets = NonNullable<Look['sheets']>;
type Cell = Sheets[number]['rows'][number][number];

/** The text of a file, however it was saved; null when it is no text. */
export function textOf(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.subarray(0, 8000).includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // an older Windows text has accents that are not UTF-8; other bytes that are no text have controls
    const text = new TextDecoder('windows-1252').decode(bytes);
    const odd = [...text.slice(0, 4000)].filter((c) => c < ' ' && !'\t\n\r\f'.includes(c)).length;
    return odd ? null : text;
  }
}

const MAX_SIZE = 200 * 1024 * 1024;
/** The parts of a zipped document whose names pass; too large once open, and it is not opened. */
function parts(bytes: Uint8Array, wanted: RegExp): Record<string, string> {
  let size = 0;
  const filter = (f: UnzipFileInfo) => {
    if (!wanted.test(f.name)) return false;
    size += f.originalSize;
    if (size > MAX_SIZE) throw new Error('too large');
    return true;
  };
  return Object.fromEntries(Object.entries(unzipSync(bytes, { filter })).map(([k, v]) => [k, strFromU8(v)]));
}

export type Entry = { name: string; size: number };
export function entriesOf(bytes: Uint8Array): Entry[] {
  const found: Entry[] = [];
  unzipSync(bytes, {
    filter: (f) => {
      if (!f.name.endsWith('/')) found.push({ name: f.name, size: f.originalSize });
      return false;
    },
  });
  return found;
}

const decode = (xml: string) =>
  xml
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, n: string) => {
      const code = parseInt(n, hex ? 16 : 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&');
const attr = (tag: string, name: string) => {
  const m = new RegExp(`(?:^|\\s)(?:\\w+:)?${name}="([^"]*)"`).exec(tag)?.[1];
  return m === undefined ? undefined : decode(m);
};
const texts = (xml: string) =>
  [...xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)</g)]
    .map((m) => decode(m[1]!))
    .join('');

/** The formats Excel knows by a number alone. */
const KNOWN: Record<number, string> = {
  ...{ 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00' },
  ...{ 14: 'dd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM' },
  ...{ 20: 'h:mm', 21: 'h:mm:ss', 22: 'dd/mm/yyyy h:mm', 37: '#,##0', 38: '#,##0', 39: '#,##0.00', 40: '#,##0.00' },
  ...{ 41: '#,##0', 42: '#,##0', 43: '#,##0.00', 44: '#,##0.00', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss' },
};
/** A number as its cell shows it. */
export function shownAs(value: number, code: string, locale: string, from1904 = false): string {
  const plain = () => new Intl.NumberFormat(locale, { maximumFractionDigits: 10, useGrouping: false }).format(value);
  if (!code || /^general$/i.test(code) || code === '@') return plain();
  const sections = code.split(';');
  const signed = value < 0 && sections.length > 1;
  const section = (signed ? sections[1] : value === 0 && sections[2] ? sections[2] : sections[0])!;
  // [$€-40C] is a currency, [Red] a colour, "x" and \x words, _x and *x spaces
  const said = section
    .replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"')
    .replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '')
    .replace(/_./g, '')
    .replace(/\*./g, '')
    .replace(/\\(.)/g, '"$1"');
  const bare = said.replace(/"[^"]*"/g, '');
  if (/[ymdhs]/i.test(bare.replace(/am\/pm/i, ''))) {
    const days = value + (from1904 ? 1462 : value < 60 ? 1 : 0);
    const date = new Date(Math.round((days - 25569) * 86_400_000));
    if (Number.isNaN(date.getTime())) return plain();
    if (/\[h+\]/i.test(bare)) {
      const minutes = Math.round(value * 1440);
      return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
    }
    const [day, time] = [/[yd]|mmm/i.test(bare), /[hs]/i.test(bare)];
    return new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      ...(day
        ? {
            ...(/y/i.test(bare) ? { year: 'numeric' as const } : {}),
            month: /mmmm/i.test(bare)
              ? ('long' as const)
              : /mmm/i.test(bare)
                ? ('short' as const)
                : ('2-digit' as const),
            ...(/d/i.test(bare) ? { day: '2-digit' as const } : {}),
          }
        : {}),
      ...(time
        ? {
            hour: '2-digit' as const,
            minute: '2-digit' as const,
            ...(/s/i.test(bare) ? { second: '2-digit' as const } : {}),
          }
        : {}),
    }).format(date);
  }
  const digits = /[0#?][0#?,. ]*(?:E\+0+)?%?/i.exec(bare);
  if (!digits) return said.replace(/"/g, '') || plain();
  const decimals = (/\.([0#?]+)/.exec(digits[0])?.[1] ?? '').length;
  const least = (/\.(0+)/.exec(digits[0])?.[1] ?? '').length;
  const percent = bare.includes('%');
  const written = new Intl.NumberFormat(locale, {
    minimumFractionDigits: least,
    maximumFractionDigits: decimals,
    minimumIntegerDigits: Math.max(1, Math.min(21, (/^[#,?]*(0+)/.exec(digits[0])?.[1] ?? '0').length)),
    useGrouping: /[#0],[#0]/.test(digits[0]),
    ...(/E\+/i.test(digits[0]) ? { notation: 'scientific' as const } : {}),
  }).format((signed ? Math.abs(value) : value) * (percent ? 100 : 1));
  // the words around it, where the format has them
  const around = said.split(/((?:"[^"]*"|[^"0#?])*)([0#?][0#?,.]*(?:E\+0+)?)/i);
  const words = (s = '') => s.replace(/"/g, '');
  return `${words(around[1])}${written}${words(around.slice(3).join('')).replace(/[0#?]/g, '')}`.trim();
}

/** The most rows and columns shown of a sheet. */
const [ROWS, COLUMNS] = [1000, 200];
const column = (ref: string) => [...ref].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The sheets of an Excel workbook that are not hidden, with what each cell shows and its formula. */
export function workbookOf(bytes: Uint8Array, locale: string): Sheets {
  const xml = parts(
    bytes,
    /^xl\/(?:workbook|styles|sharedStrings|_rels\/workbook|worksheets\/[^/]+)\.xml(?:\.rels)?$/i,
  );
  const book = xml['xl/workbook.xml'];
  if (!book) throw new Error('no workbook');
  const from1904 = /<(?:\w+:)?workbookPr[^>]*date1904="(?:1|true)"/.test(book);
  const files = new Map(
    [...(xml['xl/_rels/workbook.xml.rels'] ?? '').matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)].map((m) => [
      attr(m[1]!, 'Id'),
      attr(m[1]!, 'Target')!.replace(/^\/?(?:xl\/)?/, 'xl/'),
    ]),
  );
  const shared = (xml['xl/sharedStrings.xml'] ?? '').split(/<\/(?:\w+:)?si>/).map(texts);
  const styles = xml['xl/styles.xml'] ?? '';
  const codes = new Map(
    [...styles.matchAll(/<(?:\w+:)?numFmt\s([^>]*)>/g)].map((m) => [
      Number(attr(m[1]!, 'numFmtId')),
      attr(m[1]!, 'formatCode') ?? '',
    ]),
  );
  const bolds = [
    ...(/<(?:\w+:)?fonts[\s>][\s\S]*?<\/(?:\w+:)?fonts>/.exec(styles)?.[0] ?? '').split(/<\/(?:\w+:)?font>/),
  ].map((f) => /<(?:\w+:)?b(?:\s*\/>|>| val="(?:1|true)")/.test(f));
  const looks = [
    ...(/<(?:\w+:)?cellXfs[\s>][\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(styles)?.[0] ?? '').matchAll(
      /<(?:\w+:)?xf\s([^>]*)>/g,
    ),
  ].map((m) => {
    const id = Number(attr(m[1]!, 'numFmtId') ?? 0);
    return { code: codes.get(id) ?? KNOWN[id] ?? '', bold: bolds[Number(attr(m[1]!, 'fontId') ?? 0)] ?? false };
  });
  const cellOf = (at: string, inside: string): Cell => {
    const type = attr(at, 't');
    const look = looks[Number(attr(at, 's') ?? 0)];
    const v = decode(/<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(inside)?.[1] ?? '');
    const formula = decode(/<(?:\w+:)?f(?:\s[^>]*)?>([^<]*)</.exec(inside)?.[1] ?? '');
    const number = v !== '' && (!type || type === 'n');
    const text =
      type === 's'
        ? (shared[Number(v)] ?? '')
        : type === 'inlineStr'
          ? texts(inside)
          : type === 'b'
            ? v === '1'
              ? 'TRUE'
              : 'FALSE'
            : number
              ? shownAs(Number(v), look?.code ?? '', locale, from1904)
              : v;
    return {
      text,
      ...(number ? { number: true as const } : {}),
      ...(look?.bold ? { bold: true as const } : {}),
      ...(formula ? { formula } : {}),
    };
  };
  const sheets = [...book.matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)].flatMap((m, i): Sheets => {
    const source = xml[files.get(attr(m[1]!, 'id')) ?? `xl/worksheets/sheet${i + 1}.xml`];
    if (!source || /hidden/i.test(attr(m[1]!, 'state') ?? '')) return [];
    const rows: Cell[][] = [];
    let next = 0;
    for (const r of source.matchAll(/<(?:\w+:)?row(?:\s([^>]*?))?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      const y = Number(attr(r[1] ?? '', 'r') ?? next + 1) - 1;
      next = y + 1;
      // the ones not shown are only counted
      if (y > ROWS) continue;
      const row: Cell[] = (rows[y] = []);
      let x = 0;
      for (const c of (r[2] ?? '').matchAll(/<(?:\w+:)?c(?:\s([^>]*?))?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = /^[A-Z]+/.exec(attr(c[1] ?? '', 'r') ?? '')?.[0];
        if (ref) x = column(ref);
        if (x < COLUMNS) row[x] = cellOf(c[1] ?? '', c[2] ?? '');
        x++;
      }
    }
    const rtl = /<(?:\w+:)?sheetView\s[^>]*rightToLeft="(?:1|true)"/.test(source);
    return [sheet(attr(m[1]!, 'name') ?? String(i + 1), rows, rtl, next)];
  });
  if (!sheets.length) throw new Error('no sheet');
  return sheets;
}

/** `all`: how many rows there are, those not here included. */
function sheet(name: string, rows: Cell[][], rtl = false, all = 0): Sheets[number] {
  let width = 1;
  for (const r of rows) for (let x = r?.length ?? 0; x > width; x--) if (r[x - 1]?.text) width = x;
  const full = Array.from({ length: Math.max(1, rows.length) }, (_, y) =>
    Array.from({ length: width }, (_, x) => rows[y]?.[x] ?? { text: '' }),
  );
  const more = Math.max(0, all - full.length);
  return {
    ...{ name, rtl, totals: false, head: full[0]!.map((c) => c.text), rows: full.slice(1) },
    ...(more ? { more } : {}),
  };
}

/** A table written as text, as one sheet. */
export const tableOf = (text: string, tabs: boolean): Sheets => [
  sheet(
    '',
    rowsOf(text.replace(/^\ufeff/, ''), tabs).map((r) =>
      r.slice(0, COLUMNS).map((c) => ({
        text: c,
        ...(/^-?[\d\s.,]*\d%?$/.test(c.trim()) ? { number: true as const } : {}),
      })),
    ),
  ),
];

/** The words of an OpenDocument file (LibreOffice). */
export function openDocumentOf(bytes: Uint8Array): string {
  const xml = parts(bytes, /^content\.xml$/)['content.xml'];
  if (!xml) throw new Error('no content');
  const body = /<office:body[\s>][\s\S]*<\/office:body>/.exec(xml)?.[0] ?? xml;
  return decode(
    body
      .replace(/<text:(?:tab)[^>]*>/g, '\t')
      .replace(/<text:s[^>]*>/g, ' ')
      .replace(/<text:line-break[^>]*>/g, '\n')
      .replace(/<\/text:(?:p|h)>(?=\s*<\/table:table-cell>)/g, '')
      .replace(/<\/table:table-cell>/g, '\t')
      .replace(/<\/(?:text:p|text:h|table:table-row|draw:page)>/g, '\n')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/[\t ]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The words of an RTF document. */
export function richTextOf(rtf: string): string {
  let out = '';
  /** In a group that holds no words of the text: fonts, colours, pictures. */
  const stack: { quiet: boolean; skip: number }[] = [{ quiet: false, skip: 1 }];
  const old = new TextDecoder('windows-1252');
  let left = 0;
  for (const m of rtf.matchAll(/\\'([0-9a-f]{2})|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([{}])|([^\\{}\r\n]+)/gi)) {
    const now = stack.at(-1)!;
    const put = (s: string) => {
      const kept = s.slice(left);
      left = Math.max(0, left - s.length);
      if (!now.quiet) out += kept;
    };
    if (m[5] === '{') stack.push({ ...now });
    else if (m[5] === '}') {
      if (stack.length > 1) stack.pop();
      left = 0;
    } else if (m[1]) put(old.decode(new Uint8Array([parseInt(m[1], 16)])));
    else if (m[2]) {
      const n = Number(m[3] ?? 0);
      if (
        /^(fonttbl|colortbl|stylesheet|info|pict|object|header[lrf]?|footer[lrf]?|footnote|themedata|datastore|listtable)$/.test(
          m[2],
        )
      )
        now.quiet = true;
      else if (m[2] === 'uc') now.skip = n;
      else if (m[2] === 'u') {
        if (!now.quiet) out += String.fromCharCode(n & 0xffff);
        left = now.skip;
      } else if (/^(par|line|row|page|sect)$/.test(m[2])) put('\n');
      else if (/^(tab|cell)$/.test(m[2])) put('\t');
      else if (/^(l|r)quote$/.test(m[2])) put('’');
      else if (/^(l|r)dblquote$/.test(m[2])) put('"');
      else if (/^(en|em)dash$/.test(m[2])) put('–');
    } else if (m[4] === '*') now.quiet = true;
    else if (m[4] === '~') put('\u00a0');
    else if (m[4] && '\\{}'.includes(m[4])) put(m[4]);
    else if (m[6]) put(m[6]);
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

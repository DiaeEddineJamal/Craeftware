/*
 * A workbook from what the AI wrote (DECISIONS.md D199): sheets with formats, widths and formulas that go on working
 * in Excel, their results worked out here too, so the app and any reader show them. Written as the file is made of:
 * a few XML parts in a zip.
 */
import { strToU8, zipSync } from 'fflate';
import { POLICY } from './page.js';
import { escapeHtml, isRtl, OfficeError } from './text.js';

type Value = string | number | boolean | null;
type Cell = { value: Value; formula?: string; format: string; bold?: boolean };
type Column = { header: string; width?: number; format: string };
export type Sheet = { name: string; columns: Column[]; rows: Cell[][]; totals: boolean; rtl: boolean };

const FORMATS = /^(text|number|integer|decimal|percent|date|currency(?::[A-Za-z\u0600-\u06ff$€£.]{1,6})?)$/;
export const letters = (n: number): string =>
  (n < 26 ? '' : letters(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
const DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);

/** Commas or semicolons, quotes and all. */
export function csvRows(text: string, tabs = false): string[][] {
  const sep = tabs ? '\t' : (/^[^\n]*;/.test(text) && !/^[^\n;]*,/.test(text) && ';') || ',';
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const end = () => {
    rows.at(-1)!.push(cell);
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) end();
    else if (ch === '\n') {
      end();
      rows.push([]);
    } else if (ch !== '\r') cell += ch;
  }
  end();
  return rows.filter((r) => r.length > 1 || r[0]);
}

export function readBook(source: string): Sheet[] {
  let raw: any;
  try {
    raw = JSON.parse(source.replace(/^\ufeff/, ''));
  } catch (e) {
    throw new OfficeError(`It is not valid JSON: ${(e as Error).message}`);
  }
  const all: any[] = Array.isArray(raw?.sheets) ? raw.sheets : raw?.columns ? [raw] : [];
  if (!all.length) throw new OfficeError('It has no "sheets".');
  const taken = new Set<string>();
  const sheets = all.map((s, n): Sheet => {
    // what Excel takes for a name: no []:*?/\, 31 letters, each once
    let name =
      String(s?.name ?? '')
        .replace(/[[\]:*?/\\]/g, ' ')
        .trim()
        .slice(0, 31) || `Sheet${n + 1}`;
    if (taken.has(name.toLowerCase())) name = `${name.slice(0, 27)} ${n + 1}`;
    taken.add(name.toLowerCase());
    if (!Array.isArray(s?.columns) || !s.columns.length) throw new OfficeError(`Sheet "${name}" has no "columns".`);
    const columns: Column[] = s.columns.map((c: any) => ({
      header: String(typeof c === 'string' ? c : (c?.header ?? '')),
      ...(Number(c?.width) > 0 ? { width: Math.min(100, Number(c.width)) } : {}),
      format: FORMATS.test(String(c?.format ?? '')) ? String(c.format) : '',
    }));
    const cellOf = (v: any, i: number, more: Partial<Cell> = {}): Cell => {
      const own = v !== null && typeof v === 'object' ? v : { value: v };
      const format = FORMATS.test(String(own.format ?? '')) ? String(own.format) : columns[i]!.format;
      const x = own.value ?? null;
      if (typeof x === 'string' && /^=.+/.test(x))
        return { value: null, formula: x.slice(1), format, bold: own.bold === true, ...more };
      return { value: typeof x === 'object' ? null : x, format, bold: own.bold === true, ...more };
    };
    const rows: Cell[][] = (Array.isArray(s.rows) ? s.rows : []).map((r: any) =>
      columns.map((_, i) => cellOf(r?.[i], i)),
    );
    const totals = Array.isArray(s.totals) && s.totals.length > 0;
    if (totals)
      rows.push(
        columns.map((_, i) =>
          cellOf(
            /^sum$/i.test(String(s.totals[i] ?? ''))
              ? `=SUM(${letters(i)}2:${letters(i)}${rows.length + 1})`
              : s.totals[i],
            i,
            { bold: true },
          ),
        ),
      );
    return { name, columns, rows, totals, rtl: isRtl(columns.map((c) => c.header).join(' ')) };
  });
  work(sheets);
  return sheets;
}
/** A plain table as a book: numbers written as numbers are ones. */
export function bookOf(text: string, name: string, tabs = false): Sheet[] {
  const [head = [], ...rows] = csvRows(text, tabs);
  const number = (s: string) => (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s.trim()) && s.trim().length < 16 ? Number(s) : s);
  return readBook(
    JSON.stringify({ sheets: [{ name, columns: head.length ? head : [''], rows: rows.map((r) => r.map(number)) }] }),
  );
}

/* The formulas: numbers, texts, cells of any sheet, + - * / ^ & and comparisons, and the functions below. */
class Unknown extends Error {}
class Bad extends Error {}
const TOKEN =
  /\s*(?:((?:'(?:[^']|'')+'|[\p{L}_][\p{L}\d_.]*)!)?(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?(?![\p{L}\d(])|(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|"((?:[^"]|"")*)"|([\p{L}][\p{L}\d.]*)|(<=|>=|<>|[-+*/^&=<>(),;%]))/uy;
type Tok = {
  ref?: [string | undefined, string, string | undefined];
  num?: number;
  str?: string;
  name?: string;
  op?: string;
};
type Many = { many: Value[] };

function work(sheets: Sheet[]) {
  const doing = new Set<Cell>();
  const at = (sheet: Sheet, ref: string): [number, number] => {
    const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref)!;
    return [Number(m[2]) - 2, [...m[1]!.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1];
  };
  const get = (sheet: Sheet, r: number, c: number): Value => {
    if (r === -1) return sheet.columns[c]?.header ?? null;
    const cell = sheet.rows[r]?.[c];
    if (!cell) return null;
    if (cell.formula === undefined || cell.value !== null) return cell.value;
    if (doing.has(cell))
      throw new OfficeError(`Sheet "${sheet.name}", ${letters(c)}${r + 2}: its formula leads back to itself.`);
    doing.add(cell);
    try {
      cell.value = solve(cell.formula, sheet);
    } finally {
      doing.delete(cell);
    }
    return cell.value;
  };
  const num = (v: Value | Many): number => {
    if (v && typeof v === 'object') v = v.many[0] ?? null;
    if (v === null || v === '') return 0;
    const n = typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? (Date.parse(v) - EPOCH) / DAY : Number(v);
    if (!Number.isFinite(n)) throw new Bad('#VALUE!');
    return n;
  };
  const one = (v: Value | Many): Value => (v && typeof v === 'object' ? (v.many[0] ?? null) : v);
  const nums = (args: (Value | Many)[]) =>
    args.flatMap((a) =>
      a && typeof a === 'object' ? a.many.filter((v): v is number => typeof v === 'number') : [num(a)],
    );
  /** Whether a value is what COUNTIF and SUMIF ask for: a value, or ">10". */
  const meets = (v: Value, want: Value): boolean => {
    const m = /^(<=|>=|<>|=|<|>)(.*)$/.exec(String(want ?? ''));
    const x = m ? m[2]! : String(want ?? '');
    const both = typeof v === 'number' && x !== '' && Number.isFinite(Number(x));
    const d = both
      ? (v as number) - Number(x)
      : String(v ?? '')
          .toLowerCase()
          .localeCompare(x.toLowerCase());
    return { '<=': d <= 0, '>=': d >= 0, '<>': d !== 0, '<': d < 0, '>': d > 0, '=': d === 0 }[m?.[1] ?? '=']!;
  };
  const mean = (x: number[]) => {
    if (!x.length) throw new Bad('#DIV/0!');
    return x.reduce((a, b) => a + b, 0) / x.length;
  };
  const to = (x: number, places: number, how: (n: number) => number) => {
    const by = 10 ** places;
    return (Math.sign(x) * how(Math.abs(x) * by + 1e-9)) / by;
  };
  const list = (v: Value | Many) => (v && typeof v === 'object' ? v.many : [v]);
  const FUNCTIONS: Record<string, (a: (Value | Many)[]) => Value> = {
    SUM: (a) => nums(a).reduce((x, y) => x + y, 0),
    AVERAGE: (a) => mean(nums(a)),
    MIN: (a) => Math.min(...(nums(a).length ? nums(a) : [0])),
    MAX: (a) => Math.max(...(nums(a).length ? nums(a) : [0])),
    COUNT: (a) => a.flatMap(list).filter((v) => typeof v === 'number').length,
    COUNTA: (a) => a.flatMap(list).filter((v) => v !== null && v !== '').length,
    MEDIAN: (a) => {
      const x = nums(a).sort((p, q) => p - q);
      return mean(x.length % 2 ? [x[(x.length - 1) / 2]!] : x.slice(x.length / 2 - 1, x.length / 2 + 1));
    },
    PRODUCT: (a) => nums(a).reduce((x, y) => x * y, 1),
    ROUND: ([x, n]) => to(num(x!), num(n ?? 0), (v) => Math.floor(v + 0.5)),
    ROUNDUP: ([x, n]) => to(num(x!), num(n ?? 0), (v) => Math.ceil(v - 2e-9)),
    ROUNDDOWN: ([x, n]) => to(num(x!), num(n ?? 0), Math.floor),
    INT: ([x]) => Math.floor(num(x!)),
    ABS: ([x]) => Math.abs(num(x!)),
    SQRT: ([x]) => Math.sqrt(num(x!)),
    MOD: ([x, y]) => {
      if (!num(y!)) throw new Bad('#DIV/0!');
      return num(x!) - num(y!) * Math.floor(num(x!) / num(y!));
    },
    AND: (a) => a.flatMap(list).every(Boolean),
    OR: (a) => a.flatMap(list).some(Boolean),
    NOT: ([x]) => !one(x!),
    CONCATENATE: (a) =>
      a
        .flatMap(list)
        .map((v) => v ?? '')
        .join(''),
    CONCAT: (a) =>
      a
        .flatMap(list)
        .map((v) => v ?? '')
        .join(''),
    LEN: ([x]) => String(one(x!) ?? '').length,
    UPPER: ([x]) => String(one(x!) ?? '').toUpperCase(),
    LOWER: ([x]) => String(one(x!) ?? '').toLowerCase(),
    COUNTIF: ([r, want]) => list(r!).filter((v) => meets(v, one(want!))).length,
    SUMIF: ([r, want, of]) => {
      const sums = list(of ?? r!);
      return list(r!).reduce<number>(
        (n, v, i) => (meets(v, one(want!)) && typeof sums[i] === 'number' ? n + (sums[i] as number) : n),
        0,
      );
    },
    SUMPRODUCT: (a) =>
      list(a[0]!).reduce<number>((n, _, i) => n + a.reduce<number>((p, x) => p * num(list(x)[i] ?? 0), 1), 0),
  };
  const solve = (formula: string, sheet: Sheet): Value => {
    const toks: Tok[] = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < formula.trimEnd().length) {
      const m = TOKEN.exec(formula);
      if (!m) return null;
      if (m[2]) toks.push({ ref: [m[1]?.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'"), m[2], m[3]] });
      else if (m[4]) toks.push({ num: Number(m[4]) });
      else if (m[5] !== undefined) toks.push({ str: m[5].replace(/""/g, '"') });
      else if (m[6]) toks.push({ name: m[6].toUpperCase() });
      else toks.push({ op: m[7]! });
    }
    let i = 0;
    const op = (...of: string[]) => (toks[i]?.op && of.includes(toks[i]!.op!) ? toks[i++]!.op! : null);
    // `on`: what is not taken by an IF is read, not worked out
    const compare = (on: boolean): Value | Many => {
      let a = join(on);
      for (let o; (o = op('=', '<>', '<', '>', '<=', '>='));) {
        const b = join(on);
        if (!on) continue;
        const [x, y] = [one(a), one(b)];
        const d =
          typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x ?? '')
                .toLowerCase()
                .localeCompare(String(y ?? '').toLowerCase());
        a = { '=': d === 0, '<>': d !== 0, '<': d < 0, '>': d > 0, '<=': d <= 0, '>=': d >= 0 }[o]!;
      }
      return a;
    };
    const join = (on: boolean): Value | Many => {
      let a = sum(on);
      while (op('&')) {
        const b = sum(on);
        if (on) a = `${one(a) ?? ''}${one(b) ?? ''}`;
      }
      return a;
    };
    const sum = (on: boolean): Value | Many => {
      let a = times(on);
      for (let o; (o = op('+', '-'));) {
        const b = times(on);
        if (on) a = o === '+' ? num(a) + num(b) : num(a) - num(b);
      }
      return a;
    };
    const times = (on: boolean): Value | Many => {
      let a = power(on);
      for (let o; (o = op('*', '/'));) {
        const b = power(on);
        if (!on) continue;
        if (o === '/' && !num(b)) throw new Bad('#DIV/0!');
        a = o === '*' ? num(a) * num(b) : num(a) / num(b);
      }
      return a;
    };
    const power = (on: boolean): Value | Many => {
      let a = sign(on);
      while (op('^')) {
        const b = sign(on);
        if (on) a = num(a) ** num(b);
      }
      return a;
    };
    const sign = (on: boolean): Value | Many => {
      if (op('-')) return on ? -num(sign(on)) : (sign(on), null);
      if (op('+')) return sign(on);
      let a = leaf(on);
      while (op('%')) if (on) a = num(a) / 100;
      return a;
    };
    const leaf = (on: boolean): Value | Many => {
      const t = toks[i++];
      if (!t) throw new Unknown();
      if (t.num !== undefined) return t.num;
      if (t.str !== undefined) return t.str;
      if (t.op === '(') {
        const a = compare(on);
        if (!op(')')) throw new Unknown();
        return a;
      }
      if (t.ref) {
        const [other, from, till] = t.ref;
        const where = other === undefined ? sheet : sheets.find((s) => s.name.toLowerCase() === other.toLowerCase());
        if (!where) throw new Bad('#REF!');
        if (!on) return null;
        const [r, c] = at(where, from);
        if (!till) return get(where, r, c);
        const [r2, c2] = at(where, till);
        const many: Value[] = [];
        for (let y = Math.min(r, r2); y <= Math.min(Math.max(r, r2), where.rows.length); y++)
          for (let x = Math.min(c, c2); x <= Math.max(c, c2); x++) many.push(get(where, y, x));
        return { many };
      }
      if (t.name === 'TRUE' || t.name === 'FALSE') return t.name === 'TRUE';
      if (!t.name || !op('(')) throw new Unknown();
      const args: (Value | Many)[] = [];
      const more = () => !!op(',', ';');
      if (t.name === 'IF' || t.name === 'IFERROR') {
        if (t.name === 'IF') {
          const yes = !!one(compare(on));
          const a = more() ? compare(on && yes) : true;
          const b = more() ? compare(on && !yes) : false;
          if (!op(')')) throw new Unknown();
          return yes ? a : b;
        }
        const start = i;
        let a: Value | Many = null;
        let failed = false;
        try {
          a = compare(on);
        } catch (e) {
          if (!(e instanceof Bad)) throw e;
          failed = true;
          i = start;
          compare(false);
        }
        const b = more() ? compare(on && failed) : '';
        if (!op(')')) throw new Unknown();
        return failed ? b : a;
      }
      if (!op(')')) {
        do args.push(compare(on));
        while (more());
        if (!op(')')) throw new Unknown();
      }
      const f = FUNCTIONS[t.name];
      if (!f) throw new Unknown();
      return on ? f(args) : null;
    };
    try {
      const v = one(compare(true));
      if (i < toks.length) throw new Unknown();
      return typeof v === 'number' ? Math.round(v * 1e10) / 1e10 : v;
    } catch (e) {
      if (e instanceof Bad) return e.message;
      // one Excel knows and this does not: Excel works it out as it opens the file
      if (e instanceof Unknown) return null;
      throw e;
    }
  };
  for (const s of sheets) s.rows.forEach((r, y) => r.forEach((_, x) => get(s, y, x)));
}

/** A cell as it is read. */
export function shown({ value, formula, format }: Cell): string {
  if (value === null) return formula === undefined ? '' : `=${formula}`;
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return value;
  const n = (min: number, max = min) =>
    value.toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });
  if (format === 'integer') return n(0);
  if (format === 'decimal') return n(2);
  if (format === 'percent') return `${(value * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
  if (format.startsWith('currency')) return `${n(2)}${format.includes(':') ? ` ${format.slice(9)}` : ''}`;
  if (format === 'date') return new Date(EPOCH + value * DAY).toISOString().slice(0, 10);
  if (format === 'number') return n(0, 2);
  return String(value);
}
const isNumber = (c: Cell) => typeof c.value === 'number';

const x = (text: string) =>
  text
    // what XML cannot hold
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function makeSheet(sheets: Sheet[], accent = '#1f3a5f'): Buffer {
  const codes: Record<string, string> = {
    integer: '#,##0',
    decimal: '#,##0.00',
    number: '#,##0.##',
    percent: '0.0%',
    date: 'yyyy\\-mm\\-dd',
    text: '@',
  };
  const formats: string[] = [];
  /** Each look a cell can have, once: 0 plain, 1 and 2 the heads. */
  const looks: string[] = [];
  const lookOf = (c: Cell, total: boolean): number => {
    const code = c.format.startsWith('currency')
      ? `#,##0.00${c.format.includes(':') ? ` "${c.format.slice(9)}"` : ''}`
      : codes[c.format];
    // a whole number written "#,##0.##" would show its point
    const right =
      c.format === 'number' && typeof c.value === 'number' && Number.isInteger(c.value) ? codes.integer : code;
    if (right && !formats.includes(right)) formats.push(right);
    const xf = `<xf numFmtId="${right ? 164 + formats.indexOf(right) : 0}" fontId="${c.bold ? 1 : 0}" fillId="0" borderId="${total ? 2 : 1}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="${typeof c.value === 'string' && c.value.length > 45 ? 1 : 0}"/></xf>`;
    if (!looks.includes(xf)) looks.push(xf);
    return looks.indexOf(xf) + 3;
  };
  const pages = sheets.map((s) => {
    const wide = s.columns.map((c, i) => {
      const most = Math.max(
        c.header.length + 3,
        ...s.rows.map((r) => (r[i]!.value === null && r[i]!.formula ? 10 : shown(r[i]!).length + 2)),
      );
      return c.width ?? Math.min(48, Math.max(9, most));
    });
    const row = (n: number, cells: string[], tall = 18) =>
      `<row r="${n}" ht="${tall}" customHeight="${tall === 18 ? 0 : 1}">${cells.join('')}</row>`;
    const cell = (c: Cell, i: number, n: number, last: boolean) => {
      const ref = `r="${letters(i)}${n}" s="${lookOf(c, last && s.totals)}"`;
      const f = c.formula === undefined ? '' : `<f>${x(c.formula)}</f>`;
      let { value } = c;
      if (c.format === 'date' && typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value))
        value = (Date.parse(value) - EPOCH) / DAY;
      if (value === null) return `<c ${ref}>${f}</c>`;
      if (typeof value === 'number') return `<c ${ref}>${f}<v>${value}</v></c>`;
      if (typeof value === 'boolean') return `<c ${ref} t="b">${f}<v>${Number(value)}</v></c>`;
      if (f)
        return /^#(?:DIV\/0!|VALUE!|REF!)$/.test(value)
          ? `<c ${ref} t="e">${f}<v>${value}</v></c>`
          : `<c ${ref} t="str">${f}<v>${x(value)}</v></c>`;
      return `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${x(value)}</t></is></c>`;
    };
    const end = `${letters(s.columns.length - 1)}${s.rows.length + 1 - (s.totals ? 1 : 0)}`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"${s.rtl ? ' rightToLeft="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18" customHeight="1"/><cols>${wide.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${row(
      1,
      s.columns.map(
        (c, i) =>
          `<c r="${letters(i)}1" s="${s.rows.some((r) => isNumber(r[i]!)) ? 2 : 1}" t="inlineStr"><is><t xml:space="preserve">${x(c.header)}</t></is></c>`,
      ),
      24,
    )}${s.rows
      .map((r, n) =>
        row(
          n + 2,
          r.map((c, i) => cell(c, i, n + 2, n === s.rows.length - 1)),
        ),
      )
      .join(
        '',
      )}</sheetData>${s.rows.length ? `<autoFilter ref="A1:${end}"/>` : ''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${s.columns.length > 6 ? 'landscape' : 'portrait'}" fitToHeight="0"/></worksheet>`;
  });
  const thin = (c: string) => `<bottom style="thin"><color rgb="${c}"/></bottom>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="${formats.length || 1}">${(formats.length ? formats : ['General']).map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${x(f)}"/>`).join('')}</numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${accent.slice(1).toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/>${thin('FFE3E3E3')}<diagonal/></border><border><left/><right/><top style="medium"><color rgb="FF${accent.slice(1).toUpperCase()}"/></top><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${looks.length + 3}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>${looks.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pack = 'http://schemas.openxmlformats.org/package/2006';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const parts: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${pages.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    // the filter of each sheet is named, as Excel does, or it says the file needs repair
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${sheets.map((s, i) => (s.rows.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${x(s.name.replace(/'/g, "''"))}'!$A$1:$${letters(s.columns.length - 1)}$${s.rows.length + 1 - (s.totals ? 1 : 0)}</definedName>` : '')).join('')}<definedName name="_xlnm.Print_Titles" localSheetId="0">'${x(sheets[0]!.name.replace(/'/g, "''"))}'!$1:$1</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${pack}/relationships">${pages.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${pages.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': styles,
    ...Object.fromEntries(pages.map((p, i) => [`xl/worksheets/sheet${i + 1}.xml`, p])),
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)]))));
}

export type SheetView = {
  name: string;
  rtl: boolean;
  totals: boolean;
  head: string[];
  rows: { text: string; number?: true; bold?: true; formula?: string }[][];
};
/** What the app shows. */
export const viewOf = (sheets: Sheet[]): SheetView[] =>
  sheets.map((s) => ({
    ...{ name: s.name, rtl: s.rtl, totals: s.totals, head: s.columns.map((c) => c.header) },
    rows: s.rows.map((r) =>
      r.map((c) => ({
        text: shown(c),
        ...(isNumber(c) ? { number: true as const } : {}),
        ...(c.bold ? { bold: true as const } : {}),
        ...(c.formula === undefined ? {} : { formula: c.formula }),
      })),
    ),
  }));
export const csvOf = (s: Sheet) =>
  '\ufeff' +
  [
    s.columns.map((c) => c.header),
    ...s.rows.map((r) => r.map((c) => (typeof c.value === 'number' ? String(c.value) : shown(c)))),
  ]
    .map((r) => r.map((c) => (/[",\n;]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(','))
    .join('\r\n');

export function sheetPage(sheets: Sheet[], title: string, accent = '${accent}'): string {
  const many = sheets.length > 1;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${POLICY(false)}<title>${escapeHtml(title)}</title><style>
@page{size:A4 ${sheets.some((s) => s.columns.length > 6) ? 'landscape' : 'portrait'};margin:14mm;@bottom-center{content:counter(page);font:9pt Calibri,Arial;color:#767676}}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font:10pt Calibri,Carlito,Arial,sans-serif}section+section{break-before:page}h2{font-size:14pt;margin:0 0 8pt;color:${accent}}
table{border-collapse:collapse;width:100%}thead{display:table-header-group}tr{break-inside:avoid}th{background:${accent};color:#fff;text-align:start}th,td{padding:4pt 6pt;border-bottom:.5pt solid #e3e3e3;overflow-wrap:break-word}.n{text-align:end;font-variant-numeric:tabular-nums}.b{font-weight:700}.t td{border-top:1.25pt solid ${accent};border-bottom:0}
@media screen{body{max-width:75rem;margin-inline:auto;padding:32px 24px;font-size:11pt}section{overflow-x:auto}section+section{margin-top:32px}}
</style></head><body>${viewOf(sheets)
    .map(
      (s) =>
        `<section dir="${s.rtl ? 'rtl' : 'ltr'}">${many ? `<h2>${escapeHtml(s.name)}</h2>` : ''}<table><thead><tr>${s.head.map((h, i) => `<th class="${s.rows.some((r) => r[i]!.number) ? 'n' : ''}">${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${s.rows.map((r, n) => `<tr class="${s.totals && n === s.rows.length - 1 ? 't' : ''}">${r.map((c) => `<td class="${c.number ? 'n ' : ''}${c.bold ? 'b' : ''}">${escapeHtml(c.text)}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`,
    )
    .join('')}</body></html>`;
}

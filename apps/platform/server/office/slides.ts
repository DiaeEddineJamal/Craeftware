/*
 * A presentation from what the AI wrote (DECISIONS.md D199). Each slide is placed once, in inches, for the two ways it
 * is made: a PowerPoint file, where everything can be changed (texts, tables, charts), and the page that shows it in
 * the app and is printed as a PDF.
 */
import PptxGenJS from 'pptxgenjs';
import { POLICY } from './page.js';
import { colour, dataUrl, escapeHtml, fontName, isRtl, OfficeError, type Picture, type Pictures } from './text.js';

const W = 13.333;
const H = 7.5;
const EDGE = 0.85;

type Point = string | { text: string; points?: string[] };
export type Chart = {
  type: 'bar' | 'column' | 'line' | 'area' | 'pie';
  labels: string[];
  series: { name: string; values: number[] }[];
  unit?: string;
};
type Column = { title?: string; text?: string; points?: Point[]; image?: string };
type Slide = {
  layout?: string;
  title?: string;
  subtitle?: string;
  text?: string;
  points?: Point[];
  columns?: Column[];
  image?: string;
  caption?: string;
  table?: { head: string[]; rows: string[][] };
  chart?: Chart;
  quote?: string;
  by?: string;
  numbers?: { value: string; label: string }[];
  notes?: string;
};
type Deck = {
  title: string;
  slides: Slide[];
  look: { accent: string; ground: string; ink: string; quiet: string; soft: string; font: string; dark: boolean };
};

type Para = { text: string; size: number; bold?: boolean; color?: string; dot?: 0 | 1 | 2; gap?: number };
type Piece =
  | { is: 'box'; x: number; y: number; w: number; h: number; fill: string; round?: number }
  | {
      is: 'text';
      x: number;
      y: number;
      w: number;
      h: number;
      paras: Para[];
      at?: 'top' | 'middle' | 'bottom';
      center?: boolean;
    }
  | { is: 'image'; x: number; y: number; w: number; h: number; picture: Picture; alt: string }
  | { is: 'table'; x: number; y: number; w: number; h: number; head: string[]; rows: string[][]; size: number }
  | { is: 'chart'; x: number; y: number; w: number; h: number; chart: Chart };
type Placed = { ground: string; pieces: Piece[]; notes?: string };

const words = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const mix = (a: string, b: string, part: number) =>
  `#${[1, 3, 5]
    .map((i) =>
      Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - part) + parseInt(b.slice(i, i + 2), 16) * part)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const bright = (hex: string) =>
  (parseInt(hex.slice(1, 3), 16) * 299 + parseInt(hex.slice(3, 5), 16) * 587 + parseInt(hex.slice(5, 7), 16) * 114) /
  1000;
/** White or near black, whichever is read on this. */
const over = (hex: string) => (bright(hex) > 150 ? '#1b1b1f' : '#ffffff');

const point = (v: unknown): Point[] => {
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const text = words(o.text ?? o.title);
    const points = list(o.points ?? o.bullets)
      .map(words)
      .filter(Boolean);
    return text ? [points.length ? { text, points } : text] : [];
  }
  return words(v) ? [words(v)] : [];
};

export function readDeck(source: string): Deck {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(source.replace(/^\ufeff/, ''));
  } catch (e) {
    throw new OfficeError(`It is not valid JSON: ${(e as Error).message}`);
  }
  const all = list(raw?.slides);
  if (!all.length) throw new OfficeError('It has no "slides".');
  const theme = (raw.theme ?? {}) as Record<string, unknown>;
  const accent = colour(theme.accent, '#2f5fd0');
  const ground = colour(theme.background, theme.background === 'dark' ? '#17181c' : '#ffffff');
  const ink = over(ground);
  const slides = all.map((v, n): Slide => {
    const s = (v ?? {}) as Record<string, any>;
    const wrong = (what: string) => new OfficeError(`Slide ${n + 1}: ${what}`);
    let chart: Chart | undefined;
    if (s.chart) {
      const labels = list(s.chart.labels).map(words);
      const series = list(s.chart.series).map((x: any, i) => ({
        name: words(x?.name) || `Series ${i + 1}`,
        values: list(x?.values).map(Number),
      }));
      if (!labels.length || !series.length) throw wrong('its chart needs "labels" and "series".');
      if (series.some((x) => x.values.length !== labels.length || x.values.some((y) => !Number.isFinite(y))))
        throw wrong('each series of its chart needs one number for each label.');
      const type = ['bar', 'column', 'line', 'area', 'pie'].includes(s.chart.type) ? s.chart.type : 'column';
      chart = {
        type,
        labels,
        series: type === 'pie' ? series.slice(0, 1) : series,
        unit: words(s.chart.unit) || undefined,
      };
    }
    const head = list(s.table?.head).map(words);
    if (s.table && !head.length) throw wrong('its table needs a "head".');
    return {
      layout: words(s.layout).toLowerCase(),
      title: words(s.title),
      subtitle: words(s.subtitle),
      text: words(s.text),
      points: list(s.points ?? s.bullets).flatMap(point),
      columns: list(s.columns)
        .slice(0, 4)
        .map((c: any) => ({
          title: words(c?.title),
          text: words(c?.text),
          points: list(c?.points ?? c?.bullets).flatMap(point),
          image: words(c?.image),
        })),
      image: words(s.image),
      caption: words(s.caption),
      ...(head.length
        ? { table: { head, rows: list(s.table.rows).map((r) => head.map((_, i) => words(list(r)[i]))) } }
        : {}),
      ...(chart ? { chart } : {}),
      quote: words(s.quote),
      by: words(s.by ?? s.author),
      numbers: list(s.numbers)
        .slice(0, 4)
        .map((x: any) => ({ value: words(x?.value), label: words(x?.label) }))
        .filter((x) => x.value),
      notes: words(s.notes),
    };
  });
  return {
    title: words(raw.title) || slides[0]!.title || '',
    slides,
    look: {
      accent,
      ground,
      ink,
      quiet: mix(ink, ground, 0.42),
      soft: mix(ground, ink, 0.05),
      font: fontName(theme.font, 'Segoe UI'),
      dark: ink === '#ffffff',
    },
  };
}

/** How tall these are in a box this wide, in inches; a little more than in truth, so nothing runs over. */
const tall = (paras: Para[], w: number) =>
  paras.reduce((sum, p) => {
    const room = w - (p.dot ? 0.3 * p.dot : 0);
    const letters = Math.max(1, Math.floor(room / ((p.size / 72) * (p.bold ? 0.53 : 0.48))));
    // words are not cut: a line rarely fills
    const lines = p.text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 1.06) / letters)), 0);
    return sum + (lines * p.size * 1.25 + (p.gap ?? 0)) / 72;
  }, 0);
/** The same, smaller as far as they must be to fit. */
function fit(paras: Para[], w: number, h: number, least = 0.55): Para[] {
  for (let by = 1; by > least; by -= 0.05) {
    const now = paras.map((p) => ({ ...p, size: Math.round(p.size * by), gap: (p.gap ?? 0) * by }));
    if (tall(now, w) <= h) return now;
  }
  return paras.map((p) => ({ ...p, size: Math.max(9, Math.round(p.size * least)), gap: (p.gap ?? 0) * least }));
}

function place(deck: Deck, pictures: Pictures): Placed[] {
  const { accent, ground, ink, quiet, soft } = deck.look;
  const out: Placed[] = [];
  deck.slides.forEach((s, n) => {
    const pieces: Piece[] = [];
    const kind = s.layout || (n === 0 && !s.points?.length && !s.columns?.length ? 'title' : '');
    const text = (
      x: number,
      y: number,
      w: number,
      h: number,
      paras: Para[],
      more: { at?: 'top' | 'middle' | 'bottom'; center?: boolean } = {},
    ) =>
      paras.some((p) => p.text) &&
      pieces.push({
        is: 'text',
        x,
        y,
        w,
        h,
        paras: fit(
          paras.filter((p) => p.text),
          w,
          h,
        ),
        ...more,
      });
    const bodyOf = (c: Pick<Slide, 'text' | 'points'>, size: number): Para[] => [
      ...(c.text ? c.text.split(/\n+/).map((t) => ({ text: t, size, color: ink, gap: 9 })) : []),
      ...(c.points ?? []).flatMap((p): Para[] =>
        typeof p === 'string'
          ? [{ text: p, size, dot: 1, gap: 9 }]
          : [
              { text: p.text, size, dot: 1, gap: 4 },
              ...p.points!.map((t): Para => ({ text: t, size: Math.round(size * 0.84), dot: 2, color: quiet, gap: 5 })),
            ],
      ),
    ];
    /** A picture whole in its place, in the middle of it. */
    const picture = (name: string | undefined, x: number, y: number, w: number, h: number, alt = '') => {
      const p = name ? pictures(name) : null;
      if (!p) return false;
      const by = Math.min(w / p.width, h / p.height);
      const [pw, ph] = [p.width * by, p.height * by];
      pieces.push({
        is: 'image',
        x: x + (w - pw) / 2,
        y: y + (h - ph) / 2,
        w: pw,
        h: ph,
        picture: p,
        alt: alt || s.title || '',
      });
      return true;
    };

    if (kind === 'title' || kind === 'closing') {
      const beside = picture(s.image, 8.1, 0.85, 4.4, H - 1.7);
      const w = beside ? 6.7 : 10.6;
      pieces.unshift({ is: 'box', x: 0, y: 0, w: 0.22, h: H, fill: accent });
      text(EDGE + 0.15, 1.3, w, 2.75, [{ text: s.title!, size: 50, bold: true }], { at: 'bottom' });
      text(EDGE + 0.15, 4.25, w, 1.5, [{ text: s.subtitle || s.text!, size: 22, color: quiet }]);
      text(EDGE + 0.15, 6.35, w, 0.5, [{ text: s.by!, size: 14, color: quiet }], { at: 'bottom' });
      return void out.push({ ground, pieces, notes: s.notes });
    }
    if (kind === 'section') {
      const on = over(accent);
      text(EDGE, 2.1, W - 2 * EDGE, 2.2, [{ text: s.title!, size: 46, bold: true, color: on }], { at: 'bottom' });
      text(EDGE, 4.5, W - 2 * EDGE, 1.3, [{ text: s.subtitle || s.text!, size: 21, color: mix(on, accent, 0.2) }]);
      return void out.push({ ground: accent, pieces, notes: s.notes });
    }
    if (s.quote) {
      text(
        1.7,
        1.2,
        W - 3.4,
        3.9,
        [{ text: `\u201c${s.quote.replace(/^["\u201c\u00ab]\s*|\s*["\u201d\u00bb]$/g, '')}\u201d`, size: 34 }],
        { at: 'middle', center: true },
      );
      text(1.7, 5.3, W - 3.4, 0.7, [{ text: s.by!, size: 17, color: quiet }], { center: true });
      return void out.push({ ground, pieces, notes: s.notes });
    }

    // every other slide: its title, then what it holds, in the room that is left
    const width = W - 2 * EDGE;
    text(EDGE, 0.55, width, 0.95, [{ text: s.title!, size: 32, bold: true }], { at: 'middle' });
    let top = s.title ? 1.65 : 0.75;
    if (s.subtitle) {
      text(EDGE, 1.45, width, 0.45, [{ text: s.subtitle, size: 17, color: quiet }]);
      top = 2.1;
    }
    const bottom = H - 0.75;
    const foot = (room: number) => text(EDGE, room, width, 0.4, [{ text: s.caption!, size: 13, color: quiet }]);
    const end = s.caption ? bottom - 0.5 : bottom;
    const paras = bodyOf(s, 21);
    const main = (x: number, w: number) => {
      if (s.chart) pieces.push({ is: 'chart', x, y: top, w, h: end - top, chart: s.chart });
      else if (s.table) {
        const { head, rows } = s.table;
        const size = Math.max(
          9,
          Math.min(
            16,
            Math.floor(((end - top) * 72) / (rows.length + 1) / 2.05),
            Math.floor((w * 72) / head.length / 7),
          ),
        );
        const h = Math.min(end - top, ((rows.length + 1) * size * 2.05) / 72);
        pieces.push({ is: 'table', x, y: top, w, h, head, rows, size });
      } else if (!picture(s.image, x, top, w, end - top, s.caption)) return false;
      if (s.caption) foot(end + 0.1);
      return true;
    };
    if (s.numbers?.length) {
      const gap = 0.35;
      const w = (width - gap * (s.numbers.length - 1)) / s.numbers.length;
      const h = paras.length ? 2.3 : 2.9;
      const y = paras.length ? top + 0.1 : top + (bottom - top - h) / 2 - 0.3;
      // side by side, they are of one size: the one the longest takes
      const size = Math.min(
        ...s.numbers.map((x) => fit([{ text: x.value, size: 44, bold: true }], w - 0.6, h * 0.45)[0]!.size),
      );
      s.numbers.forEach((x, i) => {
        const at = EDGE + i * (w + gap);
        pieces.push({ is: 'box', x: at, y, w, h, fill: soft, round: 0.12 });
        text(
          at + 0.3,
          y + 0.3,
          w - 0.6,
          h * 0.45,
          [{ text: x.value, size, bold: true, color: deck.look.dark ? mix(accent, '#ffffff', 0.35) : accent }],
          { at: 'bottom' },
        );
        text(at + 0.3, y + 0.42 + h * 0.45, w - 0.6, h * 0.55 - 0.65, [{ text: x.label, size: 16, color: quiet }]);
      });
      if (paras.length) text(EDGE, y + h + 0.35, width, bottom - y - h - 0.35, paras);
    } else if (s.columns?.length) {
      const gap = 0.45;
      const w = (width - gap * (s.columns.length - 1)) / s.columns.length;
      const y = paras.length ? top + Math.min(1.2, tall(paras, width)) + 0.2 : top;
      if (paras.length) text(EDGE, top, width, y - top - 0.1, paras);
      // as tall as the fullest needs, not a box half empty
      const h = s.columns.some((c) => c.image && pictures(c.image))
        ? bottom - y
        : Math.min(
            bottom - y,
            Math.max(
              2.2,
              ...s.columns.map(
                (c) => tall([{ text: c.title!, size: 21, bold: true, gap: 8 }, ...bodyOf(c, 17)], w - 0.6) + 0.75,
              ),
            ),
          );
      s.columns.forEach((c, i) => {
        const at = EDGE + i * (w + gap);
        pieces.push({ is: 'box', x: at, y, w, h: h, fill: soft, round: 0.12 });
        const has = picture(c.image, at + 0.3, y + 0.3, w - 0.6, h * 0.42, c.title);
        const from = has ? y + 0.45 + h * 0.42 : y + 0.3;
        text(at + 0.3, from, w - 0.6, y + h - from - 0.25, [
          { text: c.title!, size: 21, bold: true, gap: 8 },
          ...bodyOf(c, 17),
        ]);
      });
    } else if (paras.length && (s.chart || s.table || (s.image && pictures(s.image)))) {
      text(EDGE, top, 4.5, bottom - top, bodyOf(s, 19));
      main(EDGE + 4.9, width - 4.9);
    } else if (!main(EDGE, width)) text(EDGE, top, width, bottom - top, paras);
    out.push({ ground, pieces, notes: s.notes });
  });
  return out;
}

/** The colours of a chart's series: the accent, then its neighbours on the wheel, quieter. */
function shades(accent: string, n: number, dark: boolean): string[] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16) / 255) as [number, number, number];
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = hi - lo;
  const hue = !d ? 210 : 60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4);
  const hsl = (h: number, s: number, l: number) => {
    const f = (k: number) => {
      const m = (k + h / 30) % 12;
      return Math.round((l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(m - 3, 9 - m, 1))) * 255);
    };
    return `#${[f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  };
  return Array.from({ length: n }, (_, i) =>
    i
      ? hsl((hue + [0, 165, 45, 210, 95, 285][i % 6]!) % 360, 0.42, (dark ? 0.62 : 0.5) + 0.08 * Math.floor(i / 6))
      : dark
        ? mix(accent, '#ffffff', 0.25)
        : accent,
  );
}

export async function makeSlides(source: string, pictures: Pictures): Promise<Buffer> {
  const deck = readDeck(source);
  const { look } = deck;
  // its types and its module do not agree on the default export
  const pptx: PptxGenJS.default = new ((PptxGenJS as any).default ?? PptxGenJS)();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = deck.title;
  pptx.theme = { headFontFace: look.font, bodyFontFace: look.font };
  const hex = (c: string) => c.slice(1).toUpperCase();
  place(deck, pictures).forEach((s, n) => {
    const slide = pptx.addSlide();
    slide.background = { color: hex(s.ground) };
    for (const p of s.pieces) {
      const at = { x: p.x, y: p.y, w: p.w, h: p.h };
      if (p.is === 'box')
        slide.addShape(p.round ? 'roundRect' : 'rect', {
          ...at,
          fill: { color: hex(p.fill) },
          ...(p.round ? { rectRadius: p.round } : {}),
        });
      if (p.is === 'image') slide.addImage({ ...at, data: dataUrl(p.picture).slice(5), altText: p.alt });
      if (p.is === 'text')
        slide.addText(
          p.paras.map((x) => ({
            text: x.text,
            options: {
              fontSize: x.size,
              bold: !!x.bold,
              color: hex(x.color ?? look.ink),
              breakLine: true,
              paraSpaceAfter: x.gap ?? 0,
              ...(isRtl(x.text) ? { rtlMode: true, align: p.center ? ('center' as const) : ('right' as const) } : {}),
              ...(x.dot ? { bullet: { indent: 16 }, indentLevel: x.dot - 1 } : {}),
            },
          })),
          {
            ...at,
            margin: 0,
            fontFace: look.font,
            valign: p.at ?? 'top',
            align: p.center ? 'center' : p.paras.every((x) => isRtl(x.text)) ? 'right' : 'left',
            fit: 'shrink',
          },
        );
      if (p.is === 'table') {
        const border = { type: 'solid' as const, pt: 0.75, color: hex(mix(look.ground, look.ink, 0.18)) };
        const none = { type: 'none' as const };
        const cell = (text: string, head: boolean) => ({
          text,
          options: {
            fontSize: p.size,
            bold: head,
            color: hex(head ? over(look.accent) : look.ink),
            ...(head ? { fill: { color: hex(look.accent) } } : {}),
            border: [none, none, border, none] as any,
            valign: 'middle' as const,
            align: isRtl(text) ? ('right' as const) : ('left' as const),
          },
        });
        slide.addTable([p.head.map((c) => cell(c, true)), ...p.rows.map((r) => r.map((c) => cell(c, false)))], {
          ...at,
          fontFace: look.font,
          margin: [0.04, 0.12, 0.04, 0.12],
          rowH: p.h / (p.rows.length + 1),
          colW: widths(p.head, p.rows).map((x) => x * p.w),
        });
      }
      if (p.is === 'chart') {
        const { type, labels, series, unit } = p.chart;
        const colors = shades(look.accent, type === 'pie' ? labels.length : series.length, look.dark).map(hex);
        const small = { color: hex(look.quiet), fontFace: look.font };
        const whole = series.every((x) => x.values.every(Number.isInteger));
        // a long unit is said once, beside the axis
        const near = unit && unit.length <= 4 ? unit : '';
        const format = `${whole ? '#,##0' : '#,##0.0#'}${near ? (near === '%' ? '"%"' : ` "${near.replace(/"/g, '')}"`) : ''}`;
        slide.addChart(
          type === 'pie'
            ? pptx.ChartType.pie
            : type === 'line'
              ? pptx.ChartType.line
              : type === 'area'
                ? pptx.ChartType.area
                : pptx.ChartType.bar,
          series.map((x) => ({ name: x.name, labels, values: x.values })),
          {
            ...at,
            chartColors: colors,
            ...(type === 'bar'
              ? { barDir: 'bar' as const, catAxisOrientation: 'maxMin' as 'minMax' }
              : type === 'column'
                ? { barDir: 'col' as const }
                : {}),
            barGapWidthPct: 60,
            showLegend: type === 'pie' || series.length > 1,
            legendPos: 'b',
            legendFontSize: 12,
            legendColor: small.color,
            legendFontFace: look.font,
            showValue: (type === 'bar' || type === 'column') && series.length === 1,
            showPercent: type === 'pie',
            dataLabelFontSize: 12,
            dataLabelColor: type === 'pie' ? 'FFFFFF' : hex(look.ink),
            dataLabelFormatCode: type === 'pie' ? '0%' : format,
            dataLabelPosition: type === 'pie' ? 'ctr' : type === 'bar' || type === 'column' ? 'outEnd' : undefined,
            ...(type === 'pie'
              ? { dataBorder: { pt: 1.5, color: hex(look.ground) } }
              : {
                  catAxisLabelColor: small.color,
                  catAxisLabelFontSize: 12,
                  catAxisLabelFontFace: look.font,
                  valAxisLabelColor: small.color,
                  valAxisLabelFontSize: 12,
                  valAxisLabelFontFace: look.font,
                  valAxisLabelFormatCode: format,
                  ...(unit && !near
                    ? {
                        showValAxisTitle: true,
                        valAxisTitle: unit,
                        valAxisTitleColor: small.color,
                        valAxisTitleFontSize: 12,
                        valAxisTitleFontFace: look.font,
                      }
                    : {}),
                  valAxisLineShow: false,
                  valGridLine: { color: hex(mix(look.ground, look.ink, 0.12)), size: 0.75 },
                  catGridLine: { style: 'none' as const },
                }),
            lineSize: 2.5,
            lineDataSymbolSize: 7,
          },
        );
      }
    }
    if (n)
      slide.slideNumber = {
        x: W - 1.35,
        y: H - 0.5,
        w: 0.5,
        h: 0.3,
        fontSize: 11,
        color: hex(mix(over(s.ground), s.ground, 0.45)),
        fontFace: look.font,
        align: 'right',
        margin: 0,
      };
    if (s.notes) slide.addNotes(s.notes);
  });
  return (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
}

/** The part of the width each column takes, by what it holds. */
function widths(head: string[], rows: string[][]): number[] {
  const longest = head.map((h, i) => Math.min(40, Math.max(6, h.length * 1.15, ...rows.map((r) => r[i]!.length))));
  const all = longest.reduce((a, b) => a + b, 0);
  return longest.map((n) => n / all);
}

const NICE = [1, 2, 2.5, 5, 10];
/** A chart as a drawing, for the page. Its units are points, 72 to the inch. */
function drawn({ type, labels, series, unit }: Chart, w: number, h: number, look: Deck['look']): string {
  const [pw, ph] = [w * 72, h * 72];
  const colors = shades(look.accent, type === 'pie' ? labels.length : series.length, look.dark);
  const near = unit && unit.length <= 4 ? unit : '';
  const say = (v: number) =>
    `${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}${near ? (near === '%' ? '%' : ` ${near}`) : ''}`;
  const t = (x: number, y: number, s: string, anchor = 'middle', fill = look.quiet, size = 12) =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-size="${size}" fill="${fill}">${escapeHtml(s)}</text>`;
  const names = type === 'pie' ? labels : series.map((s) => s.name);
  const legend = type === 'pie' || series.length > 1;
  const wide = names.map((s) => s.length * 6.6 + 30);
  let lx = Math.max(0, (pw - wide.reduce((a, b) => a + b, 0)) / 2);
  const key = legend
    ? names
        .map((s, i) => {
          const at = lx;
          lx += wide[i]!;
          return `<rect x="${at}" y="${ph - 14}" width="10" height="10" rx="2" fill="${colors[i]}"/>${t(at + 15, ph - 5, s, 'start')}`;
        })
        .join('')
    : '';
  const bottom = ph - (legend ? 30 : 6);
  let art = '';
  if (type === 'pie') {
    const values = series[0]!.values.map((v) => Math.max(0, v));
    const all = values.reduce((a, b) => a + b, 0) || 1;
    const r = Math.min(pw, bottom) / 2 - 6;
    const [cx, cy] = [pw / 2, bottom / 2];
    let from = -Math.PI / 2;
    values.forEach((v, i) => {
      const to = from + (v / all) * Math.PI * 2 * 0.99999;
      const at = (a: number, by = r) => `${(cx + by * Math.cos(a)).toFixed(2)} ${(cy + by * Math.sin(a)).toFixed(2)}`;
      art += `<path d="M${cx} ${cy}L${at(from)}A${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${at(to)}Z" fill="${colors[i]}" stroke="${look.ground}" stroke-width="1.5"/>`;
      if (v / all > 0.04) {
        const [x, y] = at((from + to) / 2, r * 0.64)
          .split(' ')
          .map(Number);
        art += t(x!, y! + 4, `${Math.round((v / all) * 100)}%`, 'middle', over(colors[i]!), 13);
      }
      from = to;
    });
  } else {
    const every = series.flatMap((s) => s.values);
    const [low, high] = [Math.min(0, ...every), Math.max(0, ...every)];
    const rough = (high - low || 1) / 4;
    const ten = 10 ** Math.floor(Math.log10(rough));
    const step = NICE.find((x) => x * ten >= rough)! * ten;
    const [from, to] = [Math.floor(low / step) * step, Math.ceil(high / step) * step || step];
    const marks = Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
    const across = type === 'bar';
    const longest = Math.max(...(across ? labels : marks.map(say)).map((s) => s.length));
    const left = Math.min(pw * 0.34, longest * 6.4 + 12);
    const base = bottom - 22;
    const head = unit && !near ? 16 : 0;
    const span = across ? pw - left - 34 : base - 18 - head;
    if (head) art += t(across ? pw - 6 : 0, across ? base + 32 : 10, unit!, across ? 'end' : 'start');
    const along = (v: number) =>
      across ? left + ((v - from) / (to - from)) * span : base - ((v - from) / (to - from)) * span;
    const slot = (across ? base - 4 : pw - left - 6) / labels.length;
    const line = mix(look.ground, look.ink, 0.12);
    art += marks
      .map((m) =>
        across
          ? `<path d="M${along(m)} 4V${base}" stroke="${line}"/>${t(along(m), base + 16, say(m))}`
          : `<path d="M${left} ${along(m)}H${pw - 6}" stroke="${line}"/>${t(left - 8, along(m) + 4, say(m), 'end')}`,
      )
      .join('');
    // not more labels than there is room for
    const nth = across ? 1 : Math.ceil((Math.max(...labels.map((l) => l.length)) * 6.6 + 8) / slot);
    labels.forEach((l, i) => {
      const mid = (across ? 4 : left) + slot * (i + 0.5);
      if (across) art += t(left - 8, mid + 4, l.length > 30 ? `${l.slice(0, 29)}…` : l, 'end');
      else if (i % nth === 0) art += t(mid, base + 17, l);
      if (type !== 'bar' && type !== 'column') return;
      const thick = Math.min(across ? 34 : 64, (slot * 0.64) / series.length);
      series.forEach((s, k) => {
        const v = s.values[i]!;
        const at = mid - (thick * series.length) / 2 + k * thick;
        const [a, b] = [along(0), along(v)];
        art += across
          ? `<rect x="${Math.min(a, b)}" y="${at}" width="${Math.abs(b - a)}" height="${thick - 1.5}" rx="1.5" fill="${colors[k]}"/>`
          : `<rect x="${at}" y="${Math.min(a, b)}" width="${thick - 1.5}" height="${Math.abs(b - a)}" rx="1.5" fill="${colors[k]}"/>`;
        if (series.length === 1)
          art += across
            ? t(b + 6, at + thick / 2 + 4, say(v), 'start', look.ink)
            : t(mid, b - 6, say(v), 'middle', look.ink);
      });
    });
    if (type === 'line' || type === 'area')
      series.forEach((s, k) => {
        const dots = s.values.map((v, i) => [left + slot * (i + 0.5), along(v)] as const);
        const path = dots.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
        if (type === 'area')
          art += `<path d="${path}L${dots.at(-1)![0]} ${along(0)}L${dots[0]![0]} ${along(0)}Z" fill="${colors[k]}" opacity="0.28"/>`;
        art += `<path d="${path}" fill="none" stroke="${colors[k]}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
        if (type === 'line')
          art += dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="${colors[k]}"/>`).join('');
      });
  }
  return `<svg viewBox="0 0 ${pw.toFixed(1)} ${ph.toFixed(1)}" font-family="inherit">${art}${key}</svg>`;
}

/** The slides as a page: one under the other, each as wide as the page; printed, one to a sheet. */
export function slidesPage(source: string, pictures: Pictures): string {
  const deck = readDeck(source);
  const { look } = deck;
  const u = (inches: number) => `${((inches / W) * 100).toFixed(3)}cqw`;
  const pt = (points: number) => u(points / 72);
  const slides = place(deck, pictures).map((s, n) => {
    const inside = s.pieces.map((p) => {
      const at = `left:${u(p.x)};top:${u(p.y)};width:${u(p.w)};height:${u(p.h)};`;
      if (p.is === 'box') return `<div style="${at}background:${p.fill};border-radius:${u(p.round ?? 0)}"></div>`;
      if (p.is === 'image') return `<img style="${at}" src="${dataUrl(p.picture)}" alt="${escapeHtml(p.alt)}">`;
      if (p.is === 'chart') return `<div style="${at}">${drawn(p.chart, p.w, p.h, look)}</div>`;
      if (p.is === 'table') {
        const cells = (r: string[], tag: string) =>
          `<tr>${r.map((c) => `<${tag} dir="${isRtl(c) ? 'rtl' : 'ltr'}">${escapeHtml(c)}</${tag}>`).join('')}</tr>`;
        return `<div style="${at}font-size:${pt(p.size)}"><table style="height:100%"><colgroup>${widths(p.head, p.rows)
          .map((x) => `<col style="width:${(x * 100).toFixed(2)}%">`)
          .join('')}</colgroup>${cells(p.head, 'th')}${p.rows.map((r) => cells(r, 'td')).join('')}</table></div>`;
      }
      const across = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[p.at ?? 'top'];
      return `<div class="text" style="${at}justify-content:${across};${p.center ? 'text-align:center' : ''}">${p.paras
        .map((x) => {
          const style = `font-size:${pt(x.size)};margin-bottom:${pt(x.gap ?? 0)};color:${x.color ?? look.ink};${x.bold ? 'font-weight:600;' : ''}${x.dot ? `padding-inline-start:${u(0.3 * x.dot)};--dot:${u(0.3 * x.dot - 0.22)}` : ''}`;
          return `<p dir="${isRtl(x.text) ? 'rtl' : 'ltr'}" class="${x.dot ? 'dot' : ''}" style="${style}">${escapeHtml(x.text).replace(/\n/g, '<br>')}</p>`;
        })
        .join('')}</div>`;
    });
    const number = n
      ? `<div style="left:${u(W - 1.35)};top:${u(H - 0.5)};width:${u(0.5)};text-align:right;font-size:${pt(11)};color:${mix(over(s.ground), s.ground, 0.45)}">${n + 1}</div>`
      : '';
    return `<section style="background:${s.ground}">${inside.join('')}${number}</section>`;
  });
  return `<!doctype html><html><head><meta charset="utf-8">${POLICY(false)}<title>${escapeHtml(deck.title)}</title><style>
@page{size:${W}in ${H}in;margin:0}*{box-sizing:border-box;margin:0}html{-webkit-print-color-adjust:exact;print-color-adjust:exact;container-type:inline-size;font-family:"${look.font}",Arial,sans-serif}
body{display:grid;gap:12px}section{position:relative;width:100cqw;height:${((H / W) * 100).toFixed(4)}cqw;overflow:hidden;color:${look.ink}}section>*{position:absolute}
.text{display:flex;flex-direction:column;line-height:1.22}.text p{flex-shrink:0;position:relative}.text p:last-child{margin-bottom:0!important}.dot::before{content:"\u2022";position:absolute;inset-inline-start:var(--dot)}
table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{border-bottom:1px solid ${mix(look.ground, look.ink, 0.18)};padding:0 .75em;text-align:start;vertical-align:middle;overflow-wrap:break-word;line-height:1.2}th{background:${look.accent};color:${over(look.accent)}}
svg{width:100%;height:100%;display:block}@media print{body{display:block}section{break-after:page;break-inside:avoid;width:${W}in;height:${H - 0.005}in}section:last-child{break-after:auto}}
</style></head><body>${slides.join('')}</body></html>`;
}
export const slideCount = (source: string) => readDeck(source).slides.length;

/*
 * What the person asks for as Word or PDF, written by an AI as Markdown (DECISIONS.md D199): its settings, in a few
 * lines at the top, then the text. Read once here for the two ways it is made, so both say and look the same.
 */
import { lexer, type Token, type Tokens } from 'marked';

/** Said to the AI, which corrects its file: what is wrong with it. */
export class OfficeError extends Error {}

export type Picture = { data: Buffer; type: 'png' | 'jpg' | 'gif'; width: number; height: number };
/** A picture of the chat, by the name the AI uses for it. */
export type Pictures = (name: string) => Picture | null;

export type Meta = {
  title?: string;
  subtitle?: string;
  author?: string;
  date?: string;
  header?: string;
  footer?: string;
  accent: string;
  font: string;
  paper: 'A4' | 'Letter';
  landscape: boolean;
  numbers: boolean;
  contents: boolean;
};
export type Text = { meta: Meta; tokens: Token[]; rtl: boolean; settings: boolean };

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g;
const LTR = /[A-Za-z\u00c0-\u024f\u0370-\u052f]/g;
/** Written from right to left, by most of its letters. */
export const isRtl = (text: string) => (text.match(RTL)?.length ?? 0) > (text.match(LTR)?.length ?? 0);

export const plain = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&amp;/g, '&');
export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const colour = (value: unknown, or: string) =>
  typeof value === 'string' && /^#?[0-9a-f]{6}$/i.test(value.trim()) ? `#${value.trim().replace('#', '')}` : or;
/** The same colour, dark enough for white words on it, or to be read on white (WCAG's 4.5). */
export function legible(hex: string): string {
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const light = () =>
    rgb
      .map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
      .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  while (1.05 / (light() + 0.05) < 4.5) rgb = rgb.map((v) => Math.floor(v * 0.92));
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
/** A font's name, and nothing else. */
export const fontName = (value: unknown, or: string) => {
  const name = String(value ?? '')
    .replace(/["']/g, '')
    .trim();
  return /^[\p{L}\d][\p{L}\d .-]{0,40}$/u.test(name) ? name : or;
};

const TAGS =
  /^<(?:!--|\/?(?:a|abbr|b|big|center|cite|code|del|details|div|em|font|h[1-6]|hr|i|img|ins|kbd|li|mark|ol|p|s|small|span|strong|sub|summary|sup|table|tbody|td|th|thead|tr|u|ul)\b)/i;
/** What only looks like HTML, "<name>" to be filled in, is words. HTML itself is left out, its text stays. */
export const stray = (raw: string) => (TAGS.test(raw.trim()) ? '' : raw);

export const PAGE_BREAK = /^\s*(?:<!--\s*page-?break\s*-->|\\pagebreak|\\newpage)\s*$/i;

export function readText(source: string): Text {
  const text = source.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  const front = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  const said: Record<string, string> = {};
  // a file that only begins with a line drawn across has no settings
  const settings = !!front && front[1]!.split('\n').every((l) => !l.trim() || /^[\w-]+\s*:/.test(l));
  if (settings)
    for (const line of front![1]!.split('\n')) {
      const m = /^([\w-]+)\s*:\s*(.*?)\s*$/.exec(line);
      if (m) said[m[1]!.toLowerCase()] = m[2]!.replace(/^(["'])(.*)\1$/, '$2');
    }
  const body = settings ? text.slice(front![0].length) : text;
  const yes = (key: string, or: boolean) => (key in said ? /^(true|yes|on|1)$/i.test(said[key]!) : or);
  let tokens: Token[] = lexer(body, { gfm: true });
  // the first title is the document's, when its settings name none
  let title = said.title;
  const first = tokens.findIndex((t) => t.type !== 'space');
  const head = tokens[first] as Tokens.Heading | undefined;
  if (head?.type === 'heading' && head.depth === 1 && (!title || plain(head.text) === title)) {
    title ??= plain(head.text).replace(/[*_`]/g, '');
    tokens = tokens.slice(first + 1);
  }
  const rtl = isRtl(body);
  return {
    tokens,
    rtl,
    settings,
    meta: {
      ...(title ? { title } : {}),
      ...(said.subtitle ? { subtitle: said.subtitle } : {}),
      ...(said.author ? { author: said.author } : {}),
      ...(said.date ? { date: said.date } : {}),
      ...(said.header ? { header: said.header } : {}),
      ...(said.footer ? { footer: said.footer } : {}),
      accent: colour(said.accent, '#1f3a5f'),
      font: fontName(said.font, rtl ? 'Arial' : 'Calibri'),
      paper: /^letter$/i.test(said.paper ?? '') ? 'Letter' : 'A4',
      landscape: yes('landscape', false),
      numbers: yes('page-numbers', true),
      contents: yes('contents', false),
    },
  };
}

/** A picture's kind and size, from its first bytes; null when it is none a document takes. */
export function pictureOf(data: Buffer): Picture | null {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47)
    return { data, type: 'png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (data.length > 10 && data.toString('latin1', 0, 3) === 'GIF')
    return { data, type: 'gif', width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
  if (data[0] === 0xff && data[1] === 0xd8)
    for (let i = 2; i + 9 < data.length;) {
      if (data[i] !== 0xff) return null;
      const mark = data[i + 1]!;
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark))
        return { data, type: 'jpg', height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
      i += 2 + data.readUInt16BE(i + 2);
    }
  return null;
}
export const dataUrl = (p: Picture) =>
  `data:image/${p.type === 'jpg' ? 'jpeg' : p.type};base64,${p.data.toString('base64')}`;

/** A client's logo (D212), by the name its AI knows, whatever the client's own file is. */
export const LOGO = 'client-logo.png';
const NAMED = /(["'(])(?:\.\/)?client-logo\.(?:png|svg|jpe?g|webp)(?=["')])/gi;
/** A page or a drawing with the logo inside it, where it names it: it has no file beside it, and no network. */
export const withLogo = (text: string, logo: Picture | null) =>
  logo ? text.replace(NAMED, (_all, open: string) => `${open}${dataUrl(logo)}`) : text;

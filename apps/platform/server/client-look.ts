/*
 * A client's look for what a chat makes (DECISIONS.md D212): the name, the colours, the font and the logo of a project's
 * Brand tab, taken once when the person picks it. Documents, slides and sheets take them where their text says nothing,
 * and the logo is a picture the AI can place by its name.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { brandFont, mergeBrand, type Brand } from '@craeftware/schema';
import { identityOf, readAsset } from './identity.js';
import { kindOf } from './office/index.js';
import { POLICY, print } from './office/page.js';
import { colour, fontName, isRtl, legible, LOGO, type Picture, pictureOf } from './office/text.js';
import { readSaved, replaceFile } from './replace.js';

export type Look = {
  /** The project it comes from, and its name then. */
  project: string;
  name: string;
  accent?: string;
  /** Its other colours, by the names of its brand. */
  colors: Record<string, string>;
  font?: string;
  /** The font its Arabic is written in. */
  arabic?: string;
  /** Of what it is, to know what was made with another. */
  id: string;
  logo: boolean;
};

/** `#0aa` too, which a brand may say. */
const hexOf = (v: unknown) =>
  colour(
    typeof v === 'string' ? v.trim().replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3') : v,
    '',
  ).toLowerCase();
/** What a brand says that a document can use. */
export function lookOfBrand(project: string, brand: Brand, logo: Buffer | null): Look {
  const { primary, ...rest } = brand.colors ?? {};
  const accent = hexOf(primary);
  const colors = Object.fromEntries(
    Object.entries(rest)
      .map(([k, v]) => [k, hexOf(v)])
      .filter(([, v]) => v),
  ) as Record<string, string>;
  const font = brand.font ? brandFont(brand.font) : undefined;
  const look = {
    ...{ project, name: brand.name.replace(/\s+/g, ' ').trim().slice(0, 80), colors, logo: !!logo },
    ...(accent ? { accent } : {}),
    ...(font ? { font: font.name, arabic: font.arabic } : {}),
  };
  const id = crypto
    .createHash('sha256')
    .update(JSON.stringify(look))
    .update(logo ?? '')
    .digest('hex')
    .slice(0, 10);
  return { ...look, id };
}

/** The logo as a picture a document takes: a drawing, or one of another kind, is drawn once. Null when it cannot be. */
async function logoOf(root: string, brand: Brand): Promise<Buffer | null> {
  const name = /^\/assets\/([\w.-]+)$/.exec(brand.logo ?? '')?.[1];
  if (!name) return null;
  try {
    const asset = readAsset(root, name);
    if (!asset) return null;
    const bytes = Buffer.from(asset.bytes);
    if (pictureOf(bytes)) return bytes;
    const type = /\.svg$/i.test(name) ? 'image/svg+xml' : /\.webp$/i.test(name) ? 'image/webp' : null;
    if (!type) return null;
    const text = type === 'image/svg+xml' ? bytes.toString('utf8') : '';
    const box = /viewBox=["']\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)/i.exec(text);
    const by = box && Number(box[2]) ? Number(box[1]) / Number(box[2]) : 3;
    const size = { width: Math.round(Math.min(900, 300 * by)), height: Math.round(Math.min(300, 900 / by)) };
    return await print(
      `<!doctype html><meta charset="utf-8">${POLICY(false)}<style>body{margin:0}img{display:block;width:${size.width}px;height:${size.height}px;object-fit:contain}</style><img src="data:${type};base64,${bytes.toString('base64')}">`,
      size,
    );
  } catch {
    // no browser to draw it, or a file that went: the look goes on without it
    return null;
  }
}

/** The looks kept, each with its logo, under what has it: a chat, or a space. */
export function createLooks(dir: string) {
  const at = (key: string) => {
    if (!/^[0-9a-f]{12}$/.test(key)) throw new Error('look key');
    return path.join(dir, key);
  };
  return {
    /** Taken from the project as it is now. */
    async take(key: string, project: string, root: string): Promise<Look> {
      const { base, file } = await identityOf(root);
      const { brand } = mergeBrand(base, file ?? {});
      const logo = await logoOf(root, brand);
      const look = lookOfBrand(project, brand, logo);
      fs.mkdirSync(dir, { recursive: true });
      if (logo) fs.writeFileSync(`${at(key)}.logo`, logo);
      else fs.rmSync(`${at(key)}.logo`, { force: true });
      replaceFile(`${at(key)}.json`, `${JSON.stringify(look, null, 2)}\n`);
      return look;
    },
    get: (key: string): Look | null => readSaved<Look | null>(`${at(key)}.json`, null),
    logo(key: string): Picture | null {
      try {
        return pictureOf(fs.readFileSync(`${at(key)}.logo`));
      } catch {
        return null;
      }
    },
    copy(from: string, to: string) {
      for (const end of ['.json', '.logo'])
        if (fs.existsSync(`${at(from)}${end}`)) fs.copyFileSync(`${at(from)}${end}`, `${at(to)}${end}`);
    },
    drop(key: string) {
      for (const end of ['.json', '.logo']) fs.rmSync(`${at(key)}${end}`, { force: true });
    },
  };
}

/** A text with the look where it says nothing of its own; what is wrong in it is left for its maker to say. */
export function inLook(file: string, text: string, look: Look | null): string {
  if (!look) return text;
  const kind = kindOf(file);
  if (/\.md$/i.test(file)) {
    const font = fontName(isRtl(text) ? (look.arabic ?? look.font) : look.font, '');
    const own = /^\ufeff?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    const settings = own && own[1]!.split('\n').every((l) => !l.trim() || /^[\w-]+\s*:/.test(l)) ? own[1]! : null;
    const says = (key: string) => settings !== null && new RegExp(`^${key}\\s*:`, 'im').test(settings);
    const more = [
      ...(look.accent && !says('accent') ? [`accent: "${legible(look.accent)}"`] : []),
      ...(font && !says('font') ? [`font: ${font}`] : []),
    ];
    if (!more.length) return text;
    return settings !== null
      ? `---\n${[...more, settings].join('\n')}\n---\n${text.slice(own![0].length)}`
      : `---\n${more.join('\n')}\n---\n${text.replace(/^\ufeff/, '')}`;
  }
  if (kind === 'slides')
    try {
      const deck = JSON.parse(text);
      const font = fontName(isRtl(text) ? (look.arabic ?? look.font) : look.font, '');
      deck.theme = { ...(look.accent ? { accent: look.accent } : {}), ...(font ? { font } : {}), ...deck.theme };
      return JSON.stringify(deck);
    } catch {
      return text;
    }
  return text;
}

export const namesLogo = (name: string) => /^client-logo\.(?:png|svg|jpe?g|webp)$/i.test(name);

/** What the AI is told of it. */
export function lookRule(look: Look): string {
  const others = Object.entries(look.colors).map(([k, v]) => `${k} ${v}`);
  const what = [
    look.accent ? `main colour ${look.accent}` : '',
    others.length ? `other colours ${others.join(', ')}` : '',
    look.font
      ? `font "${look.font}"${look.arabic && look.arabic !== look.font ? ` ("${look.arabic}" for Arabic)` : ''}`
      : '',
    look.logo ? `logo ${LOGO}` : '',
  ].filter(Boolean);
  return `- What you make here is in the look of the client ${JSON.stringify(look.name)}: ${what.join('; ')}. Word, PDF and PowerPoint files take the main colour and the font by themselves, Excel files the colour: leave "accent" and "font" out. In a page or a drawing, use these colours and this font, with a common font after it.${
    look.logo
      ? ` The logo is a picture you can place by its name: ![${look.name.replace(/[[\]]/g, '')}](${LOGO}) once at the top of a document that goes to somebody, "image": "${LOGO}" on a title slide, <img src="${LOGO}"> in a page. Never redraw it, recolour it or write it as text.`
      : ''
  } When the person asks for another look, theirs wins.\n`;
}

/*
 * The client's brand colour becomes the back office's accent (BRIEF §1, PLAN-phase-3 §3), adjusted
 * until it reads: at least 3:1 against the page (WCAG AA for UI parts) and 4.5:1 for the text on it.
 */

type Rgb = [number, number, number];

export function parseColor(input: string): Rgb | null {
  const hex = input.trim().replace(/^#/, '');
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

export const toHex = (c: Rgb) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i] - v) * t) as Rgb;

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

export type Accent = { accent: string; foreground: string; adjusted: boolean };

/**
 * The accent for one background. The brand colour is moved toward black (on a light page) or white
 * (on a dark one) in small steps until it stands out from the page and white or black text on it
 * reaches 4.5:1. Without a usable brand colour, the neutral accent is used.
 */
export function accentFor(brand: string | undefined, background: string, neutral = '#2563eb'): Accent {
  const bg = parseColor(background) ?? WHITE;
  const start = parseColor(brand ?? '') ?? parseColor(neutral)!;
  const toward = luminance(bg) > 0.5 ? BLACK : WHITE;
  for (let step = 0; step <= 20; step++) {
    const c = mix(start, toward, step * 0.05);
    const fg = contrast(c, WHITE) >= contrast(c, BLACK) ? WHITE : BLACK;
    if (contrast(c, bg) >= 3 && contrast(c, fg) >= 4.5)
      return { accent: toHex(c), foreground: toHex(fg), adjusted: step > 0 };
  }
  return { ...accentFor(neutral, background, neutral), adjusted: true };
}

/** Light and dark accents, written as CSS variables on <html>. */
export function applyBrand(primary: string | undefined, dark: boolean) {
  const a = accentFor(primary, dark ? '#141416' : '#ffffff');
  const root = document.documentElement.style;
  root.setProperty('--primary', a.accent);
  root.setProperty('--primary-foreground', a.foreground);
}

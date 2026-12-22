/*
 * A brand colour made readable (BRIEF §1, PLAN-phase-3 §3): used by the back office, its e-mails and the
 * platform's Brand screen, so all three show the same colour for the same choice.
 */

export type Rgb = [number, number, number];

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

/**
 * The accent used as text or ink on the page (links, a key figure): moved toward black on a light page
 * or white on a dark one until it reads at 4.5:1, which a fill colour does not need.
 */
export function inkFor(accent: string, background: string): string {
  const bg = parseColor(background) ?? WHITE;
  const start = parseColor(accent) ?? BLACK;
  const toward = luminance(bg) > 0.5 ? BLACK : WHITE;
  for (let step = 0; step <= 20; step++) {
    const c = mix(start, toward, step * 0.05);
    if (contrast(c, bg) >= 4.5) return toHex(c);
  }
  return toHex(toward);
}

export type ThemeAccent = Accent & { ink: string };

/** A brand colour as the back office shows it, in its light and dark themes (pages #ffffff and #191919). */
export function accentsFor(primary: string | undefined): { light: ThemeAccent; dark: ThemeAccent } {
  const light = accentFor(primary, '#ffffff');
  const dark = accentFor(primary, '#191919');
  return {
    light: { ...light, ink: inkFor(light.accent, '#ffffff') },
    // read on cards too, which are a step lighter than the page in the dark theme
    dark: { ...dark, ink: inkFor(dark.accent, '#1f1f1f') },
  };
}

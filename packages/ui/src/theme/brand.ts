/*
 * The client's brand colour becomes the back office's accent (BRIEF §1, PLAN-phase-3 §3), adjusted
 * until it reads: at least 3:1 against the page (WCAG AA for UI parts) and 4.5:1 for the text on it.
 * The arithmetic is @craeftware/schema's (colors.ts), which the API and the platform use too.
 */
import { accentsFor } from '@craeftware/schema';

export { accentFor, contrast, inkFor, luminance, parseColor, toHex, type Accent } from '@craeftware/schema';

/** Craeftware's own accent, on the platform: terracotta, the pigment on lime plaster (DECISIONS.md D95). */
export const CRAEFTWARE_ACCENT = '#b4532a';

/** Light and dark accents, written as CSS variables on <html>. */
export function applyBrand(primary: string | undefined, dark: boolean) {
  const a = accentsFor(primary)[dark ? 'dark' : 'light'];
  const root = document.documentElement.style;
  root.setProperty('--primary', a.accent);
  root.setProperty('--primary-foreground', a.foreground);
  root.setProperty('--primary-ink', a.ink);
}

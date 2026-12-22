/**
 * `--radius-md` in pixels, for what motion animates: it rounds with numbers, not with a CSS variable.
 * A client's identity may change it (custom/brand.json).
 */
export function radiusMd(): number {
  if (typeof document === 'undefined') return 8;
  const rem = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--radius'));
  return Number.isNaN(rem) ? 8 : Math.max(0, rem * 16 - 2);
}

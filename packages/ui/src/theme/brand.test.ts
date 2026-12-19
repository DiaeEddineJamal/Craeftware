import { describe, expect, it } from 'vitest';
import { FRESCOKIT_ACCENT, accentFor, contrast, inkFor, parseColor } from './brand';

const c = (hex: string) => parseColor(hex)!;

describe('brand accent', () => {
  it('keeps a brand colour that already reads, with the right text colour', () => {
    expect(accentFor('#2563eb', '#ffffff')).toEqual({ accent: '#2563eb', foreground: '#ffffff', adjusted: false });
    expect(accentFor('#314371', '#ffffff').accent).toBe('#314371');
  });

  it('lightens a dark brand colour on the dark theme until it stands out', () => {
    const a = accentFor('#314371', '#191919');
    expect(a.adjusted).toBe(true);
    expect(contrast(c(a.accent), c('#191919'))).toBeGreaterThanOrEqual(3);
    expect(contrast(c(a.accent), c(a.foreground))).toBeGreaterThanOrEqual(4.5);
  });

  it('darkens a pale brand colour on the light theme', () => {
    const a = accentFor('#FF8D15', '#ffffff');
    expect(contrast(c(a.accent), c('#ffffff'))).toBeGreaterThanOrEqual(3);
    expect(contrast(c(a.accent), c(a.foreground))).toBeGreaterThanOrEqual(4.5);
  });

  it('falls back to the neutral accent without a usable colour', () => {
    expect(accentFor('not a colour', '#ffffff').accent).toBe('#2563eb');
    expect(accentFor(undefined, '#ffffff').accent).toBe('#2563eb');
  });

  it('keeps the FrescoKit terracotta as it is on both themes, with white text on it', () => {
    for (const page of ['#ffffff', '#191919'])
      expect(accentFor(FRESCOKIT_ACCENT, page)).toEqual({
        accent: FRESCOKIT_ACCENT,
        foreground: '#ffffff',
        adjusted: false,
      });
  });

  it('gives the accent as text a colour that reads at 4.5:1 on the page', () => {
    for (const page of ['#ffffff', '#191919']) {
      expect(contrast(c(inkFor(FRESCOKIT_ACCENT, page)), c(page))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c(inkFor('#2563eb', page)), c(page))).toBeGreaterThanOrEqual(4.5);
    }
    // already readable on white: kept
    expect(inkFor(FRESCOKIT_ACCENT, '#ffffff')).toBe(FRESCOKIT_ACCENT);
  });
});

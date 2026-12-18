import { describe, expect, it } from 'vitest';
import { accentFor, contrast, parseColor } from './brand';

const c = (hex: string) => parseColor(hex)!;

describe('brand accent', () => {
  it('keeps a brand colour that already reads, with the right text colour', () => {
    expect(accentFor('#2563eb', '#ffffff')).toEqual({ accent: '#2563eb', foreground: '#ffffff', adjusted: false });
    expect(accentFor('#314371', '#ffffff').accent).toBe('#314371');
  });

  it('lightens a dark brand colour on the dark theme until it stands out', () => {
    const a = accentFor('#314371', '#141416');
    expect(a.adjusted).toBe(true);
    expect(contrast(c(a.accent), c('#141416'))).toBeGreaterThanOrEqual(3);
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
});

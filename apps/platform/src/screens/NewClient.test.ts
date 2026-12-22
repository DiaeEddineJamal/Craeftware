import { describe, expect, it } from 'vitest';
import { readTokens, slug } from './NewClient';

describe('the new client wizard', () => {
  it('names the folder like the CLI does', () => {
    expect(slug('Acmé Motors')).toBe('acme-motors');
    expect(slug("L'Atelier d'Ali")).toBe('l-atelier-d-ali');
    expect(slug('   ')).toBe('client');
  });

  it('reads a primary colour and a font from W3C design tokens', () => {
    expect(
      readTokens({
        color: { neutral: { 100: { $value: '#f5f5f5' } }, brand: { primary: { $type: 'color', $value: '#0F766E' } } },
        typography: { fontFamily: { body: { $value: 'Inter' } } },
      }),
    ).toEqual({ primary: '#0f766e', font: 'Inter' });
    expect(readTokens({ colors: { primary: { value: '#2563eb' } } })).toEqual({ primary: '#2563eb' });
    // a stack of families: the first is the one chosen
    expect(readTokens({ font: { family: { $value: "'IBM Plex Sans Arabic', sans-serif" } } })).toEqual({
      font: 'IBM Plex Sans Arabic',
    });
    expect(readTokens({ spacing: { 1: { $value: '4px' } } })).toEqual({});
  });
});

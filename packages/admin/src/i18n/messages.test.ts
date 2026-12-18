import { describe, expect, it } from 'vitest';
import { messages, UI_LOCALES } from './messages';

describe('interface texts', () => {
  it('exist in every interface language, with the same placeholders', () => {
    for (const [key, entry] of Object.entries(messages)) {
      const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      const fr = (entry as Record<string, string>).fr;
      for (const { code } of UI_LOCALES) {
        const text = (entry as Record<string, string>)[code];
        expect(text, `${key}.${code}`).toBeTruthy();
        expect(vars(text), `${key}.${code}`).toEqual(vars(fr));
      }
    }
  });
});

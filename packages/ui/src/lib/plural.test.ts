import { describe, expect, it } from 'vitest';
import { plural } from './plural';

describe('plural', () => {
  const fields = '{n, plural, one {# field} other {# fields}}';

  it('picks the form for the number', () => {
    expect(plural(fields, 'en', { n: 1 })).toBe('1 field');
    expect(plural(fields, 'en', { n: 6 })).toBe('6 fields');
  });

  it('prefers an exact match', () => {
    expect(plural('{n, plural, =0 {No change} one {# change} other {# changes}}', 'en', { n: 0 })).toBe('No change');
  });

  it('uses the language’s own categories: Arabic has two and few', () => {
    const ar = '{n, plural, zero {لا حقول} one {حقل واحد} two {حقلان} few {# حقول} many {# حقلًا} other {# حقل}}';
    expect(plural(ar, 'ar', { n: 2 })).toBe('حقلان');
    expect(plural(ar, 'ar', { n: 3 })).toBe('3 حقول');
    expect(plural(ar, 'ar', { n: 11 })).toBe('11 حقلًا');
  });

  it('leaves text without a plural, or without the number, as it is', () => {
    expect(plural('Saved', 'en', { n: 1 })).toBe('Saved');
    expect(plural(fields, 'en', { m: 1 })).toBe(fields);
    expect(plural(`${fields} in {where}`, 'fr', { n: 1, where: 'x' })).toBe('1 field in {where}');
  });
});

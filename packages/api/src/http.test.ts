import { describe, expect, it } from 'vitest';
import { csv } from './http.js';

describe('csv', () => {
  it('starts with a BOM, quotes every cell and defuses formulas', () => {
    const out = csv([
      ['a', 'b"c'],
      ['=1+1', -3, null, { x: 1 }, new Date('2026-01-02T03:04:05Z')],
    ]);
    expect(out).toBe('\uFEFF"a";"b""c"\n"\'=1+1";"-3";"";"{""x"":1}";"2026-01-02T03:04:05.000Z"');
  });
});

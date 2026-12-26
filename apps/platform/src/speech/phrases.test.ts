import { describe, expect, it } from 'vitest';
import { createCutter, pcm, placed, RATE } from './phrases';

/** A tenth of a second at that loudness. */
const tenth = (loud: number) => Float32Array.from({ length: RATE / 10 }, (_, i) => (i % 2 ? loud : -loud));
const seconds = (x: Float32Array | null) => (x ? x.length / RATE : 0);

describe('speech cut into phrases', () => {
  it('ends a phrase at a pause, with what came just before it', () => {
    const c = createCutter();
    for (let i = 0; i < 20; i++) expect(c.push(tenth(0.001))).toBeNull();
    for (let i = 0; i < 10; i++) expect(c.push(tenth(0.2))).toBeNull();
    expect(seconds(c.peek())).toBeCloseTo(1.2, 1);
    let phrase = null;
    for (let i = 0; i < 8 && !phrase; i++) phrase = c.push(tenth(0.001));
    expect(seconds(phrase)).toBeCloseTo(1.9, 1);
    expect(c.peek()).toBeNull();
  });
  it('leaves out a click, and a steady noise once it is known', () => {
    const c = createCutter();
    c.push(tenth(0.2));
    for (let i = 0; i < 12; i++) expect(c.push(tenth(0.001))).toBeNull();
    const fan = createCutter();
    for (let i = 0; i < 100; i++) expect(fan.push(tenth(0.0055))).toBeNull();
    for (let i = 0; i < 100; i++) expect(fan.push(tenth(0.008))).toBeNull();
  });
  it('cuts somebody who never pauses, and gives the last words at the end', () => {
    const c = createCutter();
    let cut = 0;
    for (let i = 0; i < 300; i++) if (c.push(tenth(0.2))) cut += 1;
    expect(cut).toBe(1);
    expect(seconds(c.flush())).toBeGreaterThan(5);
    expect(c.flush()).toBeNull();
  });
  it('sends 16-bit sound, never past its limits', () => {
    expect([...new Int16Array(pcm(Float32Array.of(0, 1, -2, 0.5)).buffer)]).toEqual([0, 32767, -32767, 16383]);
  });
  it('puts the words where the caret was, spaced as one would type', () => {
    expect(placed('', ' Hello. ', '')).toBe('Hello.');
    expect(placed('Say', 'hello', 'now')).toBe('Say hello now');
    expect(placed('Say ', 'hello', ', now')).toBe('Say hello, now');
    expect(placed('l’', 'image', '')).toBe('l’image');
    expect(placed('a', '  ', 'b')).toBe('ab');
  });
});

/* The Atelier's terminal (D115): a real shell, fed a line, its output streamed, stopped. */
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { createTerminals } from './terminals.js';

describe('a terminal', () => {
  it('runs what is typed where it was opened, and stops', async () => {
    const terminals = createTerminals();
    const t = terminals.open(os.tmpdir(), 'project');
    let out = '';
    const req = { on: () => {} } as any;
    const res = { setHeader: () => {}, flushHeaders: () => {}, write: (s: string) => (out += s) } as any;
    terminals.stream(t.id, req, res);
    terminals.write(t.id, 'echo hello-from-craeftware');
    const end = Date.now() + 20_000;
    while (!out.split('hello-from-craeftware').slice(2).length && Date.now() < end)
      await new Promise((r) => setTimeout(r, 200));
    // once as typed, once as printed
    expect(out.split('hello-from-craeftware').length).toBeGreaterThanOrEqual(3);
    expect(terminals.list().map((x) => x.id)).toContain(t.id);
    terminals.stop(t.id);
    expect(terminals.list()).toEqual([]);
    expect(() => terminals.write(t.id, 'echo')).toThrow('terminal_unknown');
  }, 30_000);
});

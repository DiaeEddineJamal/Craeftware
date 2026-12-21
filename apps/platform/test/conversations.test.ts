/* The shared context written into each request (DECISIONS.md D105), and titles from a first request. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { asConversation } from '../server/ai-import.js';
import { contextFor, createConversations, titleFrom, type Turn } from '../server/conversations.js';

const turn = (over: Partial<Turn>): Turn => ({
  id: 'x',
  at: '2026-12-19T10:00:00.000Z',
  cli: 'claude',
  prompt: 'a hook',
  web: false,
  said: ['Done.'],
  actions: [],
  files: [],
  outcome: 'applied',
  ...over,
});

describe('the conversation so far', () => {
  it('is empty before the first answer', () => {
    expect(contextFor([])).toBe('');
    expect(contextFor([turn({ outcome: 'working' })])).toBe('');
  });

  it('says who answered, what was said and what became of the files', () => {
    const text = contextFor([
      turn({ files: [{ path: 'custom/hooks.ts', kind: 'changed' }], applied: ['custom/hooks.ts'] }),
      turn({
        cli: 'codex',
        prompt: 'a route',
        outcome: 'pending',
        files: [{ path: 'custom/routes.ts', kind: 'changed' }],
      }),
      turn({ prompt: 'a page', outcome: 'discarded' }),
    ]);
    expect(text).toContain('1. Request (answered by Claude Code): a hook');
    expect(text).toContain('Files changed: custom/hooks.ts (applied to the project: custom/hooks.ts)');
    expect(text).toContain('2. Request (answered by Codex CLI): a route');
    expect(text).toContain('not applied yet');
    expect(text).toContain('3. Request (answered by Claude Code): a page');
    expect(text).toContain('No files changed (discarded, not in the project).');
  });

  it('stays under its size, dropping the oldest turns first', () => {
    const turns = Array.from({ length: 40 }, (_, i) => turn({ prompt: `request ${i}`, said: ['x'.repeat(1400)] }));
    const text = contextFor(turns, 6000);
    expect(text.length).toBeLessThan(6000);
    expect(text).toContain('40. Request');
    expect(text).not.toContain('1. Request (answered by Claude Code): request 0\n');
  });
});

describe('a title', () => {
  it('is the first line of the first request, cut at a word', () => {
    expect(titleFrom('a hook for test drives\nwith an e-mail')).toBe('a hook for test drives');
    const long = titleFrom('a hook that sends an e-mail to the dealer every time a new test drive is booked online');
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(61);
  });
});

describe('conversations brought in from a CLI (D127)', () => {
  it('tells the CLIs those turns were done outside Forge, never that they failed', () => {
    const text = contextFor([turn({ outcome: 'imported', files: [{ path: 'src/a.ts', kind: 'changed' }] })]);
    expect(text).toContain('done outside Forge');
    expect(text).not.toContain('failed');
  });

  it('keeps one file per session, and lists which CLI it came from', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-conv-import-'));
    try {
      const convs = createConversations(home);
      const c = asConversation({ cli: 'codex', id: 's1', title: 'From Codex', at: '2026-12-01T00:00:00.000Z' }, [
        turn({ cli: 'codex', outcome: 'imported' }),
      ]);
      convs.importConversation('p1', c);
      convs.importConversation('p1', c);
      expect(convs.has('p1', c.id)).toBe(true);
      expect(convs.list('p1')).toEqual([expect.objectContaining({ id: c.id, imported: 'codex', turns: 1 })]);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

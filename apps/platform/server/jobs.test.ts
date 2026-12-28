/* A job keeps its output for a while after its end, then only its end (D205). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createJobs } from './jobs.js';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('drops what was said ten minutes after its end, and what an AI changed, but not its end', async () => {
  const jobs = createJobs();
  const result = { run: 'r', changes: [{ diff: 'x' }] };
  const done = jobs.start('ai', async (log) => (log('hello'), result));
  const other = jobs.start('checks', async () => ({ changes: 2 }));
  let end = () => {};
  const long = jobs.start('ai', (log) => (log('still'), new Promise<void>((r) => (end = r))));
  await jobs.wait(done.id);
  expect(done.events).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(done.events).toEqual([{ type: 'done', result: { run: 'r' } }]);
  // the platform's own object is as it was, and another job's answer whole
  expect(result.changes).toHaveLength(1);
  expect(other.events).toEqual([{ type: 'done', result: { changes: 2 } }]);
  expect(await jobs.wait(done.id)).toMatchObject({ type: 'done' });
  expect(long.events).toEqual([{ type: 'line', text: 'still' }]);
  end();
});

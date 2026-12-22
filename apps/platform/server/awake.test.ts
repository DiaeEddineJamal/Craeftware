/* Windows kept awake while a run works (D158). */
import { spawn, type ChildProcess } from 'node:child_process';
import { expect, it } from 'vitest';
import { createAwake, windowsAwake } from './awake.js';

it('is one program for all the runs, ended with the last one, and none when the setting is off', async () => {
  const made: ChildProcess[] = [];
  let on = true;
  const wait = () => {
    made.push(spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] }));
    return made.at(-1)!;
  };
  const awake = createAwake(() => on, wait);
  const [one, two] = [awake(), awake()];
  expect(made).toHaveLength(1);
  const ended = new Promise((r) => made[0]!.on('exit', r));
  one();
  one();
  expect(made[0]!.stdin!.writableEnded).toBe(false);
  two();
  await ended;
  on = false;
  awake()();
  expect(made).toHaveLength(1);
});

it.runIf(process.platform === 'win32')(
  'asks Windows, then lets go',
  async () => {
    const child = windowsAwake();
    await new Promise<void>((r) => child.stdout!.on('data', (d) => String(d).includes('awake') && r()));
    const ended = new Promise((r) => child.on('exit', r));
    child.stdin!.end();
    expect(await ended).toBe(0);
  },
  60_000,
);

/* The person's commands run by Forge (D135): their output read in lines. */
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { alive, lineReader, startCommand, stopOrphan } from './commands.js';

it.runIf(process.platform === 'win32')(
  'a program whose shell died with the platform is stopped too',
  async () => {
    const startedAt = Date.now();
    const shell = startCommand('node -e "setInterval(() => {}, 1000)"', os.tmpdir(), process.env);
    const child = await vi.waitFor(
      () => {
        const r = spawnSync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${shell.pid} AND Name='node.exe'").ProcessId`,
          ],
          { encoding: 'utf8' },
        );
        const pid = Number(r.stdout.trim());
        if (!pid) throw new Error('not started');
        return pid;
      },
      { timeout: 20_000, interval: 200 },
    );
    shell.kill();
    await vi.waitFor(() => expect(alive(shell.pid!)).toBe(false), { timeout: 5000 });
    expect(alive(child)).toBe(true);
    // a number used again long after: left alone
    stopOrphan({ pid: shell.pid!, mark: 'x', startedAt: startedAt - 3_600_000 });
    expect(alive(child)).toBe(true);
    stopOrphan({ pid: shell.pid!, mark: 'x', startedAt });
    await vi.waitFor(() => expect(alive(child)).toBe(false), { timeout: 5000 });
  },
  60_000,
);

describe("Forge's commands (D135)", () => {
  it('read each stream in lines, without blank lines or PowerShell’s progress records', () => {
    const got: string[] = [];
    const r = lineReader((l) => got.push(l));
    r.take(Buffer.from('#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="x"><Obj S="progress">'));
    r.take(Buffer.from('<TN>x</TN>\r\n</Obj></Objs>\r\n1 check pa'));
    r.take(Buffer.from('ssed\n\n'));
    r.take(Buffer.from('done'));
    r.end();
    expect(got).toEqual(['1 check passed', 'done']);
  });
});

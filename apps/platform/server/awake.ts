/*
 * Keeps Windows awake while an AI works (DECISIONS.md D158): Windows's own call for it, made by a small
 * PowerShell that waits on its input. It needs no administrator rights, works for the browser and the desktop
 * app alike (both use this server), and lasts exactly as long as that program: ended with the last run, or by
 * Windows closing its input if the platform dies. The screen may still go dark.
 */
import { spawn, type ChildProcess } from 'node:child_process';

// ES_CONTINUOUS | ES_SYSTEM_REQUIRED
const SCRIPT =
  '$t = Add-Type -Name Power -Namespace Sinopis -PassThru -MemberDefinition \'[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);\'; [void]$t::SetThreadExecutionState(2147483649); Write-Output awake; [void][Console]::In.ReadLine()';

export const windowsAwake = (): ChildProcess =>
  spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
    { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
  );

/** `wanted`: the setting, read as each run starts. The answer: called when a run starts, it gives what ends it. */
export function createAwake(wanted: () => boolean, start: () => ChildProcess = windowsAwake) {
  const working = new Set<symbol>();
  let holder: ChildProcess | null = null;
  const release = () => {
    holder?.stdin?.end();
    holder = null;
  };
  return () => {
    const run = Symbol('run');
    working.add(run);
    if (!holder && wanted()) {
      const child = start();
      holder = child;
      // no PowerShell, or closed by hand: the AI works all the same
      child.on('error', () => {});
      child.stdin?.on('error', () => {});
      child.on('exit', () => {
        if (holder === child) holder = null;
      });
    }
    return () => {
      working.delete(run);
      if (!working.size) release();
    };
  };
}

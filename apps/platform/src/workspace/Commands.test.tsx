/* An AI's commands on one line (D186): counted, then one by one, each with its own output. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { bareCommand, Commands, type Ran } from './Commands';

beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
});
const show = (items: Ran[]) =>
  render(
    <Providers client={newQueryClient()}>
      <Commands items={items} />
    </Providers>,
  );
const PS = '"C:\\\\WINDOWS\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe" -Command ';

it('says how many ran and failed, on one line, and opens each on its own', () => {
  show([
    { command: `${PS}'git status'`, output: 'clean', exit: 0 },
    { command: 'npm test', output: 'two failed', exit: 1 },
    { command: 'ls', output: '', exit: null },
  ]);
  const all = screen.getByRole('button', { name: 'Ran 3 commands · 1 failed' });
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.queryByText('git status')).toBeNull();
  fireEvent.click(all);
  expect(all.getAttribute('aria-expanded')).toBe('true');
  expect(screen.queryByText('two failed')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /npm test.*exit 1/ }));
  expect(screen.getByText('two failed')).toBeTruthy();
  expect(screen.queryByText('clean')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'git status' }));
  expect(within(screen.getAllByLabelText('Command output')[0]!).getByText('clean')).toBeTruthy();
});

it('names a command that ran alone', () => {
  show([{ command: 'npm test', output: 'ok', exit: 0 }]);
  fireEvent.click(screen.getByRole('button', { name: 'Ran npm test' }));
  expect(screen.getByText('ok')).toBeTruthy();
});

it('shows what was asked for, without the shell around it', () => {
  expect(bareCommand(`${PS}'Get-Content a.txt | Select-String ''x'''`)).toBe("Get-Content a.txt | Select-String 'x'");
  expect(bareCommand('powershell.exe -NoProfile -Command "git log"')).toBe('git log');
  expect(bareCommand(`/bin/bash -lc 'ls -la'`)).toBe('ls -la');
  expect(bareCommand('node powershell.js -Commander x')).toBe('node powershell.js -Commander x');
});

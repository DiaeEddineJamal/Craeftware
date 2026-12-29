/*
 * Settings → Sinopis, D136: a project's variables shown by name only, the notifications switch asking for
 * the permission first, what Sinopis keeps with Clean up now, and the import of earlier conversations.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { FORGE_DEFAULTS } from './forge-settings';
import { formatBytes } from './ForgeExtras';
import { ForgeSettings } from './ForgeSettings';

MotionGlobalConfig.skipAnimations = true;

let vars: Record<string, string>;
let calls: { url: string; method: string; body?: any }[];
let global: Record<string, unknown>;
let storage: any;

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const settingsOut = (project: boolean) => ({
  global,
  ...(project ? { project: {}, vars: Object.keys(vars).sort() } : {}),
  inherited: { ...FORGE_DEFAULTS, ...global },
  effective: { ...FORGE_DEFAULTS, ...global },
  defaults: FORGE_DEFAULTS,
  found: { claude: null, codex: null },
  homes: { claude: '', codex: '' },
  fixed: { idleMinutes: false, maxRuns: false },
});
const REPORT = {
  copies: [
    {
      id: 'r1',
      kind: 'worktree',
      bytes: 2_500_000,
      project: 'p1',
      conversations: [{ project: 'p1', id: 'c1', title: 'Add a contact form' }],
      busy: false,
      changes: true,
    },
    { id: 'r2', kind: 'copy', bytes: 1_000, project: null, conversations: [], busy: false, changes: false },
  ],
  leftovers: { count: 1, bytes: 4_000 },
  undo: { count: 2, bytes: 3_000, unused: 1 },
  files: { count: 3, bytes: 9_000, unused: 1 },
  freeable: 12_000,
  total: 2_517_000,
};

async function serve(url: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? (init?.body ? 'POST' : 'GET');
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  calls.push({ url, method, body });
  if (url === '/api/forge/env/p1') {
    for (const [k, v] of Object.entries(body.values as Record<string, string | null>)) {
      if (k === 'PATH') return json({ error: 'forge_env_reserved' }, 400);
      if (v === null) delete vars[k];
      else vars[k] = v;
    }
    return json({ vars: Object.keys(vars).sort() });
  }
  if (url === '/api/forge/settings' && method === 'PUT') {
    Object.assign(global, body.values);
    return json(settingsOut(false));
  }
  if (url === '/api/projects') return json([{ id: 'p1', name: 'Shop', found: true, kind: 'scratch' }]);
  if (url === '/api/ai') return json([]);
  if (url === '/api/ai/models') return json({ claude: [], codex: [] });
  if (url === '/api/forge/settings') return json(settingsOut(false));
  if (url === '/api/forge/settings?project=p1') return json(settingsOut(true));
  if (url === '/api/forge/storage') return json(storage);
  if (url === '/api/forge/storage/clean') {
    storage = { ...REPORT, copies: [REPORT.copies[0]], leftovers: { count: 0, bytes: 0 }, total: 2_505_000 };
    return json({ removed: { copies: 1, leftovers: 1, undo: 1, files: 1 }, report: storage });
  }
  if (url === '/api/projects/p1/atelier/import') return json({ claude: [], codex: [], memory: [] });
  return json({});
}

beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  vars = {};
  calls = [];
  global = {};
  storage = REPORT;
  vi.stubGlobal('fetch', vi.fn(serve));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const page = (initialScope?: string) =>
  render(
    <Providers client={newQueryClient()}>
      <ForgeSettings initialScope={initialScope} />
    </Providers>,
  );

describe('Settings → Sinopis, D136', () => {
  it('saves a project’s variable and then shows its name only, with Replace and remove', async () => {
    page('p1');
    const name = await screen.findByRole('textbox', { name: 'Variable name' });
    const value = screen.getByLabelText('Value') as HTMLInputElement;
    // the value is typed hidden
    expect(value.type).toBe('password');
    fireEvent.change(name, { target: { value: 'stripe_key' } });
    fireEvent.change(value, { target: { value: 'sk_test_secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add the variable' }));
    await waitFor(() => expect(screen.getByText('STRIPE_KEY')).toBeTruthy());
    expect(calls.find((c) => c.url === '/api/forge/env/p1')?.body).toEqual({
      values: { STRIPE_KEY: 'sk_test_secret' },
    });
    // the value is nowhere on the page once saved
    expect(document.body.innerHTML).not.toContain('sk_test_secret');
    expect((screen.getByLabelText('Value') as HTMLInputElement).value).toBe('');
    const row = screen.getByText('STRIPE_KEY').closest('li') as HTMLElement;
    expect(within(row).getByText('set')).toBeTruthy();
    // Replace sends a new value for the same name
    fireEvent.click(within(row).getByRole('button', { name: 'Replace the value of STRIPE_KEY' }));
    fireEvent.change(screen.getByLabelText('New value of STRIPE_KEY'), { target: { value: 'sk_two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.url === '/api/forge/env/p1').at(-1)?.body).toEqual({
        values: { STRIPE_KEY: 'sk_two' },
      }),
    );
    // a name Sinopis sets itself is refused, with the reason
    fireEvent.change(screen.getByRole('textbox', { name: 'Variable name' }), { target: { value: 'PATH' } });
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add the variable' }));
    expect(await screen.findByText('Sinopis sets this variable itself: choose another name.')).toBeTruthy();
    // removed with its ×
    fireEvent.click(screen.getByRole('button', { name: 'Remove STRIPE_KEY' }));
    await waitFor(() => expect(screen.queryByText('STRIPE_KEY')).toBeNull());
  });

  it('lists the commands an AI may run, for this project, and says which Codex it does not hold for', async () => {
    page('p1');
    const field = await screen.findByRole('textbox', { name: 'Allowed command' });
    expect(screen.getByText(/When Codex cannot run live .* it cannot be limited this way/)).toBeTruthy();
    fireEvent.change(field, { target: { value: 'npm test' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT' && c.url === '/api/forge/settings')?.body).toEqual({
        scope: 'p1',
        values: { allowedCommands: ['npm test'] },
      }),
    );
  });

  it('opens the import of earlier conversations from a project, and says when this computer has none', async () => {
    page();
    expect(await screen.findByText('No Claude Code or Codex conversation on this computer.')).toBeTruthy();
    cleanup();
    page('p1');
    fireEvent.click(await screen.findByRole('button', { name: 'Import…' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('asks for the notifications permission when turned on, and stays off when it is refused', async () => {
    let answer: NotificationPermission = 'denied';
    const requestPermission = vi.fn(async () => answer);
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'default', requestPermission }));
    page();
    const sw = await screen.findByRole('switch', { name: 'System notifications' });
    fireEvent.click(sw);
    expect(await screen.findByText(/Notifications are blocked for this site/)).toBeTruthy();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    answer = 'granted';
    fireEvent.click(sw);
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ scope: 'global', values: { notifications: true } }),
    );
    expect(sw.getAttribute('aria-checked')).toBe('true');
  });

  it('shows what Sinopis keeps and cleans up what no conversation uses', async () => {
    page();
    expect(await screen.findByText('Add a contact form')).toBeTruthy();
    expect(screen.getByText('No conversation')).toBeTruthy();
    expect(screen.getByText('Shop · git worktree · changes to review')).toBeTruthy();
    const copy = document.querySelector('[data-copy="r1"]') as HTMLElement;
    expect(within(copy).getByText(formatBytes(2_500_000, 'en'))).toBeTruthy();
    expect(screen.getByText('1 folder left by a platform that stopped.')).toBeTruthy();
    expect(screen.getByText('2 in all, 1 that no conversation uses.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `Clean up (${formatBytes(12_000, 'en')})` }));
    await waitFor(() => expect(screen.queryByText('No conversation')).toBeNull());
    expect(calls.some((c) => c.url === '/api/forge/storage/clean' && c.method === 'POST')).toBe(true);
    expect(screen.getByText('Add a contact form')).toBeTruthy();
  });

  it('writes sizes in the reader’s language', () => {
    expect(formatBytes(512, 'en')).toBe('512 byte');
    expect(formatBytes(2_500_000, 'en')).toBe('2.5 MB');
    expect(formatBytes(2_500_000, 'ar')).not.toBe('2.5 MB');
  });
});

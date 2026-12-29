/* The first-launch onboarding (D114): the redirect, the tools step, a missing tool, the finish. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers, SetupGate } from '@/App';
import { Onboarding } from './Onboarding';

type Routes = Record<string, (body: any) => [number, unknown]>;
const tools = (over: Record<string, Partial<{ version: string | null; ok: boolean }>> = {}) =>
  [
    { name: 'node', version: '24.1.0', need: 'required', ok: true },
    { name: 'npm', version: '11.0.0', need: 'required', ok: true },
    { name: 'git', version: '2.50.0', need: 'required', ok: true },
    { name: 'java', version: null, need: 'spring', ok: false },
    { name: 'claude', version: null, need: 'optional', ok: false },
    { name: 'codex', version: null, need: 'optional', ok: false },
  ].map((t) => ({ ...t, ...over[t.name] }));

function mount(routes: Routes, at = '/') {
  localStorage.setItem('fk-platform-locale', 'en');
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const key = `${init.method ?? (init.body ? 'POST' : 'GET')} ${url}`;
      calls.push(key);
      const h = routes[key];
      const [status, json] = h ? h(init.body ? JSON.parse(String(init.body)) : undefined) : [404, { error: 'x' }];
      return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
    }),
  );
  const router = createMemoryRouter(
    [
      {
        element: <SetupGate />,
        children: [
          { path: 'setup', element: <Onboarding /> },
          { path: '/', element: <p>the dashboard</p> },
          { path: 'new', element: <p>the wizard</p> },
        ],
      },
    ],
    { initialEntries: [at] },
  );
  render(
    <Providers client={newQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return calls;
}

const base = (setup: boolean, list = tools()): Routes => ({
  'GET /api/session': () => [
    200,
    { craeftware: '0.7.0', projectsDir: 'C:/Users/a/Craeftware/clients', setup, platform: 'win32' },
  ],
  'GET /api/system?refresh=1': () => [200, list],
  'GET /api/system/installer': () => [200, { winget: true }],
  'GET /api/ai?refresh=1': () => [200, []],
  // dictation (D193): nothing installed, so its step is skipped
  'GET /api/speech': () => [200, { models: [], model: null, language: 'auto', fetching: null }],
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the first-launch onboarding', () => {
  it('opens instead of the dashboard until it is done', async () => {
    mount(base(false));
    expect(await screen.findByRole('heading', { name: 'Welcome to Cræftware' })).toBeTruthy();
  });

  it('stays out of the way once it is done', async () => {
    mount(base(true));
    expect(await screen.findByText('the dashboard')).toBeTruthy();
  });

  it('offers to install a missing tool, and lets you go on anyway', async () => {
    const calls = mount(
      {
        ...base(false, tools({ git: { version: null, ok: false } })),
        'POST /api/system/install/git': () => [200, { job: 'j1' }],
      },
      '/setup',
    );
    fireEvent.click(await screen.findByRole('button', { name: /Next/ }));
    expect(await screen.findByRole('heading', { name: 'The tools your projects use' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('A required tool is missing');
    // EventSource is not in happy-dom: the job is started, which is what this checks
    vi.stubGlobal(
      'EventSource',
      class {
        close() {}
      },
    );
    fireEvent.click((await screen.findAllByRole('button', { name: 'Install' }))[0]!);
    await waitFor(() => expect(calls).toContain('POST /api/system/install/git'));
    expect(screen.getByRole('button', { name: /Continue anyway/ })).toBeTruthy();
  });

  it('saves the projects folder, then finishes where you choose', async () => {
    const saved: unknown[] = [];
    const calls = mount(
      {
        ...base(false),
        'PUT /api/settings': (b) => (saved.push(b), [200, b]),
        'POST /api/system/pick-folder': () => [200, { path: 'D:/work/clients' }],
        'POST /api/setup': () => [200, { setup: true }],
      },
      '/setup',
    );
    for (const heading of [
      'The tools your projects use',
      'Writing with AI',
      'Dictate your messages',
      'Where your projects go',
    ]) {
      fireEvent.click(await screen.findByRole('button', { name: /^(Next|Skip)/ }));
      await screen.findByRole('heading', { name: heading });
    }
    // chosen with the system's picker, not typed
    fireEvent.click(screen.getByRole('button', { name: 'Browse…' }));
    await screen.findByText('D:/work/clients');
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Create my first project/ }));
    await waitFor(() => expect(calls).toContain('POST /api/setup'));
    expect(saved).toEqual([{ projectsDir: 'D:/work/clients' }]);
  });
});

describe('the projects folder without a system picker', () => {
  it('is typed instead', async () => {
    mount({ ...base(false), 'POST /api/system/pick-folder': () => [501, { error: 'picker_unsupported' }] }, '/setup');
    for (const heading of [
      'The tools your projects use',
      'Writing with AI',
      'Dictate your messages',
      'Where your projects go',
    ]) {
      fireEvent.click(await screen.findByRole('button', { name: /^(Next|Skip)/ }));
      await screen.findByRole('heading', { name: heading });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Browse…' }));
    expect(await screen.findByRole('textbox', { name: 'Folder' })).toBeTruthy();
  });
});

describe('a long projects folder', () => {
  it('is shortened in its middle, keeping where it starts and its last two folders', async () => {
    const { shortPath } = await import('./Onboarding');
    expect(shortPath('C:\\Users\\a\\Craeftware\\clients')).toBe('C:\\Users\\a\\Craeftware\\clients');
    expect(shortPath('C:\\Users\\Luziv\\AppData\\Local\\Temp\\claude\\scratchpad\\onb\\clients')).toBe(
      'C:\\…\\onb\\clients',
    );
    expect(shortPath('/home/someone/work/agency/clients/2026/projects')).toBe('/home/…/2026/projects');
  });
});

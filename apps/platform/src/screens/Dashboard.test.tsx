import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import type { ProjectSummary } from '@/api';
import { Dashboard } from './Dashboard';

const project = (o: Partial<ProjectSummary> = {}): ProjectSummary => ({
  id: 'a1',
  path: '/clients/acme',
  found: true,
  name: 'acme',
  frescokit: '0.1.0',
  packages: { '@frescokit/schema': '0.1.0', '@frescokit/api': '0.2.0', '@frescokit/admin': '0.2.0' },
  stacks: { backend: 'express', frontend: 'by-hand' },
  installed: true,
  git: { branch: 'main', changes: 2, lastCommit: { date: new Date().toISOString(), subject: 'start' } },
  core: { intact: true, problems: [] },
  upgrade: { available: false, packages: {} },
  health: null,
  ...o,
});

function mount(routes: Record<string, (body: any) => [number, unknown]>) {
  localStorage.setItem('fk-platform-locale', 'en');
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${url}`;
      calls.push(key);
      const h = routes[key];
      const [status, json] = h ? h(init.body ? JSON.parse(String(init.body)) : undefined) : [404, { error: 'x' }];
      return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
    }),
  );
  render(
    <Providers client={newQueryClient()}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </Providers>,
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the home dashboard', () => {
  it('shows the version a project’s health check reports', async () => {
    mount({
      'GET /api/projects': () => [
        200,
        [
          project({
            health: {
              url: 'https://api.acme.ma',
              ok: true,
              status: 200,
              version: { app: '1.4.0', frescokit: '0.4.0' },
            },
          }),
        ],
      ],
    });
    expect(await screen.findByText('Up: v1.4.0 (FrescoKit 0.4.0)')).toBeTruthy();
  });

  it('shows a card per client: stacks, versions, core, git, health, upgrade', async () => {
    mount({
      'GET /api/projects': () => [
        200,
        [
          project(),
          project({
            id: 'b2',
            name: 'legacy',
            core: { intact: false, problems: [{ file: 'core/server.ts', problem: 'changed' }] },
            upgrade: { available: true, packages: { '@frescokit/api': { from: '0.1.0', to: '0.2.0' } } },
            health: { url: 'https://api.acme.ma', ok: false, status: null, version: null },
            installed: false,
          }),
        ],
      ],
    });
    expect(await screen.findByRole('heading', { name: 'acme' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'legacy' })).toBeTruthy();
    expect(screen.getAllByText('Back end: Express')).toHaveLength(2);
    expect(screen.getAllByText('Front end: built by hand')).toHaveLength(2);
    expect(screen.getAllByText('api 0.2.0').length).toBeGreaterThan(0);
    expect(screen.getByText('Core intact')).toBeTruthy();
    expect(screen.getByText('Core changed (1)')).toBeTruthy();
    expect(screen.getAllByText(/2 uncommitted change/)).toHaveLength(2);
    expect(screen.getByText('Down')).toBeTruthy();
    expect(screen.getByText('No production address')).toBeTruthy();
    expect(screen.getAllByText('Last deploy: not connected')).toHaveLength(2);
    expect(screen.getByText('Upgrade available')).toBeTruthy();
    expect(screen.getByText('Up to date')).toBeTruthy();
    expect(screen.getByText('Not installed (npm install)')).toBeTruthy();
  });

  it('adds an existing project, and explains a folder that is not one', async () => {
    let list: ProjectSummary[] = [];
    const calls = mount({
      'GET /api/projects': () => [200, list],
      'POST /api/projects': (b) => {
        if (b.path !== '/clients/acme') return [400, { error: 'not_a_project' }];
        list = [project()];
        return [200, list[0]];
      },
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add an existing project' }))[0]!);
    const folder = await screen.findByLabelText('Folder');
    fireEvent.change(folder, { target: { value: '/tmp/nothing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('This folder is not a FrescoKit project (no core/manifest.json).')).toBeTruthy();
    fireEvent.change(folder, { target: { value: '/clients/acme' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'acme' })).toBeTruthy());
    expect(calls.filter((c) => c === 'POST /api/projects')).toHaveLength(2);
  });
});

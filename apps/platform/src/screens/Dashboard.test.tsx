import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { FakeSource } from '@/test/sinopis';
import type { ProjectSummary } from '@/api';
import { Dashboard } from './Dashboard';

const project = (o: Partial<ProjectSummary> = {}): ProjectSummary => ({
  id: 'a1',
  path: '/clients/acme',
  kind: 'template',
  found: true,
  name: 'acme',
  craeftware: '0.1.0',
  packages: { '@craeftware/schema': '0.1.0', '@craeftware/api': '0.2.0', '@craeftware/admin': '0.2.0' },
  stacks: { backend: 'express', frontend: 'by-hand' },
  installed: true,
  git: { branch: 'main', changes: 2, lastCommit: { date: new Date().toISOString(), subject: 'start' } },
  core: { intact: true, problems: [] },
  upgrade: { available: false, packages: {} },
  health: null,
  ...o,
});

function mount(routes: Record<string, (body: any) => [number, unknown] | Promise<[number, unknown]>>) {
  localStorage.setItem('fk-platform-locale', 'en');
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${url}`;
      calls.push(key);
      const h = routes[key];
      const [status, json] = h ? await h(init.body ? JSON.parse(String(init.body)) : undefined) : [404, { error: 'x' }];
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
              version: { app: '1.4.0', craeftware: '0.4.0' },
            },
          }),
        ],
      ],
    });
    expect(await screen.findByText('Up: v1.4.0 (core 0.4.0)')).toBeTruthy();
  });

  it('shows a card per client: stacks, versions, core, git, health, upgrade', async () => {
    mount({
      'GET /api/projects': () => [
        200,
        [
          project(),
          project({
            id: 'b2',
            name: 'atlas-motors',
            core: { intact: false, problems: [{ file: 'core/server.ts', problem: 'changed' }] },
            upgrade: { available: true, packages: { '@craeftware/api': { from: '0.1.0', to: '0.2.0' } } },
            health: { url: 'https://api.atlas-motors.test', ok: false, status: null, version: null },
            installed: false,
          }),
        ],
      ],
    });
    expect(await screen.findByRole('heading', { name: 'acme' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'atlas-motors' })).toBeTruthy();
    expect(screen.getAllByText('Express · built by hand')).toHaveLength(2);
    expect(screen.getAllByText(/\bapi 0\.2\.0\b/).length).toBeGreaterThan(0);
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
        if (b.path !== '/clients/acme') return [400, { error: 'folder_missing' }];
        list = [project()];
        return [200, list[0]];
      },
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Import an existing project' }))[0]!);
    const folder = await screen.findByLabelText('GitHub link, or folder on this computer');
    fireEvent.change(folder, { target: { value: '/tmp/nothing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('This folder does not exist. Check its path.')).toBeTruthy();
    fireEvent.change(folder, { target: { value: '/clients/acme' } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'acme' })).toBeTruthy());
    expect(calls.filter((c) => c === 'POST /api/projects')).toHaveLength(2);
  });

  it('shows a project from scratch with its label and git, no seal, health or upgrade, opening in Forge (D126)', async () => {
    mount({
      'GET /api/projects': () => [
        200,
        [
          project({
            id: 's1',
            kind: 'scratch',
            name: 'Side app',
            path: '/work/side-app',
            craeftware: null,
            packages: {},
            installed: false,
          }),
        ],
      ],
    });
    const link = await screen.findByRole('link', { name: 'Side app' });
    expect(link.getAttribute('href')).toBe('/atelier/s1');
    expect(screen.getByText('Sinopis')).toBeTruthy();
    expect(screen.queryByText('Core intact')).toBeNull();
    expect(screen.queryByText('Up to date')).toBeNull();
    expect(screen.queryByText('No production address')).toBeNull();
    expect(screen.queryByText('Last deploy: not connected')).toBeNull();
    expect(screen.getByText(/2 uncommitted change/)).toBeTruthy();
    // no production address for it
    fireEvent.click(screen.getByRole('button', { name: /Side app/ }));
    expect(await screen.findByText('Remove from the list')).toBeTruthy();
    expect(screen.queryByText(/Production address/)).toBeNull();
  });

  it('imports a folder without the template’s fingerprint in one step, as a project of Sinopis (D178)', async () => {
    const calls = mount({
      'GET /api/projects': () => [200, []],
      'POST /api/projects': () => [200, project({ id: 's2', kind: 'scratch', name: 'my-repo', path: '/work/my-repo' })],
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Import an existing project' }))[0]!);
    fireEvent.change(await screen.findByLabelText('GitHub link, or folder on this computer'), {
      target: { value: '/work/my-repo' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('my-repo is ready in Sinopis')).toBeTruthy();
    expect(calls).not.toContain('POST /api/projects/scratch');
  });

  it('chooses a folder with the system’s own window from the big box; a .zip has its link, or is dropped', async () => {
    const calls = mount({
      'GET /api/projects': () => [200, []],
      'POST /api/system/pick-folder': () => [200, { path: 'D:\\work\\shop' }],
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Import an existing project' }))[0]!);
    const box = await screen.findByRole('button', { name: /^Choose the project’s folder/ });
    const files = vi.spyOn(HTMLInputElement.prototype, 'click');
    fireEvent.click(box);
    const field = screen.getByLabelText<HTMLInputElement>('GitHub link, or folder on this computer');
    await waitFor(() => expect(field.value).toBe('D:\\work\\shop'));
    // no file window, which can only go into folders
    expect(files).not.toHaveBeenCalled();
    await waitFor(() => expect(box).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'Choose a .zip' }));
    expect(files).toHaveBeenCalledTimes(1);
    files.mockRestore();
    fireEvent.drop(box, { dataTransfer: { files: [new File([''], 'shop')] } });
    expect(await screen.findByText('Drop a .zip. For a folder, click and choose it.')).toBeTruthy();
    expect(calls.filter((c) => c.includes('upload'))).toEqual([]);
  });

  it('clones a GitHub link, says why when it cannot, and opens what was cloned (D182)', async () => {
    vi.stubGlobal('EventSource', FakeSource);
    const calls = mount({
      'GET /api/projects': () => [200, []],
      'POST /api/projects/clone': (b) => (b.url === 'nothing' ? [400, { error: 'clone_link' }] : [200, { job: 'j1' }]),
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Import an existing project' }))[0]!);
    const field = await screen.findByLabelText('GitHub link, or folder on this computer');
    const go = (value: string) => {
      fireEvent.change(field, { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    };
    go('nothing');
    expect(await screen.findByText('This is neither a GitHub link nor the full path of a folder.')).toBeTruthy();
    go('https://github.com/acme/shop');
    expect(await screen.findByText(/^Cloning…/)).toBeTruthy();
    await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
    FakeSource.at('/api/jobs/j1/events').send({ type: 'failed', error: 'clone_hidden' });
    expect(await screen.findByText(/none of your GitHub accounts can see it/)).toBeTruthy();
    FakeSource.all = [];
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
    FakeSource.at('/api/jobs/j1/events').send({ type: 'done', result: { id: 's3', kind: 'scratch', name: 'shop' } });
    expect(await screen.findByText('shop is ready in Sinopis')).toBeTruthy();
    expect(calls).not.toContain('POST /api/projects');
  });

  it('offers the folder’s earlier AI work after adding it, when some is found (D127)', async () => {
    const calls = mount({
      'GET /api/projects': () => [200, []],
      'POST /api/projects': () => [200, project({ id: 'a1' })],
      'GET /api/projects/a1/atelier/import': () => [
        200,
        {
          sessions: [
            {
              cli: 'claude',
              id: 'c1',
              title: 'Login page',
              at: new Date().toISOString(),
              size: 900,
              worktree: false,
              readable: true,
              imported: false,
            },
          ],
          instructions: [],
          room: 8000,
          skills: { claude: [], codex: [] },
          other: { cursor: false, windsurf: false },
        },
      ],
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Import an existing project' }))[0]!);
    fireEvent.change(await screen.findByLabelText('GitHub link, or folder on this computer'), {
      target: { value: '/clients/acme' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Bring in what the AIs know')).toBeTruthy();
    expect(screen.getByText('Login page')).toBeTruthy();
    expect(calls).toContain('GET /api/projects/a1/atelier/import');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(screen.queryByText('Bring in what the AIs know')).toBeNull());
  });

  it('drops a scan that ends after the dialog was closed, so the next Add shows the form (D127)', async () => {
    let answer: (v: [number, unknown]) => void = () => {};
    const calls = mount({
      'GET /api/projects': () => [200, []],
      'POST /api/projects': () => [200, project({ id: 'a1' })],
      'GET /api/projects/a1/atelier/import': () => new Promise((r) => (answer = r)),
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Import an existing project' }))[0]!);
    fireEvent.change(await screen.findByLabelText('GitHub link, or folder on this computer'), {
      target: { value: '/clients/acme' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(calls).toContain('GET /api/projects/a1/atelier/import'));
    fireEvent.keyDown(screen.getByLabelText('GitHub link, or folder on this computer'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByLabelText('GitHub link, or folder on this computer')).toBeNull());
    answer([
      200,
      {
        sessions: [
          {
            cli: 'claude',
            id: 'c1',
            title: 'Login page',
            at: new Date().toISOString(),
            size: 900,
            worktree: false,
            readable: true,
            imported: false,
          },
        ],
        instructions: [],
        room: 8000,
        skills: { claude: [], codex: [] },
        other: { cursor: false, windsurf: false },
      },
    ]);
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Import an existing project' }))[0]!);
    expect(await screen.findByLabelText('GitHub link, or folder on this computer')).toBeTruthy();
    expect(screen.queryByText('Bring in what the AIs know')).toBeNull();
  });

  it('closes as before when nothing is found', async () => {
    const calls = mount({
      'GET /api/projects': () => [200, []],
      'POST /api/projects': () => [200, project({ id: 'a1' })],
      'GET /api/projects/a1/atelier/import': () => [
        200,
        {
          sessions: [],
          instructions: [],
          room: 8000,
          skills: { claude: [], codex: [] },
          other: { cursor: false, windsurf: false },
        },
      ],
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Import an existing project' }))[0]!);
    fireEvent.change(await screen.findByLabelText('GitHub link, or folder on this computer'), {
      target: { value: '/clients/acme' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(calls).toContain('GET /api/projects/a1/atelier/import'));
    await waitFor(() => expect(screen.queryByLabelText('GitHub link, or folder on this computer')).toBeNull());
    expect(screen.queryByText('Bring in what the AIs know')).toBeNull();
  });
});

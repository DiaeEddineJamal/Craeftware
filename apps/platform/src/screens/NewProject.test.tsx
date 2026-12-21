import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { NewProject, ScratchForm, scratchFolder } from './NewProject';

function mount(at: string, routes: Record<string, (body: any) => [number, unknown]>) {
  localStorage.setItem('fk-platform-locale', 'en');
  const calls: { key: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${url}`;
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ key, body });
      const h = routes[key];
      const [status, json] = h ? h(body) : [404, { error: 'x' }];
      return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
    }),
  );
  render(
    <Providers client={newQueryClient()}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/new" element={<NewProject />} />
          <Route path="/new/scratch" element={<ScratchForm />} />
          <Route path="/atelier/:id" element={<p>Sinopis opened</p>} />
        </Routes>
      </MemoryRouter>
    </Providers>,
  );
  return calls;
}

const session = (): [number, unknown] => [
  200,
  { frescokit: '0.9.0', projectsDir: '/home/me/FrescoKit/clients', platform: 'linux' },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('a new project (D126)', () => {
  it('starts with the choice: the template or from scratch', async () => {
    mount('/new', { 'GET /api/session': session });
    expect(screen.getByRole('heading', { name: 'New project', level: 1 })).toBeTruthy();
    expect(screen.getByRole('link', { name: /From the FrescoKit template/ }).getAttribute('href')).toBe(
      '/new/template',
    );
    expect(screen.getByRole('link', { name: /From scratch/ }).getAttribute('href')).toBe('/new/scratch');
  });

  it('makes a project from scratch with a name and a folder, then opens it in Sinopis', async () => {
    const calls = mount('/new/scratch', {
      'GET /api/session': session,
      'POST /api/projects/scratch': () => [200, { id: 'abc123abc123', kind: 'scratch', name: 'Side app' }],
    });
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Side app' } });
    // without a folder, the new one it would make
    expect(await screen.findByText('/home/me/FrescoKit/clients/side-app')).toBeTruthy();
    // a slash in the name is part of the folder's name, as the server makes it
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Q3 / Q4 report' } });
    expect(await screen.findByText('/home/me/FrescoKit/clients/q3-q4-report')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Side app' } });
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: '/work/side' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and open in Sinopis' }));
    expect(await screen.findByText('Sinopis opened')).toBeTruthy();
    expect(calls.find((c) => c.key === 'POST /api/projects/scratch')?.body).toEqual({
      name: 'Side app',
      path: '/work/side',
    });
  });

  it('shows the server’s refusal under the folder', async () => {
    mount('/new/scratch', {
      'GET /api/session': session,
      'POST /api/projects/scratch': () => [400, { error: 'scratch_folder_unsafe' }],
    });
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Home' } });
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: '/home/me' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and open in Sinopis' }));
    await waitFor(() =>
      expect(
        screen.getByText(
          'Pick a project folder: not a drive root, your home folder, a folder that holds your projects, or a folder inside a FrescoKit project.',
        ),
      ).toBeTruthy(),
    );
  });
});

describe('the folder a project from scratch is given (D126)', () => {
  it('is the Latin slug for a Latin name, and keeps the letters of any other', () => {
    expect(scratchFolder('Side Project')).toBe('side-project');
    expect(scratchFolder('Q3 / Q4 report')).toBe('q3-q4-report');
    expect(scratchFolder('Client Atlas')).toBe('client-atlas');
    expect(scratchFolder('مقهى الأطلس')).toBe('مقهى-الأطلس');
    expect(scratchFolder('...')).toBe('project');
  });
});

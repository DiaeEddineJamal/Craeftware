import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { InstallPanel, LONG, ProjectInstall, type InstallStatus } from './Install';
import { NewClient } from './NewClient';

const ID = 'abc123abc123';
const status = (state: InstallStatus['state'], more: Partial<InstallStatus> = {}): InstallStatus => ({
  state,
  name: 'atlas',
  startedAt: Date.now(),
  lines: [],
  ...more,
});

function mount(ui: React.ReactNode, routes: Record<string, () => [number, unknown]>, locale = 'en') {
  localStorage.setItem('fk-platform-locale', locale);
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${url}`;
      calls.push(key);
      const [code, json] = routes[key]?.() ?? [404, { error: 'x' }];
      return new Response(JSON.stringify(json), { status: code, headers: { 'content-type': 'application/json' } });
    }),
  );
  render(<Providers client={newQueryClient()}>{ui}</Providers>);
  return calls;
}
const Where = () => {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
};
const wizard = (at: string) => (
  <MemoryRouter initialEntries={[at]}>
    <Where />
    <Routes>
      <Route path="/new/template" element={<NewClient />} />
      <Route path="/projects/:id" element={<p>Project opened</p>} />
    </Routes>
  </MemoryRouter>
);
const session = (): [number, unknown] => [
  200,
  { craeftware: '0.9.0', projectsDir: '/home/me/clients', platform: 'linux' },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('an install under way', () => {
  it.each([
    ['en', /longer than usual/, 'Stop'],
    ['fr', /plus long que d’habitude/, 'Arrêter'],
    ['ar', /أطول من المعتاد/, 'إيقاف'],
  ])('says when it takes longer than usual, not before (%s)', (locale, long, stop) => {
    mount(<InstallPanel id={ID} status={status('running')} />, {}, locale);
    expect(screen.queryByText(long)).toBeNull();
    expect(screen.getByRole('button', { name: stop })).toBeTruthy();
    cleanup();
    mount(<InstallPanel id={ID} status={status('running', { startedAt: Date.now() - LONG })} />, {}, locale);
    expect(screen.getByRole('status').textContent).toMatch(long);
  });

  it('stops, then tries again, on the project’s page', async () => {
    let now = status('running', { lines: ['$ npm install'] });
    const calls = mount(<ProjectInstall id={ID} known />, {
      [`GET /api/installs/${ID}`]: () => [200, now],
      [`DELETE /api/projects/${ID}/install`]: () => {
        now = status('stopped');
        return [200, { stopped: true }];
      },
      [`POST /api/projects/${ID}/install`]: () => {
        now = status('running');
        return [200, now];
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(await screen.findByText('Installing atlas was stopped')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    // the keyboard stays in the panel, whose status says what it is about
    expect(document.activeElement?.contains(screen.getByRole('button', { name: 'Try again' }))).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.getByRole('status').textContent).toContain('Installing atlas was stopped');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Installing atlas')).toBeTruthy();
    expect(calls.filter((c) => !c.startsWith('GET'))).toEqual([
      `DELETE /api/projects/${ID}/install`,
      `POST /api/projects/${ID}/install`,
    ]);
  });

  it.each(['failed', 'interrupted'] as const)('offers to try again when it %s', (state) => {
    mount(<InstallPanel id={ID} status={status(state, { lines: ['npm error network'] })} />, {});
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByText(/npm error network/)).toBeTruthy();
  });
});

describe('the wizard, left and come back to', () => {
  it('shows the install where it is, and opens the project when it ends well', async () => {
    let now = status('running');
    mount(wizard(`/new/template?project=${ID}`), {
      'GET /api/session': session,
      [`GET /api/installs/${ID}`]: () => [200, now],
    });
    expect(await screen.findByText('Installing atlas')).toBeTruthy();
    now = status('done');
    expect(await screen.findByText('Project opened', {}, { timeout: 5000 })).toBeTruthy();
  });

  it('opens the project when there is nothing more to say about it', async () => {
    mount(wizard(`/new/template?project=${ID}`), {
      'GET /api/session': session,
      [`GET /api/installs/${ID}`]: () => [200, null],
    });
    expect(await screen.findByText('Project opened')).toBeTruthy();
  });

  it('goes back to the choices when nothing was created', async () => {
    mount(wizard(`/new/template?project=${ID}`), {
      'GET /api/session': session,
      [`GET /api/installs/${ID}`]: () => [200, status('not_created', { lines: ['disk full'] })],
    });
    expect(await screen.findByText(/disk full/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/new/template'));
    expect(screen.getByLabelText('Client name')).toBeTruthy();
  });
});

describe('a name already taken', () => {
  const fill = async () => {
    fireEvent.change(await screen.findByLabelText('Client name'), { target: { value: 'Atlas' } });
    for (let n = 0; n < 5; n++) fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'Rabat' } });
    fireEvent.change(document.getElementById('privacy-email')!, { target: { value: 'privacy@atlas.example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Generate the project' })));
  };
  it.each([
    ['project_unfinished', 'See its install', `/new/template?project=${ID}`],
    ['project_same_name', 'Open', `/projects/${ID}`],
    ['project_not_listed', null, null],
    ['folder_exists', null, null],
  ])('says what to do instead (%s)', async (code, link, to) => {
    mount(wizard('/new/template'), {
      'GET /api/session': session,
      'POST /api/projects/new': () => [400, { error: code, folder: '/home/me/clients/atlas', id: ID }],
    });
    await fill();
    expect((await screen.findByRole('alert')).textContent).toContain('/home/me/clients/atlas');
    if (link) expect(screen.getByRole('link', { name: link }).getAttribute('href')).toBe(to);
    fireEvent.click(screen.getByRole('button', { name: 'Change the name' }));
    expect(screen.getByLabelText<HTMLInputElement>('Client name').value).toBe('Atlas');
  });

  it('says it when the install can’t be read, and tries again', async () => {
    let answers = false;
    mount(wizard('/new/template'), {
      'GET /api/session': session,
      'POST /api/projects/new': () => [200, { job: 'j', id: ID, folder: '/home/me/clients/atlas' }],
      [`GET /api/installs/${ID}`]: () => (answers ? [200, status('running')] : [500, { error: 'internal' }]),
    });
    await fill();
    const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 15_000 });
    answers = true;
    fireEvent.click(again);
    expect(await screen.findByText('Installing atlas')).toBeTruthy();
  }, 20_000);

  it('puts the project in the address once it is accepted', async () => {
    mount(wizard('/new/template'), {
      'GET /api/session': session,
      'POST /api/projects/new': () => [200, { job: 'j', id: ID, folder: '/home/me/clients/atlas' }],
      [`GET /api/installs/${ID}`]: () => [200, status('running')],
    });
    await fill();
    expect(await screen.findByText('Installing atlas')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe(`/new/template?project=${ID}`);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Back' }).disabled).toBe(true);
  });
});

/* The Brand tab (D167): nothing typed is lost, nobody's change is overwritten, and each problem is at its field. */
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Link, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backOfficeMenu, brandProblem, type BrandFile } from '@craeftware/schema';
import { newQueryClient, Providers } from '@/App';
import type { PreviewUpdate } from '../../../preview/protocol';
import BrandTab from './BrandTab';
import type { Identity } from './model';

// a busy computer takes its time
configure({ asyncUtilTimeout: 15_000 });

const URL_ = '/api/projects/p1/identity';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0]);
const site = {
  locales: [{ code: 'fr', label: 'Français', dir: 'ltr' as const }],
  defaultLocale: 'fr',
  pages: [{ slug: 'home', label: 'Accueil', route: '/', blocks: true, sections: 1 }],
  collections: [
    { name: 'news', label: { fr: 'Actualités', en: 'News' } },
    { name: 'jobs', label: { fr: 'Offres', en: 'Jobs' } },
  ],
  settings: [],
};
const identity = (over: Partial<Identity> = {}): Identity => ({
  version: 'v1',
  file: { name: 'Acmé', colors: { primary: '#0f766e' } },
  problems: [],
  base: { name: 'Acmé', colors: { primary: '#0f766e' } },
  baseProblems: [],
  menu: backOfficeMenu(site),
  known: true,
  reading: 'ok',
  applies: true,
  changedAt: '2026-12-22T10:00:00.000Z',
  site,
  ...over,
});

let server: Identity;
let run: Record<string, unknown>;
/** The project's install, as the server tells it. */
let install: Record<string, unknown> | null;
/** What the next PUT answers instead of saving. */
let refuse: ((body: { file: BrandFile; version: string }) => [number, unknown] | null) | null;
let calls: { method: string; url: string; body: any; type: string | null }[];
const puts = () => calls.filter((c) => c.method === 'PUT').map((c) => c.body);

beforeEach(() => {
  server = identity();
  refuse = null;
  install = null;
  calls = [];
  run = { state: 'stopped', url: null, startedAt: null, log: [], mails: [], admin: null, error: null };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const type = new Headers(init.headers).get('content-type');
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
      calls.push({ method, url, body, type });
      const json = (status: number, x: unknown) => new Response(JSON.stringify(x), { status });
      if (url.startsWith(`${URL_}/assets/`) && method === 'POST') return json(200, { address: '/assets/logo-abc.png' });
      if (url.startsWith(URL_) && method === 'PUT') {
        const no = refuse?.(body);
        if (no) return json(...no);
        server = { ...server, file: body.file, version: `${body.version}+`, changedAt: '2026-12-22T11:00:00.000Z' };
        return json(200, server);
      }
      if (url.startsWith(URL_)) return json(200, server);
      if (url.includes('/run')) {
        if (method === 'POST') run = { ...run, state: 'starting' };
        return json(200, run);
      }
      if (url.endsWith('/install')) {
        install = { state: 'running', name: 'acme', startedAt: Date.now(), lines: [] };
        return json(200, install);
      }
      if (url.startsWith('/api/installs/')) return json(200, install);
      return json(200, {});
    }),
  );
  // happy-dom makes no address for a file
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function show(locale = 'en') {
  localStorage.setItem('fk-platform-locale', locale);
  const client = newQueryClient();
  const router = createMemoryRouter(
    [
      {
        path: '/brand',
        element: (
          <>
            <Link to="/elsewhere">Away</Link>
            <BrandTab projectId="p1" />
          </>
        ),
      },
      { path: '/elsewhere', element: <p>Elsewhere</p> },
    ],
    { initialEntries: ['/brand'] },
  );
  render(
    <Providers client={client}>
      <RouterProvider router={router} />
    </Providers>,
  );
  await screen.findByRole('form');
  return { client, router };
}
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
// the picker and the text field have the same name
const colour = (value: string) =>
  fireEvent.change(screen.getByLabelText('Primary colour', { selector: '#brand-colors-primary' }), {
    target: { value },
  });
const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name, expanded: false }));
const save = () => fireEvent.click(screen.getByRole('button', { name: /^(Save|Enregistrer)$/ }));

describe('editing and saving', () => {
  it('says what is not saved, then writes the whole file with the version it read', async () => {
    await show();
    expect(screen.getByText('All saved')).toBeTruthy();
    save();
    expect(puts()).toEqual([]);
    type('Name', 'Acme SA');
    colour('#ff0000');
    expect(screen.getByText('2 changes not saved')).toBeTruthy();
    save();
    await screen.findByText(/Saved in the project/);
    expect(puts()).toEqual([{ version: 'v1', file: { name: 'Acme SA', colors: { primary: '#ff0000' } } }]);
    // the next one starts from there
    type('Name', 'Acme');
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]).toMatchObject({ version: 'v1+' });
  });

  it('saves a short colour while the field is still in use, and refuses half of one', async () => {
    await show();
    colour('#f00');
    expect(screen.getByText('1 change not saved')).toBeTruthy();
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toMatchObject({ file: { colors: { primary: '#f00' } } });
    await screen.findByText(/Saved in the project/);
    colour('#f00a');
    expect(screen.queryByText('A colour like #2563eb.')).toBeNull();
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(await screen.findByText('A colour like #2563eb.')).toBeTruthy();
    expect(puts()).toHaveLength(1);
  });

  it('goes back to the project’s own value, and the field takes the focus', async () => {
    await show();
    type('Name', 'Acme SA');
    fireEvent.click(screen.getByRole('button', { name: 'Name: go back to the original (Acmé)' }));
    const name = screen.getByLabelText<HTMLInputElement>('Name');
    expect(name.value).toBe('Acmé');
    expect(document.activeElement).toBe(name);
  });

  it('keeps the form when a save is refused, and says why at the field, in the interface’s language', async () => {
    await show('fr');
    type('Nom', 'Acme SA');
    refuse = () => [
      400,
      { error: 'identity_invalid', problems: [brandProblem('email.senderName', 'text', { max: 80 })] },
    ];
    save();
    // its section opened, and the caret in it
    const sender = await screen.findByLabelText<HTMLInputElement>('Nom de l’expéditeur');
    await waitFor(() => expect(document.activeElement).toBe(sender));
    expect(sender.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(sender.getAttribute('aria-describedby')!.split(' ')[1]!)!.textContent).toContain(
      'Un texte de 80 caractères',
    );
    expect(screen.getByLabelText<HTMLInputElement>('Nom').value).toBe('Acme SA');
    expect(screen.getByText('Des réglages sont à corriger.')).toBeTruthy();
    type('Nom de l’expéditeur', 'Acme');
    expect(sender.getAttribute('aria-invalid')).toBeNull();
  });

  it('goes to what is wrong without asking the server', async () => {
    await show();
    type('Name', '');
    save();
    expect(screen.getByText('Give a name.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    expect(puts()).toEqual([]);
  });

  it('asks before leaving with changes, and not without', async () => {
    const { router } = await show();
    type('Name', 'Acme SA');
    fireEvent.click(screen.getByRole('link', { name: 'Away' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stay' }));
    expect(router.state.location.pathname).toBe('/brand');
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Acme SA');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('form')));
    fireEvent.click(screen.getByRole('link', { name: 'Away' }));
    await screen.findByText('Elsewhere');
  });

  it('leaves when told to', async () => {
    await show();
    type('Name', 'Acme SA');
    fireEvent.click(screen.getByRole('link', { name: 'Away' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave without saving' }));
    await screen.findByText('Elsewhere');
  });
});

describe('a file someone else changed meanwhile', () => {
  const theirs = () =>
    identity({ version: 'v2', file: { name: 'Acmé', colors: { primary: '#0f766e' }, radius: 4, theme: 'dark' } });
  const conflict = async () => {
    await show();
    type('Name', 'Acme SA');
    server = theirs();
    refuse = (b) => (b.version === 'v2' ? null : [409, { error: 'identity_changed', current: server }]);
    save();
    return screen.findByRole('alertdialog', { name: 'The identity changed in the meantime' });
  };

  it('is said with what changed; keeping mine writes it over theirs, whose other fields stay', async () => {
    const dialog = await conflict();
    expect(within(dialog).getByText(/changed: Corners and Starting theme/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep my changes' }));
    await screen.findByText(/Saved in the project/);
    expect(puts().at(-1)).toEqual({
      version: 'v2',
      file: { name: 'Acme SA', colors: { primary: '#0f766e' }, radius: 4, theme: 'dark' },
    });
  });

  it('keeps everything else when theirs can’t be read any more', async () => {
    const before = server.file!;
    await show();
    type('Name', 'Acme SA');
    server = identity({ version: 'v2', file: null, problems: [brandProblem('', 'not_json')] });
    refuse = (b) => (b.version === 'v2' ? null : [409, { error: 'identity_changed', current: server }]);
    save();
    const dialog = await screen.findByRole('alertdialog', { name: 'The identity changed in the meantime' });
    expect(within(dialog).getByText(/can no longer be read/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep my changes' }));
    await screen.findByText(/Saved in the project/);
    expect(puts().at(-1)).toEqual({ version: 'v2', file: { ...before, name: 'Acme SA' } });
  });

  it('takes theirs when asked, and does nothing on Cancel', async () => {
    let dialog = await conflict();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Acme SA');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose' }));
    dialog = await screen.findByRole('alertdialog', { name: 'The identity changed in the meantime' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take their version' }));
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Acmé');
    expect(puts()).toHaveLength(1);
  });

  it('is simply taken when nothing was changed here', async () => {
    const { client } = await show();
    server = { ...theirs(), file: { name: 'By a colleague' } };
    await act(() => client.refetchQueries({ queryKey: ['identity', 'p1'] }));
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('By a colleague'));
    expect(screen.getByText('Updated: changed outside this screen.')).toBeTruthy();
  });
});

describe('files', () => {
  const give = (label: string, name: string, bytes: Uint8Array) =>
    fireEvent.change(screen.getByLabelText(label, { selector: 'input[type=file]' }), {
      target: { files: [new File([bytes as Uint8Array<ArrayBuffer>], name)] },
    });

  it('refuses one at its field, keeps what was there, and sends nothing', async () => {
    await show();
    expect(screen.getByText('SVG, PNG, JPG, or WebP, 1 MB at most.')).toBeTruthy();
    give('Logo', 'logo.svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>'));
    await screen.findByText(/This SVG holds code/);
    give('Logo', 'logo.gif', PNG);
    await screen.findByText(/This kind of file does not suit here/);
    expect(screen.getByText('All saved')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('sends one only with the save, as bytes of no type, and writes the address it got', async () => {
    await show();
    give('Logo', 'My logo.png', PNG);
    await screen.findByText('My logo.png');
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    save();
    await screen.findByText(/Saved in the project/);
    const sent = calls.find((c) => c.method === 'POST')!;
    expect([sent.url, sent.type]).toEqual([`${URL_}/assets/logo?name=My%20logo.png`, 'application/octet-stream']);
    expect(puts()[0].file.logo).toBe('/assets/logo-abc.png');
    // out again: nothing to write where the project has none
    fireEvent.click(screen.getByRole('button', { name: 'Remove: Logo' }));
    save();
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1].file).not.toHaveProperty('logo');
  });
});

describe('the menu', () => {
  it('moves an entry with the arrows, renames it in one language and hides it', async () => {
    await show();
    open(/^Menu/);
    const grip = screen.getByRole('button', { name: 'Move “Jobs”: up and down arrows' });
    grip.focus();
    fireEvent.keyDown(grip, { key: 'ArrowUp' });
    expect(screen.getByText('Jobs, 2 of 3')).toBeTruthy();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Move “Jobs”: up and down arrows');
    fireEvent.click(screen.getByRole('button', { name: 'Rename “Bin”' }));
    type('Name of “Bin” (English)', 'Trash');
    fireEvent.click(screen.getByRole('button', { name: 'Hide “News”' }));
    save();
    await waitFor(() => expect(puts()).toHaveLength(1));
    const { menu } = puts()[0].file as BrandFile;
    expect(menu!.slice(0, 4)).toEqual([
      { key: 'dashboard' },
      { key: 'pages' },
      { key: 'collection:jobs' },
      { key: 'collection:news', hidden: true },
    ]);
    expect(menu).toContainEqual({ key: 'bin', label: { en: 'Trash' } });
    expect(menu).toHaveLength(server.menu.length);
  });
});

describe('a project that can’t be read', () => {
  it('still takes the rest, offers to install it, and doesn’t guess its original values', async () => {
    server = identity({ known: false, reading: 'not-installed', menu: [], site: null });
    await show();
    expect(screen.getByRole('button', { name: 'Install the project' })).toBeTruthy();
    expect(screen.queryByText('From the project')).toBeNull();
    open(/^Menu/);
    expect(screen.getByText(/The menu’s entries will show once/)).toBeTruthy();
    type('Name', 'Acme SA');
    expect(screen.queryByRole('button', { name: /go back to the original/ })).toBeNull();
    save();
    await screen.findByText(/Saved in the project/);
  });

  it('installs it with the one install of the project, then reads it again', async () => {
    server = identity({ known: false, reading: 'not-installed', menu: [], site: null });
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Install the project' }));
    const busy = await screen.findByRole('button', { name: 'Installing…' });
    expect(busy.matches(':disabled')).toBe(true);
    // the type the server asks for: another local page can't send it
    expect(calls.find((c) => c.url.endsWith('/install'))).toMatchObject({ method: 'POST', type: 'application/json' });
    expect(calls.some((c) => c.url.includes('fresh=1'))).toBe(false);
    server = identity();
    install = { ...install, state: 'done' };
    await waitFor(() => expect(calls.some((c) => c.url.includes('fresh=1'))).toBe(true), { timeout: 4000 });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Install the project' })).toBeNull());
  });

  it('replaces a broken file only when asked', async () => {
    server = identity({ file: null, problems: [brandProblem('', 'not_json')] });
    await show();
    expect(
      screen.getByLabelText('Name').matches(':disabled') ||
        !!screen.getByLabelText('Name').closest('fieldset[disabled]'),
    ).toBe(true);
    save();
    expect(puts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Replace it' }));
    save();
    await waitFor(() => expect(puts()).toEqual([{ version: 'v1', file: {} }]));
  });

  it('says when the project’s Craeftware is too old to show it', async () => {
    server = identity({ applies: false });
    await show();
    expect(screen.getByText(/does not read the identity yet/)).toBeTruthy();
  });
});

describe('where it can be seen', () => {
  it('offers to restart a local back office that started before the change', async () => {
    run = { ...run, state: 'running', url: 'http://localhost:4801', startedAt: '2026-12-22T10:30:00.000Z' };
    await show();
    expect(screen.queryByRole('button', { name: 'Restart the local back office' })).toBeNull();
    type('Name', 'Acme SA');
    save();
    fireEvent.click(await screen.findByRole('button', { name: 'Restart the local back office' }));
    await screen.findByText(/^Restarting the local back office/);
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/run?restart=1'))).toBe(true);
  });

  it('gives the preview each change at once, once it says it is ready', async () => {
    await show();
    const frame = screen.getByTitle<HTMLIFrameElement>('Preview · Sign-in');
    const got: PreviewUpdate[] = [];
    const inside = { postMessage: (m: PreviewUpdate) => got.push(m) };
    Object.defineProperty(frame, 'contentWindow', { value: inside });
    const say = (source: unknown) =>
      act(() => {
        const e = new MessageEvent('message', {
          data: { type: 'fk-preview-ready', texts: { panel: { en: 'All in one place.' } } },
          origin: location.origin,
        });
        Object.defineProperty(e, 'source', { value: source });
        window.dispatchEvent(e);
      });
    say({});
    expect(got).toEqual([]);
    say(inside);
    expect(got.at(-1)!.state).toMatchObject({ view: 'sign-in', look: { name: 'Acmé', primary: '#0f766e' } });
    type('Name', 'Acme SA');
    expect(got.at(-1)!.state.look.name).toBe('Acme SA');
    // half a colour doesn't make the preview jump; a wrong one is said, and the project's is kept
    colour('#ff');
    expect(got.at(-1)!.state.look.primary).toBe('#0f766e');
    fireEvent.blur(screen.getByLabelText('Primary colour', { selector: '#brand-colors-primary' }));
    expect(screen.getByText('A colour like #2563eb.')).toBeTruthy();
    // a section shows its own screen
    open(/^E-mails/);
    expect(got.at(-1)!.state.view).toBe('email');
  });
});

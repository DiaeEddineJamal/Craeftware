/*
 * Settings → Forge (D134): all projects or one project's own, "Same as all projects" until a value is
 * changed and Reset back to it; the sounds switch muting beUI's sounds at once; the AIs' rows.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSoundsMuted, soundsMuted } from '@craeftware/ui/lib/sound';
import { newQueryClient, Providers } from '@/App';
import { FORGE_DEFAULTS, useForgeMigration } from './forge-settings';
import { ForgeSettings } from './ForgeSettings';

MotionGlobalConfig.skipAnimations = true;

/** A small platform: its settings kept in memory as server/forge-settings.ts keeps them in platform.json. */
let state: { global: Record<string, unknown>; project: Record<string, unknown> };
let puts: { scope: string; values: Record<string, unknown> }[];

const settingsOut = (project: boolean) => {
  const inherited = { ...FORGE_DEFAULTS, ...state.global };
  return {
    global: state.global,
    ...(project ? { project: state.project } : {}),
    inherited,
    effective: project ? { ...inherited, ...state.project } : inherited,
    defaults: FORGE_DEFAULTS,
    found: { claude: 'C:\\tools\\claude.cmd', codex: null },
    homes: { claude: 'C:\\Users\\me\\.claude', codex: 'C:\\Users\\me\\.codex' },
    fixed: { idleMinutes: false, maxRuns: false },
  };
};

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
/** The platform's answers; a PUT sets the scope's values, null removing one. */
async function serve(url: string, init?: RequestInit): Promise<Response> {
  if (init?.method === 'PUT') {
    const body = JSON.parse(String(init.body));
    puts.push(body);
    // the server's checks (D135): an address that is not local is refused
    if (String(body.values.devUrl ?? '').includes('example.com')) return json({ error: 'forge_dev_url' }, 400);
    const target = body.scope === 'global' ? state.global : state.project;
    for (const [k, v] of Object.entries(body.values as Record<string, unknown>)) {
      if (v === null) delete target[k];
      else target[k] = v;
    }
    return json(settingsOut(body.scope !== 'global'));
  }
  if (url === '/api/projects')
    return json([
      { id: 'p1', name: 'Shop', found: true, kind: 'scratch' },
      { id: 'p2', name: 'Agency site', found: true, kind: 'template' },
    ]);
  if (url === '/api/ai')
    return json([{ name: 'claude', label: 'Claude Code', version: '9.9.9', signedIn: true, method: 'claude.ai' }]);
  if (url === '/api/ai/models') return json({ claude: [], codex: [] });
  if (url === '/api/forge/settings') return json(settingsOut(false));
  if (url === '/api/forge/settings?project=p1' || url === '/api/forge/settings?project=p2')
    return json(settingsOut(true));
  return json({});
}

beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  state = { global: {}, project: {} };
  puts = [];
  setSoundsMuted(false);
  vi.stubGlobal('fetch', vi.fn(serve));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  setSoundsMuted(false);
});

const page = (initialScope?: string) =>
  render(
    <Providers client={newQueryClient()}>
      <ForgeSettings initialScope={initialScope} />
    </Providers>,
  );
const rowOf = (label: string) =>
  screen.getByText(label, { selector: 'div.text-sm' }).closest('div.flex') as HTMLElement;
const pick = async (trigger: string, option: string) => {
  fireEvent.click(screen.getByRole('button', { name: trigger }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};

describe('Settings → Forge (D134)', () => {
  it('shows all projects’ values with the AIs, the runs and the sounds', async () => {
    page();
    expect(await screen.findByText('AIs')).toBeTruthy();
    // the AI found, its program on PATH and its data folder as the placeholders
    expect(await screen.findByText('9.9.9')).toBeTruthy();
    expect(screen.getByText(/Ready · Version/)).toBeTruthy();
    expect(screen.getByText('Empty: the one on PATH, C:\\tools\\claude.cmd')).toBeTruthy();
    expect(screen.getByText('Empty: the one on PATH (none found)')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Claude Code · Data folder' }).getAttribute('placeholder')).toBe(
      'C:\\Users\\me\\.claude',
    );
    expect(screen.getByRole('switch', { name: 'Use my own Codex configuration' }).getAttribute('aria-checked')).toBe(
      'false',
    );
    expect(screen.getByRole('switch', { name: 'Web search' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Commands' }).getAttribute('aria-checked')).toBe('true');
    expect((screen.getByRole('spinbutton', { name: 'Inactivity limit' }) as HTMLInputElement).value).toBe('15');
    expect(screen.getByText('Runs at once')).toBeTruthy();
    // no "Same as all projects" here: these are all projects' values
    expect(screen.queryByText('Same as all projects')).toBeNull();
  });

  it('turns a global value off, and checks the inactivity limit before saving it', async () => {
    page();
    const web = await screen.findByRole('switch', { name: 'Web search' });
    fireEvent.click(web);
    await waitFor(() => expect(puts).toEqual([{ scope: 'global', values: { web: false } }]));
    expect(web.getAttribute('aria-checked')).toBe('false');
    const minutes = screen.getByRole('spinbutton', { name: 'Inactivity limit' });
    fireEvent.change(minutes, { target: { value: '2' } });
    fireEvent.blur(minutes);
    // refused here, nothing sent
    expect(await screen.findByText('This value is not accepted.')).toBeTruthy();
    expect(puts).toHaveLength(1);
    fireEvent.change(minutes, { target: { value: '45' } });
    fireEvent.blur(minutes);
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'global', values: { idleMinutes: 45 } }));
  });

  it('shows a project’s values as the same as all projects, its own once changed, and resets them', async () => {
    state.global = { permission: 'auto' };
    page();
    await pick('Settings for', 'Shop');
    // only what a project can have: no AIs, runs or sounds
    expect(
      await screen.findByText(
        'The AIs, runs and sounds are the same for every project: choose All projects to change them.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('AIs')).toBeNull();
    const permission = rowOf('Permissions');
    expect(within(permission).getByText('Same as all projects')).toBeTruthy();
    // all projects' value shows until the project has its own
    await waitFor(() =>
      expect(within(rowOf('Permissions')).getByRole('button', { name: 'Permissions' }).textContent).toContain('Auto'),
    );
    await pick('Permissions', 'Read only');
    await waitFor(() => expect(puts).toEqual([{ scope: 'p1', values: { permission: 'read' } }]));
    expect(await within(rowOf('Permissions')).findByText('Set for this project')).toBeTruthy();
    // the others still follow all projects
    expect(within(rowOf('Web search')).getByText('Same as all projects')).toBeTruthy();
    fireEvent.click(
      within(rowOf('Permissions')).getByRole('button', { name: 'Permissions: use the value of all projects' }),
    );
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { permission: null } }));
    expect(await within(rowOf('Permissions')).findByText('Same as all projects')).toBeTruthy();
    expect(state.project).toEqual({});
  });

  it('opens on the project Forge’s menu asked for', async () => {
    page('p1');
    expect(await screen.findAllByText('Same as all projects')).not.toHaveLength(0);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Settings for' }).textContent).toContain('Shop'));
  });

  it('mutes Chat App’s sounds at once when they are turned off, and saves it for all projects', async () => {
    page();
    const sounds = await screen.findByRole('switch', { name: 'Chat sounds' });
    expect(sounds.getAttribute('aria-checked')).toBe('true');
    expect(soundsMuted()).toBe(false);
    fireEvent.click(sounds);
    expect(soundsMuted()).toBe(true);
    await waitFor(() => expect(puts).toEqual([{ scope: 'global', values: { sounds: false } }]));
    fireEvent.click(sounds);
    expect(soundsMuted()).toBe(false);
  });
});

describe('the picks a browser kept before D134', () => {
  it('go to the platform once, then are forgotten here', async () => {
    localStorage.setItem('fk-atelier-choice', JSON.stringify({ claude: { model: 'opus', effort: 'high' } }));
    localStorage.setItem('fk-atelier-permission', 'auto');
    localStorage.setItem('fk-atelier-connectors-p1', JSON.stringify(['pinger']));
    const posts: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url !== '/api/forge/settings/migrate') return serve(url, init);
        posts.push(JSON.parse(String(init?.body)));
        return json({ migrated: true });
      }),
    );
    const Migrate = () => {
      useForgeMigration();
      return null;
    };
    render(
      <Providers client={newQueryClient()}>
        <Migrate />
      </Providers>,
    );
    await waitFor(() => expect(localStorage.getItem('fk-atelier-choice')).toBeNull());
    expect(posts).toEqual([
      {
        choice: { claude: { model: 'opus', effort: 'high' } },
        permission: 'auto',
        connectors: { p1: ['pinger'] },
      },
    ]);
    expect(localStorage.getItem('fk-atelier-permission')).toBeNull();
    expect(localStorage.getItem('fk-atelier-connectors-p1')).toBeNull();
    // the locale and the panels' state stay in the browser
    expect(localStorage.getItem('fk-platform-locale')).toBe('en');
  });
});

describe('a project’s working copy, setup, dev and check commands (D135)', () => {
  it('says on all projects’ page that they are set per project', async () => {
    page();
    expect(
      await screen.findByText(
        'The working copy, the setup command, running the project, the checks, the variables for the AI, the allowed commands and the history import are set per project: choose a project above.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Setup command')).toBeNull();
  });

  it('edits what the copy leaves out, and saves the setup and check commands when their field is left', async () => {
    page('p1');
    const add = await screen.findByRole('textbox', { name: 'Folder, file or pattern to leave out' });
    fireEvent.change(add, { target: { value: 'coverage/' } });
    fireEvent.keyDown(add, { key: 'Enter' });
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { exclude: ['coverage/'] } }));
    expect(await screen.findByText('coverage/')).toBeTruthy();
    expect((add as HTMLInputElement).value).toBe('');
    fireEvent.change(add, { target: { value: 'docs/*.md' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { exclude: ['coverage/', 'docs/*.md'] } }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove coverage/' }));
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { exclude: ['docs/*.md'] } }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove docs/*.md' }));
    // an empty list is no list
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { exclude: null } }));

    const setup = screen.getByRole('textbox', { name: 'Setup command' });
    expect(setup.getAttribute('placeholder')).toBe('npm ci');
    fireEvent.change(setup, { target: { value: ' npm ci ' } });
    fireEvent.blur(setup);
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { setupCommand: 'npm ci' } }));
    const check = screen.getByRole('textbox', { name: 'Check command' });
    fireEvent.change(check, { target: { value: 'npm test' } });
    fireEvent.keyDown(check, { key: 'Enter' });
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { checkCommand: 'npm test' } }));
    // emptied: none again
    fireEvent.change(check, { target: { value: '' } });
    fireEvent.blur(check);
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { checkCommand: null } }));
  });

  it('offers a dev command and address for a project from scratch, with the server’s reason under a refused one', async () => {
    page('p1');
    const dev = await screen.findByRole('textbox', { name: 'Dev command' });
    fireEvent.change(dev, { target: { value: 'npm run dev' } });
    fireEvent.blur(dev);
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { devCommand: 'npm run dev' } }));
    const url = screen.getByRole('textbox', { name: 'Address' });
    fireEvent.change(url, { target: { value: 'http://example.com:3000' } });
    fireEvent.blur(url);
    expect(await screen.findByText('A local address with its port, such as http://localhost:5173.')).toBeTruthy();
    // kept in the field, to correct
    expect((url as HTMLInputElement).value).toBe('http://example.com:3000');
    fireEvent.change(url, { target: { value: 'http://localhost:5173' } });
    fireEvent.blur(url);
    await waitFor(() => expect(puts.at(-1)).toEqual({ scope: 'p1', values: { devUrl: 'http://localhost:5173' } }));
    await waitFor(() =>
      expect(screen.queryByText('A local address with its port, such as http://localhost:5173.')).toBeNull(),
    );
  });

  it('says a template project runs by itself, with no dev command', async () => {
    page('p2');
    expect(await screen.findByText('A project made from the template runs by itself')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Dev command' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Setup command' })).toBeTruthy();
  });
});

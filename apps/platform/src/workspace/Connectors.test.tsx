/* A connector opened by a click (D174): its key replaced or erased, a CLI's sign-in ended or changed, and one of
 * the Claude account sent to claude.ai; a picture sent in a message, full screen with its X. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { SentFiles } from './Attachments';
import { CLAUDE_CONNECTORS_PAGE, nameOfFound } from './ConnectorCatalog';
import { ConnectorsSettings } from './Connectors';

const saved = [
  {
    name: 'github',
    kind: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    tokenEnv: 'GITHUB_PERSONAL_ACCESS_TOKEN',
    env: { GITHUB_PERSONAL_ACCESS_TOKEN: '••••••' },
    enabled: true,
  },
];
const found = [
  { name: 'ElevenLabs', source: 'claude-account', target: 'https://api.elevenlabs.io/v1/mcp', state: 'connected' },
  { name: 'Shido App', source: 'claude-account', target: 'https://shido.uk/mcp', state: 'connected' },
  { name: 'plugin:eng:slack', source: 'claude', target: 'https://mcp.slack.com/mcp (HTTP)', state: 'connected' },
];
let calls: { url: string; method: string; body: any }[] = [];
beforeEach(() => {
  calls = [];
  localStorage.setItem('fk-platform-locale', 'en');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const data = url === '/api/connectors' ? saved : url.startsWith('/api/connectors/found?') ? found : {};
      return new Response(JSON.stringify(url === '/api/connectors/found' ? found : data), {
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const show = (node: React.ReactNode) => render(<Providers client={newQueryClient()}>{node}</Providers>);
const open = async (name: RegExp) => {
  show(<ConnectorsSettings />);
  await screen.findByRole('region', { name: 'Your connectors' });
  fireEvent.click((await screen.findAllByRole('button', { name }))[0]!);
  return screen.findByRole('dialog');
};

describe('a connector', () => {
  it('of the platform takes another account’s key, and is disconnected after a confirmation', async () => {
    const dialog = await open(/^GitHub/);
    fireEvent.change(within(dialog).getByLabelText('Use another account'), { target: { value: ' other ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body.env).toEqual({ GITHUB_PERSONAL_ACCESS_TOKEN: 'other' });
    cleanup();

    const again = await open(/^GitHub/);
    fireEvent.click(within(again).getByRole('button', { name: 'Disconnect' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(within(within(again).getByRole('alert')).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.url).toBe('/api/connectors/github'));
  });

  it('of Claude Code is signed out through it', async () => {
    const dialog = await open(/^Slack/);
    expect(within(dialog).getByRole('button', { name: 'Use another account' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/sign-out'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/sign-out'))!.body).toEqual({
      source: 'claude',
      name: 'plugin:eng:slack',
    });
    // then asked again where it stands
    await waitFor(() => expect(calls.some((c) => c.url === '/api/connectors/found?refresh=1')).toBe(true));
  });

  it('of the Claude account is managed on claude.ai, never signed out from here', async () => {
    const dialog = await open(/^ElevenLabs/);
    const link = within(dialog).getByRole('link', { name: /Manage on claude.ai/ });
    expect(link.getAttribute('href')).toBe(CLAUDE_CONNECTORS_PAGE);
    expect(within(dialog).queryByRole('button', { name: 'Disconnect' })).toBeNull();
  });

  it('has its service’s mark, or its initial when it has none', async () => {
    show(<ConnectorsSettings />);
    const row = async (name: RegExp) => (await screen.findByRole('button', { name })).parentElement!;
    expect((await row(/^ElevenLabs/)).querySelector('svg path')).toBeTruthy();
    expect((await row(/^Slack/)).querySelector('img')).toBeTruthy();
    expect((await row(/^Shido App/)).firstElementChild!.textContent).toBe('S');
    expect(nameOfFound({ name: 'plugin:eng:slack' })).toBe('Slack');
  });
});

describe('a picture sent in a message', () => {
  it('opens full screen and closes with its X', async () => {
    show(<SentFiles projectId="p" files={[{ upload: 'a1.png', name: 'hero.png', size: 10 }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open hero.png full screen' }));
    const viewer = await screen.findByRole('dialog');
    fireEvent.click(within(viewer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

/* The back office credentials card (D125): "Reveal credentials" under "Sign in with" opens a scratch card
 * in the project's own colour (read from its site definition), the values are covered until scratched or
 * shown with a button, each can be copied, Escape closes it, and under reduced motion they are simply
 * there. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import type { ProjectSummary } from '@/api';
import { BackOfficeButton, inkOn } from './BackOffice';

const PROJECT = { id: 'p1', name: 'atlas-cafe', health: null } as unknown as ProjectSummary;
const RUN = {
  state: 'running',
  port: 4801,
  url: 'http://localhost:4801',
  admin: { email: 'admin@atlas.test', password: 'pw-123456' },
  log: [],
  mails: [{ at: new Date().toISOString(), to: 'admin@atlas.test', subject: 'Code', code: '482913' }],
  error: null,
  embeddable: true,
};

let asked: string[] = [];
function prefersReduced(on: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: on && query.includes('prefers-reduced-motion: reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })),
  );
}

beforeEach(() => {
  asked = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      asked.push(url);
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url.endsWith('/api/projects/p1/run')) return json(RUN);
      if (url.endsWith('/api/projects/p1/brand')) return json({ primary: '#0f766e' });
      return json({});
    }),
  );
  // happy-dom has no 2D canvas: a context that accepts every call
  const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openCard() {
  localStorage.setItem('fk-platform-locale', 'en');
  render(
    <Providers client={newQueryClient()}>
      <BackOfficeButton project={PROJECT} />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /back office/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Reveal credentials' }));
  return screen.findByRole('dialog', { name: 'Sign in to atlas-cafe’s back office' });
}

describe('the back office credentials card', () => {
  it('opens from "Reveal credentials", in the project’s own colour, with the values covered', async () => {
    prefersReduced(false);
    const dialog = await openCard();
    // the panel no longer lists the values itself
    expect(screen.queryByRole('button', { name: 'Reveal credentials' })).toBeNull();
    const card = dialog.querySelector<HTMLElement>('[data-slot="credentials-card"]')!;
    await waitFor(() => expect(card.style.backgroundColor).toMatch(/#0f766e|rgb\(15, 118, 110\)/));
    expect(asked.some((u) => u.endsWith('/api/projects/p1/brand'))).toBe(true);
    expect(card.style.color).toMatch(/#ffffff|rgb\(255, 255, 255\)/);
    expect(dialog.querySelector('[data-slot="scratch-card-cover"]')).not.toBeNull();
    // covered: hidden from assistive technology, and not reachable
    expect(within(dialog).queryByRole('button', { name: 'Copy: Password' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Show without scratching' })).toBeTruthy();
  });

  it('shows the values without scratching from its button, focuses the first, and copies each', async () => {
    prefersReduced(false);
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const dialog = await openCard();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show without scratching' }));
    const email = await within(dialog).findByRole('button', { name: 'Copy: E-mail' });
    await waitFor(() => expect(document.activeElement).toBe(email));
    expect(within(dialog).queryByRole('button', { name: 'Show without scratching' })).toBeNull();
    fireEvent.click(email);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy: Password' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy: Code' }));
    expect(writeText.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['admin@atlas.test', 'pw-123456', '482913']);
  });

  it('under reduced motion shows the values at once, with no cover', async () => {
    prefersReduced(true);
    const dialog = await openCard();
    expect(dialog.querySelector('[data-slot="scratch-card-cover"]')).toBeNull();
    expect(await within(dialog).findByText('admin@atlas.test')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Copy: Code' })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Show without scratching' })).toBeNull();
  });

  it('closes with Escape and with its close button', async () => {
    prefersReduced(false);
    let dialog = await openCard();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /back office/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reveal credentials' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('inkOn', () => {
  it('picks white on dark colours and near-black on light ones', () => {
    expect(inkOn('#0f766e')).toBe('#ffffff');
    expect(inkOn('#b4532a')).toBe('#ffffff');
    expect(inkOn('#fde047')).toBe('#171717');
    expect(inkOn('#fff')).toBe('#171717');
  });
});

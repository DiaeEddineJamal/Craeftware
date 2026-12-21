/* The back office credentials (D125): "Reveal credentials" under "Sign in with" opens Rare UI’s Scratch Card for
 * the e-mail, the password and the code, in the project’s own colour (read from its site definition); each is
 * covered until scratched or revealed, each can be copied, Escape closes it, and under reduced motion the
 * values are simply there. */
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
let brandColour = '#0f766e';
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
  brandColour = '#0f766e';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      asked.push(url);
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url.endsWith('/api/projects/p1/run')) return json(RUN);
      if (url.endsWith('/api/projects/p1/brand')) return json({ primary: brandColour });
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
  it('opens from "Reveal credentials": Rare UI’s card for each value, in the project’s colour, covered', async () => {
    prefersReduced(false);
    const dialog = await openCard();
    // the panel no longer lists the values itself
    expect(screen.queryByRole('button', { name: 'Reveal credentials' })).toBeNull();
    const cards = [...dialog.querySelectorAll<HTMLElement>('[data-slot="scratch-card"]')];
    expect(cards).toHaveLength(3);
    await waitFor(() =>
      cards.forEach((c) => expect(c.firstElementChild!.getAttribute('style')).toContain('--metal: #0f766e')),
    );
    expect(asked.some((u) => u.endsWith('/api/projects/p1/brand'))).toBe(true);
    // the project's name on each card, beside FrescoKit's mark
    expect(within(dialog).getAllByText('atlas-cafe')).toHaveLength(3);
    // covered: each strip is there to scratch, and nothing is marked revealed
    for (const label of ['E-mail', 'Password', 'Code'])
      expect(within(dialog).getByRole('button', { name: `Reveal: ${label}` })).toBeTruthy();
    expect(cards.some((c) => c.dataset.revealed)).toBe(false);
    expect(within(dialog).getByText('Scratch to see the password')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Show without scratching' })).toBeTruthy();
  });

  it('reveals one card from its strip with the keyboard, all of them from the button, and copies each', async () => {
    prefersReduced(false);
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const dialog = await openCard();
    // a click with no pointer press is the keyboard's: that card alone opens
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reveal: Password' }));
    const cards = () => [...dialog.querySelectorAll<HTMLElement>('[data-slot="scratch-card"]')];
    await waitFor(() => expect(cards().map((c) => !!c.dataset.revealed)).toEqual([false, true, false]));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show without scratching' }));
    await waitFor(() => expect(cards().every((c) => c.dataset.revealed)).toBe(true));
    expect(within(dialog).queryByRole('button', { name: 'Show without scratching' })).toBeNull();
    // shown at once, nothing left to scratch, and the button's focus goes to the first copy button (D128)
    expect(within(dialog).queryByRole('button', { name: /^Reveal: / })).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Copy: E-mail' })),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy: E-mail' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy: Password' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy: Code' }));
    await waitFor(() =>
      expect(writeText.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['admin@atlas.test', 'pw-123456', '482913']),
    );
  });

  it('writes its own text in the ink that reads on the project’s colour: near-black on a light one (D128)', async () => {
    prefersReduced(false);
    brandColour = '#fde047';
    const dialog = await openCard();
    const card = dialog.querySelector<HTMLElement>('[data-slot="scratch-card"]')!;
    await waitFor(() => expect(card.firstElementChild!.getAttribute('style')).toContain('--metal: #fde047'));
    const text = within(card).getByText('Scratch to see the e-mail').closest<HTMLElement>('[style*="color"]')!;
    expect(text.style.color).toMatch(/#171717|rgb\(23, 23, 23\)/);
  });

  it('under reduced motion shows the values at once, with nothing to scratch', async () => {
    prefersReduced(true);
    const dialog = await openCard();
    expect(await within(dialog).findByText('admin@atlas.test')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Reveal: E-mail' })).toBeNull();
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

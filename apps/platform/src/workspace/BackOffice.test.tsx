/* The back office credentials (D125): "Reveal credentials" under "Sign in with" opens one Rare UI Scratch Card for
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
  it('opens from "Reveal credentials": one Rare UI card for all three, in the project’s colour, covered', async () => {
    prefersReduced(false);
    const dialog = await openCard();
    // the panel no longer lists the values itself
    const cards = [...dialog.querySelectorAll<HTMLElement>('[data-slot="scratch-card"]')];
    expect(cards).toHaveLength(1);
    // the only Reveal credentials left is the card's own strip
    expect(screen.getAllByRole('button', { name: 'Reveal credentials' }).every((b) => cards[0]!.contains(b))).toBe(
      true,
    );
    const card = cards[0]!;
    await waitFor(() => expect(card.firstElementChild!.getAttribute('style')).toContain('--metal: #0f766e'));
    expect(asked.some((u) => u.endsWith('/api/projects/p1/brand'))).toBe(true);
    // the project's name beside Craeftware's mark, the one strip to scratch, nothing revealed yet
    expect(within(card).getByText('atlas-cafe')).toBeTruthy();
    expect(within(card).getByText('Scratch to see your sign-in')).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Reveal credentials' })).toBeTruthy();
    expect(card.dataset.revealed).toBeUndefined();
    // the three values wait on the strip, one under the other
    expect([...card.querySelectorAll('[data-value]')].map((x) => x.textContent)).toEqual([
      'admin@atlas.test',
      'pw-123456',
      '482913',
    ]);
    expect(within(dialog).getByRole('button', { name: 'Show without scratching' })).toBeTruthy();
  });

  it('once shown, its strip moves from the e-mail to the password to the code, and copies the one shown', async () => {
    prefersReduced(false);
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const dialog = await openCard();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show without scratching' }));
    const card = dialog.querySelector<HTMLElement>('[data-slot="scratch-card"]')!;
    await waitFor(() => expect(card.dataset.revealed).toBe('true'));
    expect(within(dialog).queryByRole('button', { name: 'Show without scratching' })).toBeNull();
    // nothing left to scratch, and the focus goes to the strip, which the arrows move (D128)
    expect(within(card).queryByRole('button', { name: 'Reveal credentials' })).toBeNull();
    const strip = within(card).getByRole('group', { name: 'Sign-in details: scroll for the next one' });
    await waitFor(() => expect(document.activeElement).toBe(strip));
    // the label names the value shown and its place
    expect(within(card).getByText('E-mail')).toBeTruthy();
    expect(within(card).getByText('1/3')).toBeTruthy();
    strip.scrollTo = vi.fn();
    fireEvent.keyDown(strip, { key: 'ArrowDown' });
    expect(within(card).getByText('Password')).toBeTruthy();
    expect(within(card).getByText('2/3')).toBeTruthy();
    fireEvent.keyDown(strip, { key: 'ArrowDown' });
    expect(within(card).getByText('3/3')).toBeTruthy();
    fireEvent.keyDown(strip, { key: 'ArrowDown' });
    expect(within(card).getByText('3/3')).toBeTruthy();
    fireEvent.keyDown(strip, { key: 'Home' });
    expect(within(card).getByText('1/3')).toBeTruthy();
    // each value has Rare UI's copy button, named for it
    fireEvent.click(within(card).getByRole('button', { name: 'Copy: E-mail' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Copy: Password' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Copy: Code' }));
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
    const text = within(card).getByText('Scratch to see your sign-in').closest<HTMLElement>('[style*="color"]')!;
    expect(text.style.color).toMatch(/#171717|rgb\(23, 23, 23\)/);
  });

  it('under reduced motion shows the values at once, with nothing to scratch', async () => {
    prefersReduced(true);
    const dialog = await openCard();
    expect(await within(dialog).findByText('admin@atlas.test')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Reveal credentials' })).toBeNull();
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

/* Rare UI's Scratch Card and Grid Reveal, as copied (D123, D125): the props Craeftware relies on. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'motion/react';
import ScratchCard from './scratch-card';
import { GridReveal } from './grid-reveal';

// happy-dom cancels motion's animations: skip them, as the platform's tests do
MotionGlobalConfig.skipAnimations = true;

// motion reads the reduced-motion setting once per page; the grid's own hook is steered here instead
const motionPrefs = vi.hoisted(() => ({ reduce: false }));
vi.mock('motion/react', async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  useReducedMotion: () => motionPrefs.reduce,
}));

function prefersReduced(on: boolean) {
  motionPrefs.reduce = on;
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
  prefersReduced(false);
  // happy-dom has no 2D canvas: a context that accepts every call
  const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Rare UI's Scratch Card", () => {
  const card = (props: Partial<Parameters<typeof ScratchCard>[0]> = {}) =>
    render(
      <ScratchCard
        brand="Atlas"
        color="#0f766e"
        label="Scratch to see the code"
        revealedLabel="Code"
        copyValue="482913"
        copyLabel="Copy: Code"
        copiedLabel="Copied"
        revealLabel="Reveal: Code"
        {...props}
      >
        482913
      </ScratchCard>,
    );

  it('is metal in the colour given, the strip named from the catalogue, covered at first', () => {
    const { container } = card();
    const root = container.querySelector<HTMLElement>('[data-slot="scratch-card"]')!;
    expect(root.firstElementChild!.getAttribute('style')).toContain('--metal: #0f766e');
    expect(root.dataset.revealed).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Reveal: Code' })).toBeTruthy();
    expect(screen.getByText('Atlas')).toBeTruthy();
  });

  it('opens from the keyboard (a click with no pointer press) at once: no sweep or fade (D128)', () => {
    vi.useFakeTimers();
    const onReveal = vi.fn();
    const { container } = card({ onReveal });
    fireEvent.click(screen.getByRole('button', { name: 'Reveal: Code' }));
    expect(onReveal).toHaveBeenCalledOnce();
    const root = container.querySelector<HTMLElement>('[data-slot="scratch-card"]')!;
    expect(root.dataset.revealed).toBe('true');
    // the strip is gone straight away, and nothing on the card transitions
    expect(screen.queryByRole('button', { name: 'Reveal: Code' })).toBeNull();
    expect(root.className).toContain('[&_*]:transition-none');
    expect(screen.getByRole('button', { name: 'Copy: Code' })).toBeTruthy();
  });

  it('opens once scratched past its threshold, not before, and then plays Rare UI’s fade (D128)', () => {
    vi.useFakeTimers();
    // what is left of the latex, read back from the canvas: all of it, then a third
    let alpha = 255;
    const ctx = new Proxy(
      {},
      {
        get: (_t, k) =>
          k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(64 * 16 * 4).fill(alpha) }) : () => undefined,
        set: () => true,
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const onReveal = vi.fn();
    const { container } = card({ onReveal });
    const strip = screen.getByRole('button', { name: 'Reveal: Code' });
    strip.setPointerCapture = () => {};
    const rub = () => {
      fireEvent.pointerDown(strip, { isPrimary: true, button: 0, pointerId: 1, pointerType: 'mouse' });
      for (let x = 0; x < 12; x++)
        fireEvent.pointerMove(strip, { isPrimary: true, pointerId: 1, pointerType: 'mouse', clientX: x * 20 });
      fireEvent.pointerUp(strip, { isPrimary: true, pointerId: 1, pointerType: 'mouse' });
    };
    rub();
    expect(onReveal).not.toHaveBeenCalled();
    alpha = 80;
    rub();
    expect(onReveal).toHaveBeenCalledOnce();
    const root = container.querySelector<HTMLElement>('[data-slot="scratch-card"]')!;
    expect(root.dataset.revealed).toBe('true');
    // a scratch keeps Rare UI's motion: the strip fades before it goes
    expect(root.className).not.toContain('transition-none');
    expect(screen.getByRole('button', { name: 'Reveal: Code' }).className).toContain('duration-[400ms]');
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole('button', { name: 'Reveal: Code' })).toBeNull();
  });

  it('copies its value', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    card({ revealed: true });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy: Code' })));
    expect(writeText).toHaveBeenCalledWith('482913');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
  });
});

describe("Rare UI's Grid Reveal", () => {
  it('waits with its caption and the given ratio while there is no picture yet', () => {
    const { container } = render(<GridReveal src={null} aspect={4 / 3} caption="Creating image" />);
    const frame = container.querySelector<HTMLElement>('[data-slot="grid-reveal"]')!;
    expect(frame.style.aspectRatio).toMatch(/1\.33/);
    expect(screen.getByText('Creating image')).toBeTruthy();
    // no alt: the canvas is decoration
    expect(container.querySelector('canvas')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('names the picture when given an alt, and the caption keeps to the start edge', () => {
    const { container } = render(<GridReveal src={null} alt="A cinematic city" caption="Creating image" />);
    expect(screen.getByRole('img', { name: 'A cinematic city' })).toBeTruthy();
    expect(container.querySelector('.start-3')).not.toBeNull();
    expect(container.querySelector('.left-3')).toBeNull();
  });

  // a picture that loads (or fails) on the next tick, as the browser's would
  function fakeImages() {
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 400;
      naturalHeight = 300;
      crossOrigin = '';
      decoding = '';
      set src(url: string) {
        setTimeout(() => (url.includes('broken') ? this.onerror?.() : this.onload?.()), 0);
      }
    }
    vi.stubGlobal('Image', FakeImage);
  }

  it('under reduced motion, settles on the picture and says so once it has loaded (D128)', async () => {
    prefersReduced(true);
    fakeImages();
    const onRevealComplete = vi.fn();
    // no caption: its motion fade is not what is checked here, and happy-dom trips over it
    render(<GridReveal src="/hero.png" aspect={4 / 3} onRevealComplete={onRevealComplete} />);
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(onRevealComplete).toHaveBeenCalledOnce();
  });

  it('reports a picture that cannot load (D128)', async () => {
    fakeImages();
    const onError = vi.fn();
    const onRevealComplete = vi.fn();
    render(<GridReveal src="/broken.png" onError={onError} onRevealComplete={onRevealComplete} />);
    // the fake image fails on a timer: wait for it rather than a fixed 20 ms, which a busy run can outlast
    await waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onRevealComplete).not.toHaveBeenCalled();
  });
});

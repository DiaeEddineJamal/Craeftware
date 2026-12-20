/* The scratch card (D125): its content stays inert and hidden until revealed, scratching past the
 * threshold reveals it with a fade, the caller can reveal it at once, and under prefers-reduced-motion
 * there is no cover at all. */
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScratchCard } from './scratch-card';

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

// happy-dom has no 2D canvas: a context that accepts every call; getImageData says how much is clear
function fakeCanvas(clearShare: number) {
  const pixels = new Uint8ClampedArray(64 * 100).map((_, i) => (i % 4 === 3 && i / 64 >= clearShare * 100 ? 255 : 0));
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, key) => (key === 'getImageData' ? () => ({ data: pixels }) : () => {}),
    set: () => true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const cover = (root: HTMLElement) => root.querySelector<HTMLCanvasElement>('[data-slot="scratch-card-cover"]');

describe('ScratchCard', () => {
  it('keeps its content inert and hidden until it is scratched past the threshold, then fades the cover', () => {
    prefersReduced(false);
    fakeCanvas(0.9);
    const onReveal = vi.fn();
    const { container, getByText, rerender } = render(
      <ScratchCard cover="#0f766e" label="Scratch" revealed={false} onReveal={onReveal}>
        <p>secret</p>
      </ScratchCard>,
    );
    const content = getByText('secret').parentElement!;
    expect(content.hasAttribute('inert')).toBe(true);
    expect(content.getAttribute('aria-hidden')).toBe('true');
    const c = cover(container)!;
    fireEvent.pointerDown(c, { clientX: 10, clientY: 10, buttons: 1 });
    for (let i = 0; i < 6; i++) fireEvent.pointerMove(c, { clientX: 10 + i * 20, clientY: 20, buttons: 1 });
    expect(onReveal).toHaveBeenCalled();
    rerender(
      <ScratchCard cover="#0f766e" label="Scratch" revealed onReveal={onReveal}>
        <p>secret</p>
      </ScratchCard>,
    );
    expect(content.hasAttribute('inert')).toBe(false);
    expect(content.hasAttribute('aria-hidden')).toBe(false);
    // scratched: the rest fades, within 300 ms
    expect(c.className).toContain('opacity-0');
    expect(c.className).toContain('transition-opacity');
    expect(parseInt(c.style.transitionDuration)).toBeLessThan(300);
  });

  it('does not reveal while too little is scratched', () => {
    prefersReduced(false);
    fakeCanvas(0.1);
    const onReveal = vi.fn();
    const { container } = render(
      <ScratchCard cover="#0f766e" label="Scratch" revealed={false} onReveal={onReveal}>
        <p>secret</p>
      </ScratchCard>,
    );
    const c = cover(container)!;
    fireEvent.pointerDown(c, { clientX: 10, clientY: 10, buttons: 1 });
    for (let i = 0; i < 12; i++) fireEvent.pointerMove(c, { clientX: 10 + i, clientY: 20, buttons: 1 });
    expect(onReveal).not.toHaveBeenCalled();
  });

  it('when revealed by the caller (a button), the cover goes at once, without a fade', () => {
    prefersReduced(false);
    fakeCanvas(0);
    const { container } = render(
      <ScratchCard cover="#0f766e" label="Scratch" revealed onReveal={() => {}}>
        <p>secret</p>
      </ScratchCard>,
    );
    expect(cover(container)!.className).toContain('hidden');
    expect(cover(container)!.className).not.toContain('transition-opacity');
  });

  it('under prefers-reduced-motion there is no cover, and it reveals on mount', () => {
    prefersReduced(true);
    const onReveal = vi.fn();
    const { container } = render(
      <ScratchCard cover="#0f766e" label="Scratch" revealed={false} onReveal={onReveal}>
        <p>secret</p>
      </ScratchCard>,
    );
    expect(cover(container)).toBeNull();
    expect(onReveal).toHaveBeenCalledTimes(1);
  });
});

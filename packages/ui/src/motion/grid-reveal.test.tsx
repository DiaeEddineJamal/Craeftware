/* The grid reveal (D123): tiles cover the frame while an image is made, step away within 300 ms, and
 * neither roll nor step away under prefers-reduced-motion. */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GRID_REVEAL_SPREAD_MS, GRID_REVEAL_TILE_MS, GridReveal } from './grid-reveal';

function prefersReduced(on: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: on && query.includes('prefers-reduced-motion: reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tiles = (root: HTMLElement) => root.querySelectorAll<HTMLElement>('[data-slot="grid-reveal-tile"]');

describe('GridReveal', () => {
  it('covers the frame with rolling tiles, then steps them away within 300 ms', () => {
    prefersReduced(false);
    const { container, rerender } = render(
      <GridReveal revealed={false} columns={4} rows={3} label="Generating image">
        <img alt="made" />
      </GridReveal>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('role')).toBe('img');
    expect(root.getAttribute('aria-label')).toBe('Generating image');
    expect(root.getAttribute('aria-busy')).toBe('true');
    expect(tiles(root)).toHaveLength(12);
    expect(root.querySelectorAll('.fk-grid-tile')).toHaveLength(12);

    rerender(
      <GridReveal revealed columns={4} rows={3} label="Generating image">
        <img alt="made" />
      </GridReveal>,
    );
    expect(root.dataset.state).toBe('revealed');
    expect(root.hasAttribute('role')).toBe(false);
    const all = [...tiles(root)];
    expect(all.every((x) => x.style.opacity === '0')).toBe(true);
    const ends = all.map((x) => parseInt(x.style.transitionDelay) + parseInt(x.style.transitionDuration));
    expect(Math.max(...ends)).toBe(GRID_REVEAL_SPREAD_MS + GRID_REVEAL_TILE_MS);
    expect(Math.max(...ends)).toBeLessThan(300);
    expect(root.querySelectorAll('.fk-grid-tile')).toHaveLength(0);
  });

  it('under reduced motion: still tiles, and nothing left once the image is there', () => {
    prefersReduced(true);
    const { container, rerender } = render(<GridReveal revealed={false} columns={4} rows={3} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.dataset.motion).toBe('reduced');
    expect(tiles(root)).toHaveLength(12);
    expect(root.querySelectorAll('.fk-grid-tile')).toHaveLength(0);
    rerender(<GridReveal revealed columns={4} rows={3} />);
    expect(tiles(root)).toHaveLength(0);
  });
});

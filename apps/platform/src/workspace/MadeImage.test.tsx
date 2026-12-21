/* A picture an AI made (D123, review fixes D128): Rare UI's Grid Reveal plays only for a turn this page
 * watched at work, once per page; any other picture is simply shown, a button that opens the viewer. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/i18n/i18n';
import { MadeImage, watchTurn } from './AiHelper';

// the highlighter stays loading (happy-dom cannot read shiki's inlined wasm)
vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
MotionGlobalConfig.skipAnimations = true;
// happy-dom's Web Animations end after the test has unmounted motion's caption: motion animates in JS instead
delete (Element.prototype as { animate?: unknown }).animate;
// motion reads the reduced-motion setting once per page; the grid's hook is steered here instead
const motionPrefs = vi.hoisted(() => ({ reduce: true }));
vi.mock('motion/react', async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  useReducedMotion: () => motionPrefs.reduce,
}));

beforeEach(() => {
  const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 900;
    naturalHeight = 1600;
    crossOrigin = '';
    decoding = '';
    set src(url: string) {
      setTimeout(() => (url.includes('broken') ? this.onerror?.() : this.onload?.()), 0);
    }
  }
  vi.stubGlobal('Image', FakeImage);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (props: { src: string; turnId: string; onOpen?: () => void }) =>
  render(
    <I18nProvider>
      <MadeImage name="hero.png" onOpen={props.onOpen ?? (() => {})} {...props} />
    </I18nProvider>,
  );
const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));

describe('a picture the AI made', () => {
  it('from a turn this page did not watch: shown at once, and a click opens it', () => {
    const onOpen = vi.fn();
    const { container } = show({ src: '/old.png', turnId: 'old-turn', onOpen });
    expect(container.querySelector('[data-slot="grid-reveal"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open hero.png full screen' }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('from a turn watched here: the grid at the picture’s own ratio, then the picture, and only once', async () => {
    watchTurn('new-turn');
    const { container, unmount } = show({ src: '/new.png', turnId: 'new-turn' });
    expect(container.querySelector('[data-slot="grid-reveal"]')).not.toBeNull();
    await settle();
    await settle();
    // reduced motion: the grid settles at once and hands over to the picture
    expect(container.querySelector('[data-slot="grid-reveal"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open hero.png full screen' })).toBeTruthy();
    unmount();
    // back to the conversation: no replay
    const again = show({ src: '/new.png', turnId: 'new-turn' });
    expect(again.container.querySelector('[data-slot="grid-reveal"]')).toBeNull();
  });

  it('that cannot load: no grid left waiting', async () => {
    watchTurn('broken-turn');
    const { container } = show({ src: '/broken.png', turnId: 'broken-turn' });
    await settle();
    expect(container.querySelector('[data-slot="grid-reveal"]')).toBeNull();
  });
});

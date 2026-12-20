/* beUI's Message Scroller (D122): the thread's scroll area, its live log, and the way back to the end. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageScroller } from './message-scroller';

// happy-dom cancels motion's animations: skip them, as the platform's tests do
MotionGlobalConfig.skipAnimations = true;

afterEach(cleanup);

/** Gives the viewport a size happy-dom does not lay out: 1000px of content in a 400px window. */
function sized(viewport: HTMLElement, scrollTop: number) {
  Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 1000 });
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 400 });
  viewport.scrollTop = scrollTop;
}

describe('the thread’s scroll area', () => {
  it('is a named region holding a live log, with the texts it is given', () => {
    render(
      <MessageScroller label="The conversation" busy labels={{ jumpToLatest: 'Jump to latest' }}>
        <p>Hello</p>
      </MessageScroller>,
    );
    const region = screen.getByRole('region', { name: 'The conversation' });
    const log = screen.getByRole('log');
    expect(region.contains(log)).toBe(true);
    expect(log.getAttribute('aria-busy')).toBe('true');
    expect(log.textContent).toBe('Hello');
  });

  it('offers a way back to the end once the reader scrolls up, and takes them there', async () => {
    render(
      <MessageScroller label="The conversation" labels={{ jumpToLatest: 'Back to the end' }} smooth={false}>
        <p>Hello</p>
      </MessageScroller>,
    );
    const viewport = screen.getByRole('region', { name: 'The conversation' });
    // let the first scroll to the end settle
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(screen.queryByRole('button', { name: 'Back to the end' })).toBeNull();

    sized(viewport, 100);
    fireEvent.wheel(viewport);
    fireEvent.scroll(viewport);
    const jump = await screen.findByRole('button', { name: 'Back to the end' });

    const scrollTo = vi.fn();
    viewport.scrollTo = scrollTo as never;
    fireEvent.click(jump);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: 'auto' });
  });

  it('does not offer it while the reader is near the end', async () => {
    render(
      <MessageScroller label="The conversation" labels={{ jumpToLatest: 'Back to the end' }}>
        <p>Hello</p>
      </MessageScroller>,
    );
    const viewport = screen.getByRole('region', { name: 'The conversation' });
    await act(() => new Promise((r) => setTimeout(r, 30)));
    sized(viewport, 580); // 20px from the end: still following
    fireEvent.scroll(viewport);
    expect(screen.queryByRole('button', { name: 'Back to the end' })).toBeNull();
  });
});

/* beUI's Message Scroller (D122): the thread's scroll area, its live log, the way back to the end, and its navigation rail. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

/** A transcript as beUI's Message rows mark it: data-slot="message" and data-from for the sender. */
function Thread() {
  return (
    <>
      <p data-slot="message" data-from="user">
        Make the hero bigger
      </p>
      <div data-slot="message" data-from="assistant">
        <span>Edit src/hero.tsx</span>
        <div data-slot="message-content">The hero now fills the first screen.</div>
      </div>
      <p data-slot="message" data-from="user">
        And the footer?
      </p>
    </>
  );
}

const railLabels = {
  navigationLabel: 'Messages',
  goToUser: 'Your message {index} of {total}',
  goToAssistant: 'Reply {index} of {total}',
};

/** Renders the rail over a transcript taller than its window, and lets the rail's first sync run. */
async function renderRail(dir?: 'rtl') {
  const view = render(
    <div dir={dir}>
      <MessageScroller label="The conversation" navigation="rail" smooth={false} labels={railLabels}>
        <Thread />
      </MessageScroller>
    </div>,
  );
  sized(screen.getByRole('region', { name: 'The conversation' }), 600);
  await act(() => new Promise((r) => setTimeout(r, 40)));
  return view;
}

describe('the thread’s navigation rail (beUI’s Preview Rail)', () => {
  it('lists each message by its sender, in order', async () => {
    await renderRail();
    const rail = screen.getByRole('navigation', { name: 'Messages' });
    const ticks = Array.from(rail.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'));
    expect(ticks).toEqual(['Your message 1 of 3', 'Reply 2 of 3', 'Your message 3 of 3']);
    // the reader is at the end: the last message is the current one
    expect(screen.getByRole('button', { name: 'Your message 3 of 3' }).getAttribute('aria-current')).toBe('location');
  });

  it('shows no rail while the transcript fits its window', async () => {
    render(
      <MessageScroller label="The conversation" navigation="rail" labels={railLabels}>
        <Thread />
      </MessageScroller>,
    );
    await act(() => new Promise((r) => setTimeout(r, 40)));
    expect(screen.getByRole('navigation', { name: 'Messages' }).querySelectorAll('button')).toHaveLength(0);
  });

  it('previews a message with the reply under it when its tick is hovered', async () => {
    await renderRail();
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Your message 1 of 3' }), { pointerType: 'mouse' });
    const card = await waitFor(() => {
      const c = document.querySelector('[data-slot="preview-rail-card"]');
      if (!c) throw new Error('no card yet');
      return c;
    });
    expect(card.querySelector('[data-slot="preview-rail-title"]')?.textContent).toBe('Make the hero bigger');
    // the reply's own text, not its tool lines
    expect(card.querySelector('[data-slot="preview-rail-description"]')?.textContent).toBe(
      'The hero now fills the first screen.',
    );
  });

  it('jumps to a message clicked, or activated from the keyboard, and stops following the end', async () => {
    const onFollowChange = vi.fn();
    render(
      <MessageScroller
        label="The conversation"
        navigation="rail"
        smooth={false}
        labels={railLabels}
        onFollowChange={onFollowChange}
      >
        <Thread />
      </MessageScroller>,
    );
    const viewport = screen.getByRole('region', { name: 'The conversation' });
    sized(viewport, 600);
    await act(() => new Promise((r) => setTimeout(r, 40)));
    const scrollTo = vi.fn();
    viewport.scrollTo = scrollTo as never;
    // where things are: the window at the top of the page, the first message 50px down it, 100px tall
    sized(viewport, 600);
    viewport.getBoundingClientRect = () => ({ top: 0, height: 400 }) as DOMRect;
    const firstMessage = document.querySelector<HTMLElement>('[data-from="user"]')!;
    firstMessage.getBoundingClientRect = () => ({ top: 50, height: 100 }) as DOMRect;

    const first = screen.getByRole('button', { name: 'Your message 1 of 3' });
    fireEvent.pointerDown(first, { pointerType: 'mouse' });
    fireEvent.click(first);
    // the message's centre is brought to the window's centre: 600 + 50 - (400 - 100) / 2
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 500, behavior: 'auto' });
    expect(first.getAttribute('aria-current')).toBe('location');
    expect(onFollowChange).toHaveBeenLastCalledWith(false);

    // a native button: Enter or Space ends in a click with no pointer behind it
    const reply = screen.getByRole('button', { name: 'Reply 2 of 3' });
    expect(reply.tagName).toBe('BUTTON');
    expect(reply.tabIndex).toBe(0);
    reply.focus();
    fireEvent.keyDown(reply, { key: 'Enter' });
    fireEvent.click(reply);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(reply.getAttribute('aria-current')).toBe('location');

    // the last message takes the reader back to the live end
    fireEvent.click(screen.getByRole('button', { name: 'Your message 3 of 3' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000, behavior: 'auto' });
    expect(onFollowChange).toHaveBeenLastCalledWith(true);
  });

  it('sits on the inline end and mirrors in Arabic: logical sides only', async () => {
    await renderRail('rtl');
    const rail = screen.getByRole('navigation', { name: 'Messages' });
    const viewport = screen.getByRole('region', { name: 'The conversation' });
    expect(rail.className).toMatch(/(^|\s)end-1(\s|$)/);
    // ticks grow from the inline end, so from the left in Arabic
    expect(rail.className).toContain('rtl:[&_[data-slot=preview-rail-tick]]:origin-left');
    // room for the rail on the inline end of the transcript
    expect(viewport.className).toMatch(/(^|\s)pe-10(\s|$)/);
    const physical = /(^|\s|:)-?(ml|mr|pl|pr|left|right)-/;
    for (const el of [rail, viewport, ...Array.from(document.querySelectorAll<HTMLElement>('[class]'))]) {
      expect(el.className).not.toMatch(physical);
    }
  });
});

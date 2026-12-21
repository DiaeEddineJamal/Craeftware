/* beUI's Message and Message Bubble (D131): the rows Message Scroller's rail reads, both sides, the collapsible bubble. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Message,
  MessageAvatar,
  MessageBubble,
  MessageBubbleCollapsible,
  MessageBubbleContent,
  MessageContent,
  MessageGroup,
  MessageTyping,
} from './message';

// happy-dom cancels motion's animations: skip them, as the platform's tests do
MotionGlobalConfig.skipAnimations = true;
// Reduced motion for this file: the typing dots then hold still (their endless bounce outlives happy-dom).
vi.stubGlobal(
  'matchMedia',
  vi.fn((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  })),
);

afterEach(cleanup);

describe('a message row', () => {
  it('is an article marked for the rail, named by its sender from the labels it is given', () => {
    render(
      <MessageGroup>
        <Message from="user" labels={{ user: 'Your message' }}>
          <MessageContent>
            <MessageBubble>
              <MessageBubbleContent>Hello</MessageBubbleContent>
            </MessageBubble>
          </MessageContent>
        </Message>
        <Message from="assistant" labels={{ assistant: 'Reply' }}>
          <MessageAvatar placeholder />
          <MessageContent>Hi there</MessageContent>
        </Message>
      </MessageGroup>,
    );
    const user = screen.getByRole('article', { name: 'Your message' });
    const reply = screen.getByRole('article', { name: 'Reply' });
    expect(user.dataset.slot).toBe('message');
    expect(user.dataset.from).toBe('user');
    expect(reply.dataset.from).toBe('assistant');
    // Message Scroller previews a message from its content slot
    expect(reply.querySelector('[data-slot="message-content"]')?.textContent).toBe('Hi there');
    expect(reply.querySelector('[data-slot="message-avatar"]')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('puts the person on the inline end and the AI on the start, growing from the speaker’s corner in both directions', () => {
    render(
      <div dir="rtl">
        <Message from="user" aria-label="mine">
          <MessageBubble>
            <MessageBubbleContent>Bonjour</MessageBubbleContent>
          </MessageBubble>
        </Message>
        <Message from="assistant" aria-label="theirs">
          <MessageBubble>
            <MessageBubbleContent>Salut</MessageBubbleContent>
          </MessageBubble>
        </Message>
      </div>,
    );
    const user = screen.getByRole('article', { name: 'mine' });
    const reply = screen.getByRole('article', { name: 'theirs' });
    expect(user.className).toContain('flex-row-reverse');
    expect(user.className).toContain('origin-bottom-right');
    expect(user.className).toContain('rtl:origin-bottom-left');
    expect(reply.className).toContain('rtl:origin-bottom-right');
    // the bubble follows its message's side without being told
    expect(user.querySelector('[data-slot="message-bubble"]')?.getAttribute('data-align')).toBe('end');
    expect(reply.querySelector('[data-slot="message-bubble"]')?.getAttribute('data-align')).toBe('start');
    // the corner by the speaker is tighter, on the logical side
    expect(user.querySelector('[data-slot="message-bubble-content"]')?.className).toContain('rounded-ee-md');
    expect(reply.querySelector('[data-slot="message-bubble-content"]')?.className).toContain('rounded-es-md');
  });

  it('uses only logical classes', () => {
    const { container } = render(
      <Message from="assistant">
        <MessageBubble variant="outline">
          <MessageBubbleContent render={<button type="button" />}>
            <ul>
              <li>one</li>
            </ul>
          </MessageBubbleContent>
        </MessageBubble>
      </Message>,
    );
    const classes = [...container.querySelectorAll('[class]')].map((el) => el.getAttribute('class')).join(' ');
    expect(classes).not.toMatch(/(^|\s|:)-?(ml|mr|pl|pr|left|right|text-left|text-right)-/);
    expect(classes).toContain('[&_ul]:ps-5');
    // a bubble rendered as a button keeps the bubble's look and stays a real button
    const button = screen.getByRole('button');
    expect(button.dataset.slot).toBe('message-bubble-content');
    expect(button.className).toContain('text-start');
  });

  it('says it is responding to a screen reader, its dots still under reduced motion', () => {
    render(<MessageTyping label="L’IA répond" />);
    expect(screen.getByText('L’IA répond').className).toContain('sr-only');
  });
});

describe('a long bubble', () => {
  it('folds to a few lines and opens and closes from its button, with the texts it is given', () => {
    render(
      <MessageBubble labels={{ showMore: 'Voir plus', showLess: 'Voir moins' }}>
        <MessageBubbleContent>
          <MessageBubbleCollapsible collapsedLines={3}>A long text</MessageBubbleCollapsible>
        </MessageBubbleContent>
      </MessageBubble>,
    );
    const more = screen.getByRole('button', { name: 'Voir plus' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    const text = document.getElementById(more.getAttribute('aria-controls')!)!;
    expect(text.className).toContain('line-clamp-3');

    fireEvent.click(more);
    const less = screen.getByRole('button', { name: 'Voir moins' });
    expect(less.getAttribute('aria-expanded')).toBe('true');
    expect(text.className).not.toContain('line-clamp-3');
  });
});

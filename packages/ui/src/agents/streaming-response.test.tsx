/* beUI's Streaming Response (D131): the live reply, its actions once it ends, the rating and its sources. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StreamingResponse } from './streaming-response';

// happy-dom cancels motion's animations: skip them, as the platform's tests do
MotionGlobalConfig.skipAnimations = true;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const labels = {
  copy: 'Copier',
  copied: 'Copié',
  retry: 'Réessayer',
  helpful: 'Utile',
  notHelpful: 'Pas utile',
  source: '{count} source',
  sources: '{count} sources',
};
const sources = [
  { id: 'a', title: 'MDN', domain: 'developer.mozilla.org', url: 'https://developer.mozilla.org/' },
  { id: 'b', title: 'Spec', domain: 'w3.org' },
];

describe('a reply', () => {
  it('announces itself while it streams and shows no actions yet', () => {
    const { container } = render(
      <StreamingResponse status="streaming" copyText="Hi" labels={labels}>
        Hi
      </StreamingResponse>,
    );
    expect(container.firstElementChild?.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Hi').getAttribute('aria-live')).toBe('polite');
    expect(screen.queryByRole('button', { name: 'Copier' })).toBeNull();
  });

  it('stays quiet for a screen reader when the thread already announces it', () => {
    render(
      <StreamingResponse announce={false} labels={labels}>
        Hi
      </StreamingResponse>,
    );
    expect(screen.getByText('Hi').getAttribute('aria-live')).toBe('off');
  });

  it('once complete, copies its text and says so, retries, and rates with a toggle', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const onRetry = vi.fn();
    const onFeedbackChange = vi.fn();
    render(
      <StreamingResponse
        status="complete"
        copyText="The answer"
        onRetry={onRetry}
        onFeedbackChange={onFeedbackChange}
        labels={labels}
      >
        The answer
      </StreamingResponse>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copier' }));
    expect(writeText).toHaveBeenCalledWith('The answer');
    await screen.findByRole('button', { name: 'Copié' });

    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(onRetry).toHaveBeenCalledOnce();

    const up = screen.getByRole('button', { name: 'Utile' });
    fireEvent.click(up);
    expect(up.getAttribute('aria-pressed')).toBe('true');
    expect(onFeedbackChange).toHaveBeenLastCalledWith('up');
    fireEvent.click(up);
    expect(up.getAttribute('aria-pressed')).toBe('false');
    expect(onFeedbackChange).toHaveBeenLastCalledWith(null);
  });

  it('lists its sources behind a count that opens them', async () => {
    render(
      <StreamingResponse status="complete" sources={sources} labels={labels}>
        Answer
      </StreamingResponse>,
    );
    const toggle = screen.getByRole('button', { name: /2 sources/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const list = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    await waitFor(() => expect(list.getAttribute('aria-hidden')).toBe('false'));
    expect(screen.getByRole('link', { name: /MDN/ }).getAttribute('target')).toBe('_blank');
  });

  it('uses only logical classes', () => {
    const { container } = render(
      <StreamingResponse status="complete" copyText="x" sources={sources} labels={labels}>
        <ul>
          <li>x</li>
        </ul>
      </StreamingResponse>,
    );
    const classes = [...container.querySelectorAll('[class]')].map((el) => el.getAttribute('class')).join(' ');
    expect(classes).not.toMatch(/(^|\s|:)-?(ml|mr|pl|pr|left|right|text-left|text-right)-/);
    expect(classes).toContain('[&_ul]:ps-5');
  });
});

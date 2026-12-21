/* beUI's Citations (D131): the sources list, the markers that lead to it, and the favicons that fall back to a globe. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Citation, CitationFavicon, Citations } from './citations';

// happy-dom cancels motion's animations: skip them, as the platform's tests do
MotionGlobalConfig.skipAnimations = true;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sources = [
  { id: 'mdn', title: 'MDN', domain: 'developer.mozilla.org', url: 'https://developer.mozilla.org/en-US/' },
  { id: 'spec', title: 'The spec' },
];

describe('the sources list', () => {
  it('opens and closes from its button, which counts the sources, with the texts it is given', () => {
    render(<Citations citations={sources} labels={{ title: 'Sources consultées' }} />);
    const toggle = screen.getByRole('button', { name: /Sources consultées/ });
    expect(toggle.textContent).toContain('2');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // a web source opens in a new tab; one without an address is plain text
    const link = screen.getByRole('link', { name: /MDN/ });
    expect(link.getAttribute('href')).toBe('https://developer.mozilla.org/en-US/');
    expect(link.getAttribute('rel')).toBe('noreferrer noopener');
    expect(screen.getByText('The spec').closest('a')).toBeNull();
  });

  it('opens itself when a marker is followed, and lights the source it leads to', async () => {
    render(
      <>
        <p>
          Claim
          <Citation citationId="spec" index={2} idPrefix="answer" label="Voir la source 2" />
        </p>
        <Citations citations={sources} idPrefix="answer" />
      </>,
    );
    const toggle = screen.getByRole('button', { name: /Sources/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const marker = screen.getByRole('link', { name: 'Voir la source 2' });
    expect(marker.getAttribute('href')).toBe('#answer-spec');

    fireEvent.click(marker);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const row = document.getElementById('answer-spec')!;
    await waitFor(() => expect(row.className).toContain('bg-foreground/[0.07]'));
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(row.scrollIntoView).toHaveBeenCalled();
  });

  it('uses only logical classes, its outward arrow mirrored in Arabic', () => {
    const { container } = render(<Citations citations={sources} defaultOpen />);
    const classes = [...container.querySelectorAll('[class]')].map((el) => el.getAttribute('class')).join(' ');
    expect(classes).not.toMatch(/(^|\s|:)-?(ml|mr|pl|pr|left|right|text-left|text-right)-/);
    expect(classes).toContain('rtl:-scale-x-100');
  });
});

describe('a source’s icon', () => {
  it('shows the site’s favicon, and a globe once that favicon proves unusable', async () => {
    let fail: () => void = () => {};
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(
      () => new Promise<void>((_, reject) => (fail = () => reject(new Error('404')))),
    );
    const { container } = render(<CitationFavicon url="https://example.com/page" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.com/favicon.ico');
    await act(async () => fail());
    await waitFor(() => expect(container.querySelector('img')).toBeNull());
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('draws the icon it is given instead of a favicon', () => {
    const { container } = render(<CitationFavicon url="https://example.com" icon={<b>doc</b>} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('doc');
  });
});

/* beUI's AI Sidebar row in Craeftware: its buttons take no room until hover, focus or an open menu where a
 * mouse can hover (a touch-screen laptop included), so the name has the whole row; where nothing hovers
 * (a phone, a tablet) they stay on screen. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AISidebar } from '../ai-sidebar';

function device({ touch, hover }: { touch: boolean; hover: boolean }) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('any-pointer: coarse') ? touch : query.includes('hover: hover') ? hover : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })),
  );
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: touch ? 10 : 0 });
}

const list = () =>
  render(
    <AISidebar
      items={[{ id: 'p:side', label: 'Side Project', kind: 'folder', children: [] }] as never}
      ariaLabel="Projects"
      renderActions={() => (
        <button type="button" aria-label="New conversation in Side Project">
          +
        </button>
      )}
    />,
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the sidebar row’s buttons', () => {
  it('take no room until hover on a touch-screen laptop, which also has a mouse', () => {
    device({ touch: true, hover: true });
    list();
    const actions = screen.getByRole('button', {
      name: 'New conversation in Side Project',
      hidden: true,
    }).parentElement!;
    expect(actions.className).toContain('hidden');
    expect(actions.className).toContain('group-hover/resource:flex');
    expect(actions.className).toContain('group-focus-within/resource:flex');
    expect(actions.className).toContain('group-data-[menu-open=true]/resource:flex');
  });

  it('stay on screen where nothing hovers, so a finger reaches them', () => {
    device({ touch: true, hover: false });
    list();
    const actions = screen.getByRole('button', { name: 'New conversation in Side Project' }).parentElement!;
    expect(actions.className.split(/\s+/)).not.toContain('hidden');
  });
});

/* The platform's one sidebar (D177): it switches between Studio, Chat and Code (D198), goes back
 * to where each was left, and folds to a single rail. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from './App';
import { Shell, SIDEBAR_MIN } from './Shell';
import { FoldWhen } from './workspace/AiHelper';

const A = 'aaaaaaaaaaaa';
const B = 'bbbbbbbbbbbb';
const project = (id: string, name: string, kind: string) => ({
  ...{ id, name, kind, path: `C:/${name}`, found: true },
  upgrade: { available: false },
});

beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const data =
        url === '/api/projects'
          ? [project(A, 'Alpha', 'template'), project(B, 'Beta', 'scratch')]
          : url === `/api/projects/${A}/conversations`
            ? [{ id: 'c1', title: 'Hero idea', updatedAt: '2026-12-24T10:00:00.000Z' }]
            : /conversations$|folders$|connectors/.test(url)
              ? []
              : {};
      return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
    }),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function Where() {
  const { pathname, search } = useLocation();
  return <output aria-label="where">{pathname + search}</output>;
}
function open(path: string) {
  const router = createMemoryRouter([{ element: <Shell />, children: [{ path: '*', element: <Where /> }] }], {
    initialEntries: [path],
  });
  render(
    <Providers client={newQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  );
}
const places = () => within(screen.getByRole('navigation', { name: 'Studio, Chat or Code' }));
const where = () => screen.getByLabelText('where').textContent;

describe('the sidebar', () => {
  it('is one, and switches what it holds, each place going back to where it was left', async () => {
    open(`/projects/${A}?tab=code`);
    expect(document.querySelectorAll('aside')).toHaveLength(1);
    expect(await screen.findByRole('link', { name: /Alpha/ })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Conversations' })).toBeNull();
    // a project from scratch says it opens in Sinopis
    expect(screen.getByRole('img', { name: 'Opens in Sinopis' })).toBeTruthy();

    fireEvent.click(places().getByRole('link', { name: 'Code' }));
    expect(where()).toBe('/atelier');
    expect(document.querySelectorAll('aside')).toHaveLength(1);
    expect(screen.queryByRole('navigation', { name: 'Studio' })).toBeNull();
    fireEvent.click(within(await screen.findByRole('treeitem', { name: /Alpha/ })).getByText('Alpha'));
    fireEvent.click(within(await screen.findByRole('treeitem', { name: /Hero idea/ })).getByText('Hero idea'));
    await waitFor(() => expect(where()).toBe(`/atelier/${A}/c1`));

    fireEvent.click(places().getByRole('link', { name: 'Studio' }));
    expect(where()).toBe(`/projects/${A}?tab=code`);
    fireEvent.click(places().getByRole('link', { name: 'Code' }));
    expect(where()).toBe(`/atelier/${A}/c1`);
  });

  it('goes completely when closed, remembered for Sinopis alone, and comes back over the page at the edge', async () => {
    open(`/atelier/${A}/c1`);
    await screen.findByRole('treeitem', { name: /Hero idea/ });
    fireEvent.click(screen.getByTitle(/^Show or hide the sidebar \(/));
    const side = document.querySelector('aside')!;
    expect(side.dataset.state).toBe('collapsed');
    expect(localStorage.getItem('fk-platform-ai-list')).toBe('closed');
    // nothing of it is left to see or to reach with the keyboard (D203)
    const inside = side.firstElementChild as HTMLElement;
    expect(inside.inert).toBe(true);
    expect(side.dataset.collapsible).toBe('offcanvas');
    // the pointer at the window's edge brings it over the page, whole, and it goes once the pointer has left
    fireEvent.pointerEnter(screen.getByTestId('sidebar-edge'), { pointerType: 'mouse' });
    expect(inside.inert).toBe(false);
    expect(within(side).getByRole('treeitem', { name: /Hero idea/ })).toBeTruthy();
    fireEvent.pointerMove(inside);
    await new Promise((r) => setTimeout(r, 350));
    expect(inside.inert).toBe(false);
    fireEvent.pointerMove(document.body);
    await waitFor(() => expect(inside.inert).toBe(true));
    // it was not opened for good
    expect(localStorage.getItem('fk-platform-ai-list')).toBe('closed');
    fireEvent.pointerEnter(screen.getByTestId('sidebar-edge'), { pointerType: 'mouse' });
    fireEvent.click(places().getByRole('link', { name: 'Studio' }));
    expect(side.dataset.state).toBe('expanded');
  });

  it('has three places, whole words in every language', async () => {
    for (const [locale, names] of [
      ['en', ['Studio', 'Chat', 'Code']],
      ['fr', ['Studio', 'Chat', 'Code']],
      ['ar', ['الاستوديو', 'محادثة', 'برمجة']],
    ] as const) {
      localStorage.setItem('fk-platform-locale', locale);
      open('/chat');
      const nav = document.querySelector<HTMLElement>('aside nav')!;
      const links = within(nav).getAllByRole('link');
      expect(links.map((l) => l.textContent)).toEqual(names);
      expect(links[1]!.getAttribute('aria-current')).toBe('true');
      for (const l of links) expect(l.className).toMatch(/shrink-0.*whitespace-nowrap/);
      cleanup();
    }
    // a width kept from before is brought up to where the words are whole
    localStorage.setItem('fk-platform-locale', 'en');
    localStorage.setItem('fk-platform-sidebar-width', '200');
    open('/');
    const width = document.querySelector<HTMLElement>('[style*="--sidebar-width"]')!.style;
    expect(width.getPropertyValue('--sidebar-width')).toBe(`${SIDEBAR_MIN}px`);
  });

  it('closes once for a panel that takes the window, and its button still works after', async () => {
    let renders = 0;
    const Inside = () => {
      renders++;
      return <FoldWhen signal={1} />;
    };
    const router = createMemoryRouter([{ element: <Shell />, children: [{ path: '*', element: <Inside /> }] }], {
      initialEntries: ['/chat'],
    });
    render(
      <Providers client={newQueryClient()}>
        <RouterProvider router={router} />
      </Providers>,
    );
    const side = document.querySelector('aside')!;
    await waitFor(() => expect(side.dataset.state).toBe('collapsed'));
    fireEvent.click(screen.getByTitle(/^Show or hide the sidebar \(/));
    // folding again by itself would draw it without end
    await new Promise((r) => setTimeout(r, 300));
    expect(side.dataset.state).toBe('expanded');
    expect(renders).toBeLessThan(20);
  });
});

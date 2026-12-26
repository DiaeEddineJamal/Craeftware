/* A project's activity (D196): its start page, and the tab of a conversation. */
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { A, B, fakeServer, openSinopis, P, type Call } from '@/test/sinopis';

beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const behind = {
  ...{ project: 'C:/sites/demo', copy: null, git: { branch: 'main', changes: 2 }, repo: 'Acme/demo' },
  ...{ variables: ['API_KEY'], used: { input: 1000, output: 200, cost: 0.05 } },
  waiting: [{ id: B, title: 'Fonts', files: ['a.css', 'b.css'] }],
  working: [{ id: A, title: 'Colours' }],
};
const answer = (c: Call) => {
  if (c.url.endsWith('/atelier/context'))
    return {
      instructions: 'Write in French.\nAlways.',
      memory: [{ id: 'n1', text: 'Likes blue', at: '2026-12-26T10:00:00Z', by: 'ai' }],
      ...{ shared: [], proposals: [], everyone: null, claude: [] },
    };
  if (c.url.endsWith('/atelier/activity')) return behind;
  if (c.url.includes('/atelier/activity?conversation='))
    return { ...behind, copy: 'C:/copies/x', working: [], waiting: [{ id: A, title: 'Colours', files: ['a.css'] }] };
};

it('is the start page of a project, with the ways to what waits and works', async () => {
  fakeServer(answer);
  openSinopis();
  const review = await screen.findByRole('link', { name: /To review.*Fonts.*2 files/ });
  expect(review.getAttribute('href')).toBe(`/atelier/${P}/${B}`);
  expect(screen.getByRole('link', { name: /AI at work.*Colours/ }).getAttribute('href')).toBe(`/atelier/${P}/${A}`);
  expect(screen.getByText('2 uncommitted')).toBeTruthy();
  expect(screen.getByText('API_KEY')).toBeTruthy();
  expect(screen.getByText('1.2K tokens · $0.05')).toBeTruthy();
  // it is on the page already: no button for it above
  expect(screen.queryByRole('button', { name: 'Activity' })).toBeNull();
});

it('holds the instructions and the memory, each opening on itself', async () => {
  fakeServer(answer);
  openSinopis();
  fireEvent.click(await screen.findByRole('button', { name: /Instructions.*Write in French\.$/ }));
  expect(within(await screen.findByRole('dialog')).getByText(/Always\./)).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  fireEvent.click(await screen.findByRole('button', { name: /Memory.*1 note/ }));
  expect(await screen.findByText('Likes blue')).toBeTruthy();
});

it('is a tab of the panel in a conversation, for that one alone', async () => {
  const { calls } = fakeServer(answer);
  openSinopis(A);
  fireEvent.click(await screen.findByRole('button', { name: 'Activity' }));
  const panel = screen.getByRole('region', { name: 'Activity' });
  expect(await within(panel).findByText('C:/copies/x')).toBeTruthy();
  expect(within(panel).getByText('a.css')).toBeTruthy();
  expect(calls.some((c) => c.url.endsWith(`?conversation=${A}`))).toBe(true);
  fireEvent.click(within(panel).getByRole('button', { name: 'Close activity' }));
  expect(screen.queryByRole('region', { name: 'Activity' })).toBeNull();
});

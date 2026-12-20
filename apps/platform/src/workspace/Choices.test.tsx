/* The model picker's texts (D119): readable reasoning names and limits that stay on one line. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '@/i18n/i18n';
import { effortName } from './Choices';
import { LimitRows } from './Usage';

afterEach(cleanup);

describe('the model picker’s texts', () => {
  it('names a reasoning level from the catalogue, or readably when it has no message', () => {
    const t = (key: string) => `[${key}]`;
    expect(effortName(t as never, 'high')).toBe('[ai_effort_high]');
    expect(effortName(t as never, 'ultra')).toBe('[ai_effort_ultra]');
    expect(effortName(t as never, 'persistent')).toBe('Persistent');
    expect(effortName(t as never, 'extra_deep')).toBe('Extra deep');
  });

  it('keeps each limit’s label and share on one line, the reset time on its own', () => {
    localStorage.setItem('fk-platform-locale', 'en');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['ai-limits'], {
      claude: {
        at: Date.now(),
        windows: [
          { name: 'five_hour', used: 0.42, resetsAt: Date.now() + 3_600_000 },
          { name: 'seven_day', used: 0.07, resetsAt: null },
        ],
      },
    });
    const { container } = render(
      <QueryClientProvider client={client}>
        <I18nProvider>
          <LimitRows cli="claude" />
        </I18nProvider>
      </QueryClientProvider>,
    );
    const session = screen.getByText('Session (5 h)');
    const week = screen.getByText('Week');
    for (const label of [session, week]) expect(label.className).toMatch(/whitespace-nowrap/);
    const share = screen.getByText('42%');
    expect(share.className).toMatch(/whitespace-nowrap/);
    // the label and the share share a row; the reset time is below the bar, not squeezed beside them
    expect(share.parentElement).toBe(session.parentElement);
    expect(session.parentElement?.textContent).toBe('Session (5 h)42%');
    const row = container.querySelector('[data-limit="five_hour"]')!;
    expect(row.lastElementChild?.textContent).toMatch(/^Resets /);
    expect(row.lastElementChild?.className).toMatch(/whitespace-nowrap/);
    expect(container.querySelector('[data-limit="seven_day"]')?.textContent).toBe('Week7%');
  });
});

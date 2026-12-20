/* The model picker (D119, D120): readable reasoning names, limits on one line, and ultracode. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '@/i18n/i18n';
import { AgentMenu, effortName, useAtelierChoice, useAtelierPermission } from './Choices';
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

describe('ultracode in the model picker (D120)', () => {
  const Picker = () => {
    const choices = useAtelierChoice();
    const permission = useAtelierPermission();
    return (
      <AgentMenu
        clis={[
          { name: 'claude', label: 'Claude Code' },
          { name: 'codex', label: 'Codex' },
        ]}
        cli="claude"
        onCli={() => {}}
        models={{
          claude: [{ id: 'opus', label: 'Opus 5.5', efforts: ['low', 'medium', 'high'], defaultEffort: null }],
          codex: [],
        }}
        choices={choices}
        permission={permission}
      />
    );
  };

  it('turns on over the effort picked, is kept per AI, and shows in the pill', () => {
    localStorage.clear();
    localStorage.setItem('fk-platform-locale', 'en');
    localStorage.setItem('fk-atelier-choice', JSON.stringify({ claude: { model: 'opus', effort: 'medium' } }));
    render(
      <I18nProvider>
        <Picker />
      </I18nProvider>,
    );
    const pill = screen.getByRole('button', { name: /Opus 5\.5 · Medium/ });
    expect(screen.queryByLabelText('Ultracode')).toBeNull();
    fireEvent.click(pill);
    expect(screen.getByText('Agents work in parallel at the selected effort')).toBeTruthy();
    const toggle = screen.getByRole('switch', { name: 'Ultracode' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    // the effort stays as picked; ultracode is saved beside it, for Claude only
    expect(JSON.parse(localStorage.getItem('fk-atelier-choice')!)).toEqual({
      claude: { model: 'opus', effort: 'medium', ultracode: true },
    });
    expect(screen.getByRole('radio', { name: 'Medium' }).getAttribute('aria-checked')).toBe('true');
    // Codex has its own switch and its own description
    fireEvent.click(screen.getByRole('tab', { name: 'Codex' }));
    expect(screen.getByText('Codex spawns helper agents')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Ultracode' }).getAttribute('aria-checked')).toBe('false');
    // the pill says it is on
    expect(screen.getAllByLabelText('Ultracode').length).toBeGreaterThan(0);
    expect(pill.querySelector('[aria-label="Ultracode"]')).not.toBeNull();
  });
});

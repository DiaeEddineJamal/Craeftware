/* The model picker (D119, D120): readable reasoning names, limits on one line, and ultracode. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/i18n/i18n';
import { AgentMenu, effortName, modelIn, modelName, useAtelierChoice, useAtelierPermission } from './Choices';
import { FORGE_DEFAULTS } from './forge-settings';
import { LimitRows } from './Usage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the model picker’s texts', () => {
  it('names a reasoning level from the catalogue, or readably when it has no message', () => {
    const t = (key: string) => `[${key}]`;
    expect(effortName(t as never, 'high')).toBe('[ai_effort_high]');
    expect(effortName(t as never, 'ultra')).toBe('[ai_effort_ultra]');
    expect(effortName(t as never, 'persistent')).toBe('Persistent');
    expect(effortName(t as never, 'extra_deep')).toBe('Extra deep');
  });

  it('names a model exactly, and finds one saved by its alias (D175)', () => {
    expect(modelName('claude-opus-5-5')).toBe('Opus 5.5');
    expect(modelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
    expect(modelName('gpt-6.2-sol')).toBe('gpt-6.2-sol');
    const opus = { id: 'claude-opus-5-5', label: 'Opus 5.5', efforts: [], defaultEffort: null, alias: 'opus' };
    expect(modelIn([opus], 'opus')).toBe(opus);
    expect(modelIn([opus], 'claude-opus-5-5')).toBe(opus);
    expect(modelIn([opus], undefined)).toBeUndefined();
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
    const choices = useAtelierChoice('p1');
    const permission = useAtelierPermission('p1');
    return (
      <AgentMenu
        clis={[
          { name: 'claude', label: 'Claude Code' },
          { name: 'codex', label: 'Codex' },
        ]}
        cli="claude"
        onCli={() => {}}
        models={{
          claude: [
            { id: 'opus', label: 'Opus 5.5', efforts: ['low', 'medium', 'high'], defaultEffort: null },
            { id: 'claude-opus-5-6', label: 'Opus 5.6', efforts: [], defaultEffort: null, needs: '2.1.354' },
          ],
          codex: [],
        }}
        choices={choices}
        permission={permission}
      />
    );
  };

  it('turns on over the effort picked, is kept per AI as the project’s setting (D134), and shows in the pill', async () => {
    localStorage.clear();
    localStorage.setItem('fk-platform-locale', 'en');
    // the project's picks, in Forge's settings
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const project = { claudeModel: 'opus', claudeEffort: 'medium' };
    client.setQueryData(['forge-settings', 'p1'], {
      global: {},
      project,
      inherited: FORGE_DEFAULTS,
      effective: { ...FORGE_DEFAULTS, ...project },
      defaults: FORGE_DEFAULTS,
      found: { claude: null, codex: null },
      homes: { claude: '', codex: '' },
      fixed: { idleMinutes: false, maxRuns: false },
    });
    const puts: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        puts.push(body);
        return new Response(
          JSON.stringify({
            ...client.getQueryData(['forge-settings', 'p1'])!,
          }),
          { headers: { 'content-type': 'application/json' } },
        );
      }),
    );
    render(
      <QueryClientProvider client={client}>
        <I18nProvider>
          <Picker />
        </I18nProvider>
      </QueryClientProvider>,
    );
    const pill = screen.getByRole('button', { name: /Opus 5\.5 · Medium/ });
    expect(screen.queryByLabelText('Ultracode')).toBeNull();
    fireEvent.click(pill);
    expect(screen.getByText('Agents work in parallel at the selected effort')).toBeTruthy();
    // a new model that needs a newer Claude Code: said, with its update, never a choice (D176)
    expect(screen.getByText('Needs Claude Code 2.1.354')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Update Claude Code for Opus 5.6' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /Opus 5\.6/ })).toBeNull();
    const toggle = screen.getByRole('switch', { name: 'Ultracode' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    // the effort stays as picked; ultracode is saved beside it, for Claude only, as the project's value
    expect(puts).toEqual([{ scope: 'p1', values: { claudeUltracode: true } }]);
    expect(localStorage.getItem('fk-atelier-choice')).toBeNull();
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

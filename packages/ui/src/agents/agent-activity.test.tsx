/* beUI's Agent Activity (D131): what the AI read and did, live while it works, folded into a summary when it ends. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentActivity, type AgentActivityItem } from './agent-activity';

// happy-dom cancels motion's animations: skip them, as the platform's tests do
MotionGlobalConfig.skipAnimations = true;

afterEach(cleanup);

const tools: AgentActivityItem[] = [
  { id: '1', type: 'tool', action: 'read', target: 'src/App.tsx' },
  { id: '2', type: 'tool', action: 'edit', target: 'src/Header.tsx', additions: 12, deletions: 3 },
];

describe('the activity', () => {
  it('says what it is doing while it works, as a status, with its steps shown', () => {
    render(<AgentActivity items={tools} status="working" labels={{ runningTools: 'Outils en cours…' }} />);
    // the label shimmers (Thinking Shimmer) while the run lasts
    expect(screen.getByRole('status').querySelector('.beui-text-shimmer')?.textContent).toBe('Outils en cours…');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('list').closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');
  });

  it('folds into a summary when the run ends, and opens again from it', () => {
    const { rerender } = render(<AgentActivity items={tools} status="working" />);
    rerender(<AgentActivity items={tools} status="complete" labels={{ ranToolsOther: '{count} outils lancés' }} />);
    const summary = screen.getByRole('button', { name: '2 outils lancés' });
    expect(summary.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(summary);
    expect(summary.getAttribute('aria-expanded')).toBe('true');
    const region = screen.getByRole('region', { name: '2 outils lancés' });
    expect(region.textContent).toContain('src/Header.tsx');
  });

  it('stays open at the end when asked, and sums up thinking by its duration', () => {
    render(
      <AgentActivity
        items={[{ id: 's', type: 'step', label: 'Plan the change' }]}
        status="complete"
        duration={65}
        defaultOpen
        labels={{ thoughtFor: 'Réfléchi {duration}', minutesSeconds: '{minutes} min {seconds} s' }}
      />,
    );
    const summary = screen.getByRole('button', { name: 'Réfléchi 1 min 5 s' });
    expect(summary.getAttribute('aria-expanded')).toBe('true');
  });

  it('names each tool’s action from the labels and shows added and removed lines in our tokens', () => {
    const { container } = render(
      <AgentActivity items={tools} status="complete" defaultOpen labels={{ read: 'Lu', edit: 'Modifié' }} />,
    );
    expect(screen.getByText('Lu')).toBeTruthy();
    expect(screen.getByText('Modifié')).toBeTruthy();
    const added = screen.getByText('+12');
    const removed = screen.getByText('−3');
    expect(added.className).toContain('var(--success)');
    expect(removed.className).toContain('var(--destructive)');
    const classes = [...container.querySelectorAll('[class]')].map((el) => el.getAttribute('class')).join(' ');
    expect(classes).not.toMatch(/emerald|rose-/);
    expect(classes).not.toMatch(/(^|\s|:)-?(ml|mr|pl|pr|left|right|text-left|text-right)-/);
  });

  it('lists a web search with its results and how many more there were', () => {
    render(
      <AgentActivity
        items={[
          {
            id: 'q',
            type: 'search',
            query: 'css anchor positioning',
            results: [{ id: 'r', title: 'MDN', domain: 'mozilla.org', url: 'https://developer.mozilla.org' }],
            moreCount: 4,
          },
        ]}
        status="complete"
        defaultOpen
        labels={{ moreResults: '+{count} autres' }}
      />,
    );
    expect(screen.getByRole('link', { name: /MDN/ }).getAttribute('href')).toBe('https://developer.mozilla.org');
    expect(screen.getByText('+4 autres')).toBeTruthy();
  });
});

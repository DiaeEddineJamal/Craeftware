/* Chat App's parts under prefers-reduced-motion (D131): no sound at all, and an active step that holds still. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAudioContext, prefersReducedMotion } from '@craeftware/ui/lib/audio-context';
import { pressSound } from '@craeftware/ui/lib/sounds/press';
import { AgentActivity } from './agent-activity';
import { PromptInput } from './prompt-input';

// happy-dom cancels motion's animations: skip them, as the platform's tests do
MotionGlobalConfig.skipAnimations = true;
// The whole file runs with the system asking for reduced motion (motion reads it once, on first use).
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
vi.stubGlobal(
  'AudioContext',
  class {
    state = 'running';
    resume = () => Promise.resolve();
    close = () => Promise.resolve();
  },
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('under reduced motion', () => {
  it('plays no sound, even with Prompt Input’s sounds on, and opens no audio context', () => {
    const play = vi.spyOn(pressSound, 'play').mockImplementation(() => {});
    render(<PromptInput labels={{ label: 'Demande', send: 'Envoyer' }} sound />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Demande' }), { target: { value: 'Hello' } });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Envoyer' }));
    expect(play).not.toHaveBeenCalled();
    expect(prefersReducedMotion()).toBe(true);
    expect(getAudioContext()).toBeNull();
  });

  it('keeps an active step’s dot still instead of pulsing', () => {
    const { container } = render(
      <AgentActivity items={[{ id: 's', type: 'step', label: 'Reading the project', status: 'active' }]} />,
    );
    expect(screen.getByText('Reading the project')).toBeTruthy();
    const dot = container.querySelector('.bg-foreground\\/10') as HTMLElement;
    expect(dot.style.opacity).toBe('0.6');
  });
});

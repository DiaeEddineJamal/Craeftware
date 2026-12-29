/* beUI's Prompt Input (D131): sending, the slash commands from the keyboard, Stop, the texts, and its sounds with their mute. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { createRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSoundsMuted, SoundProvider } from '@craeftware/ui/lib/sound';
import { pressSound } from '@craeftware/ui/lib/sounds/press';
import { PromptInput } from './prompt-input';

// happy-dom cancels motion's animations: skip them, as the platform's tests do
MotionGlobalConfig.skipAnimations = true;

const labels = { label: 'Votre demande', send: 'Envoyer', stop: 'Arrêter', commands: 'Commandes' };
const commands = [
  { value: 'review', label: 'Review', description: 'Look over the changes' },
  { value: 'test', label: 'Test' },
];

let play: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  play = vi.spyOn(pressSound, 'play').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setSoundsMuted(false);
});

function box() {
  return screen.getByRole('textbox', { name: 'Votre demande' }) as HTMLTextAreaElement;
}

function type(text: string) {
  const input = box();
  fireEvent.change(input, { target: { value: text, selectionStart: text.length } });
}

describe('the prompt box', () => {
  it('sends the trimmed text and the chosen model on Enter, then empties itself', () => {
    const onSubmit = vi.fn();
    render(
      <PromptInput labels={labels} onSubmit={onSubmit} models={[{ value: 'sonnet', label: 'Sonnet' }]} sound={false} />,
    );
    type('  Make the header sticky  ');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('Make the header sticky', 'sonnet');
    expect(box().value).toBe('');
  });

  it('keeps Shift+Enter for a new line, and refuses an empty prompt', () => {
    const onSubmit = vi.fn();
    render(<PromptInput labels={labels} onSubmit={onSubmit} sound={false} />);
    expect((screen.getByRole('button', { name: 'Envoyer' }) as HTMLButtonElement).disabled).toBe(true);
    type('first line');
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    type('   ');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('swaps send for Stop while the AI works, and Stop calls onStop', () => {
    const onStop = vi.fn();
    const onSubmit = vi.fn();
    render(<PromptInput labels={labels} loading onStop={onStop} onSubmit={onSubmit} sound={false} />);
    expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull();
    type('more');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Arrêter' }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it('lists the slash commands as you type, and picks one with the arrows and Enter', () => {
    const onCommand = vi.fn();
    const onSubmit = vi.fn();
    render(<PromptInput labels={labels} commands={commands} onCommand={onCommand} onSubmit={onSubmit} sound={false} />);
    type('/');
    const list = screen.getByRole('listbox', { name: 'Commandes' });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'ReviewLook over the changes/review',
      'Test/test',
    ]);
    expect(box().getAttribute('aria-controls')).toBe(list.id);
    expect(box().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0].id);

    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(box().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1].id);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onCommand).toHaveBeenCalledWith('test');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(box().value).toBe('/test ');
  });

  it('filters the commands and closes the list on Escape', async () => {
    render(<PromptInput labels={labels} commands={commands} sound={false} />);
    type('/rev');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(box().getAttribute('aria-controls')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  });

  it('uses only logical classes, and grows its command list from the inline start in both directions', () => {
    const { container } = render(<PromptInput labels={labels} commands={commands} sound={false} />);
    type('/');
    const classes = [...container.querySelectorAll('[class]')].map((el) => el.getAttribute('class')).join(' ');
    expect(classes).not.toMatch(/(^|\s|:)-?(ml|mr|pl|pr|left|right|text-left|text-right)-/);
    expect(classes).toContain('origin-bottom-left rtl:origin-bottom-right');
  });
});

describe('Forge’s additions (D133)', () => {
  it('steers while the agent works: typed text sends, an empty box stops', () => {
    const onStop = vi.fn();
    const onSubmit = vi.fn();
    render(<PromptInput labels={labels} loading steer onStop={onStop} onSubmit={onSubmit} sound={false} />);
    // nothing typed: Stop
    fireEvent.click(screen.getByRole('button', { name: 'Arrêter' }));
    expect(onStop).toHaveBeenCalledOnce();
    type('use the blue one');
    expect(screen.queryByRole('button', { name: 'Arrêter' })).toBeNull();
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('use the blue one', undefined);
    type('and the logo');
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect(onSubmit).toHaveBeenLastCalledWith('and the logo', undefined);
  });

  it('shows a header inside the box, above the text', () => {
    const { container } = render(<PromptInput labels={labels} header={<p>hero.png</p>} sound={false} />);
    const form = container.querySelector('form')!;
    expect(form.textContent).toContain('hero.png');
    expect(screen.getByText('hero.png').compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('colours parts of the text by a layer behind it, the text itself turning transparent', () => {
    const { container } = render(
      <PromptInput
        labels={labels}
        value="ask @Codex"
        decorate={(v) => (v.includes('@') ? <mark>{v}</mark> : null)}
        sound={false}
      />,
    );
    const layer = container.querySelector('[data-slot="prompt-input-decoration"]')!;
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(layer.textContent).toBe('ask @Codex');
    expect(box().className).toContain('text-transparent');
  });

  it('opens the slash list when a menu writes "/" from outside, and takes skills with ":" in their name', async () => {
    function Box() {
      const [value, setValue] = useState('');
      return (
        <>
          <button type="button" onClick={() => setValue('/')}>
            slash
          </button>
          <PromptInput
            labels={labels}
            value={value}
            onValueChange={setValue}
            commands={[{ value: 'plugin:review', label: 'plugin:review' }, ...commands]}
            sound={false}
          />
        </>
      );
    }
    render(<Box />);
    fireEvent.click(screen.getByRole('button', { name: 'slash' }));
    expect(screen.getAllByRole('option')).toHaveLength(3);
    type('/plugin:');
    // the rows filtered out leave once their exit has played
    await waitFor(() =>
      expect(screen.getAllByRole('option').map((o) => o.id.endsWith('plugin:review'))).toEqual([true]),
    );
  });

  it('hands its text field to the caller', () => {
    const ref = createRef<HTMLTextAreaElement>();
    render(<PromptInput labels={labels} textareaRef={ref} sound={false} />);
    expect(ref.current).toBe(box());
  });
});

describe('its sounds (on, as Luzi chose; D131)', () => {
  function pressSend() {
    type('Hello');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Envoyer' }));
  }

  it('plays beUI’s press sound from the send button by default', () => {
    render(<PromptInput labels={labels} />);
    pressSend();
    expect(play).toHaveBeenCalledOnce();
  });

  it('stays silent with sound={false}', () => {
    render(<PromptInput labels={labels} sound={false} />);
    pressSend();
    expect(play).not.toHaveBeenCalled();
  });

  it('stays silent under a muted SoundProvider (the platform’s default today)', () => {
    render(
      <SoundProvider enabled={false}>
        <PromptInput labels={labels} />
      </SoundProvider>,
    );
    pressSend();
    expect(play).not.toHaveBeenCalled();
  });

  it('plays inside a nested provider that turns sounds back on', () => {
    render(
      <SoundProvider enabled={false}>
        <SoundProvider enabled>
          <PromptInput labels={labels} />
        </SoundProvider>
      </SoundProvider>,
    );
    pressSend();
    expect(play).toHaveBeenCalledOnce();
  });

  it('stays silent while the page-wide mute is on, and plays again once it is off', () => {
    render(<PromptInput labels={labels} />);
    act(() => setSoundsMuted(true));
    pressSend();
    expect(play).not.toHaveBeenCalled();
    act(() => setSoundsMuted(false));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Envoyer' }));
    expect(play).toHaveBeenCalledOnce();
  });
});

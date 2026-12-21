/* beUI's sound engine (D131): on by default, a provider can mute it, and so can the page-wide mute a setting drives. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAudioContext } from './audio-context';
import { setSoundsMuted, SoundProvider, soundsMuted, useSound, useSoundsMuted } from './sound';
import type { Sound } from './sounds/engine';

class FakeAudioContext {
  state = 'running';
  resume = () => Promise.resolve();
  close = () => Promise.resolve();
}

const sound: Sound = { name: 'Test', duration: 0.1, render: () => {}, play: vi.fn() } as unknown as Sound;
/** A button that plays the sound, and what the page-wide mute says. */
function Player() {
  const play = useSound(sound);
  const muted = useSoundsMuted();
  return (
    <button type="button" onClick={() => play()}>
      {muted ? 'muted' : 'on'}
    </button>
  );
}

const play = () => fireEvent.click(screen.getByRole('button'));
const muted = () => screen.getByRole('button').textContent === 'muted';

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.mocked(sound.play).mockClear();
});
afterEach(() => {
  cleanup();
  setSoundsMuted(false);
  vi.unstubAllGlobals();
});

describe('the sounds', () => {
  it('play by default', () => {
    render(<Player />);
    play();
    expect(sound.play).toHaveBeenCalledOnce();
    expect(getAudioContext()).not.toBeNull();
  });

  it('stay silent under a muted provider, and the deepest provider decides', () => {
    const { rerender } = render(
      <SoundProvider enabled={false}>
        <Player />
      </SoundProvider>,
    );
    play();
    expect(sound.play).not.toHaveBeenCalled();
    expect(getAudioContext()).toBeNull();

    rerender(
      <SoundProvider enabled={false}>
        <SoundProvider enabled>
          <Player />
        </SoundProvider>
      </SoundProvider>,
    );
    play();
    expect(sound.play).toHaveBeenCalledOnce();
  });

  it('stay silent while the page-wide mute is on, whatever the providers say, and come back when it is off', () => {
    render(
      <SoundProvider enabled>
        <Player />
      </SoundProvider>,
    );
    expect(muted()).toBe(false);
    act(() => setSoundsMuted(true));
    expect(soundsMuted()).toBe(true);
    expect(muted()).toBe(true);
    play();
    expect(sound.play).not.toHaveBeenCalled();
    // players outside React (sound.play() itself) find no audio context either
    expect(getAudioContext()).toBeNull();

    act(() => setSoundsMuted(false));
    expect(muted()).toBe(false);
    play();
    expect(sound.play).toHaveBeenCalledOnce();
    expect(getAudioContext()).not.toBeNull();
  });
});

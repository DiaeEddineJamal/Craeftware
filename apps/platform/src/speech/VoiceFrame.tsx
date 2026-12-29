/*
 * The glow in the message box while the person speaks (DECISIONS.md D193): libraries.dev's Voice (voice-glow, MIT),
 * its pixels in our embers: terracotta, amber, gold. The hues stand still, so it never becomes a rainbow.
 */
import { VoiceBeam } from 'voice-glow';
import { useTheme } from '@craeftware/ui/theme/theme';

/** The middle first, then pairs outwards. */
const EMBER = {
  dark: ['#ffc98a', '#ffa05a', '#f07a48', '#dd5f3c', '#cc4a34', '#c2472e', '#a83a2c'],
  light: ['#e08a2e', '#d97334', '#c95f30', '#b4532a', '#a8442c', '#b8632e', '#8f3a24'],
};
const BAND = {
  dark: { core: '#fff0d6', above: '#ff9a5c', mid: '#ffc07a', below: '#e0703c' },
  light: { core: '#f3b765', above: '#cf6532', mid: '#e39a45', below: '#b4532a' },
};

export function VoiceFrame({
  stream,
  active,
  target,
  onGone,
}: {
  stream: MediaStream | null;
  active: boolean;
  /** The pixels fly into it when the person stops: the microphone. */
  target: HTMLElement | null;
  onGone(): void;
}) {
  const { dark } = useTheme();
  const theme = dark ? 'dark' : 'light';
  return (
    // over the box, never in the way of the pointer
    <div aria-hidden className="pointer-events-none absolute inset-0" data-voice={active ? 'on' : 'off'}>
      <VoiceBeam
        look="dither"
        theme={theme}
        stream={stream}
        active={active}
        colors={EMBER[theme]}
        bandColors={BAND[theme]}
        staticColors
        hueRange={0}
        bandAberration={0}
        borderRadius={24}
        pixelExitTarget={target}
        onDeactivate={onGone}
        style={{ height: '100%' }}
      >
        <div style={{ height: '100%' }} />
      </VoiceBeam>
    </div>
  );
}

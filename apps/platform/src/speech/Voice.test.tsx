/* Dictation in the message box, and the choice of a model (DECISIONS.md D193). */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, B, box, fakeServer, openSinopis, P } from '@/test/sinopis';
import { readDraft } from '@/workspace/drafts';

vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span /> }));
vi.mock('@craeftware/ui/rare/matrix-orb', () => ({ default: () => <span /> }));
// drawn on a canvas this page has not
vi.mock('voice-glow', () => ({ VoiceBeam: () => <span /> }));
MotionGlobalConfig.skipAnimations = true;

const model = (id: string, more: object = {}) => ({
  ...{ id, name: id, by: 'Maker', license: 'MIT', page: 'https://example.com', languages: 25, knows: ['en', 'fr'] },
  rating: { overall: 4.5, accuracy: { en: 4.5 }, speed: 5, dictation: 4 },
  ...{ size: 600e6, installed: false, came: 0 },
  ...more,
});
let state: any;
/** What the microphone gives, a tenth of a second at a time. */
let speak: (loud: number, times?: number) => void;
let stopped: number;
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  state = { models: [model('parakeet', { installed: true })], model: 'parakeet', language: 'auto', fetching: null };
  stopped = 0;
  const node = { port: {} as { onmessage?: (e: { data: Float32Array }) => void } };
  speak = (loud, times = 1) =>
    act(() => {
      for (let i = 0; i < times; i++) node.port.onmessage?.({ data: new Float32Array(1600).fill(loud) });
    });
  const track = { stop: () => (stopped += 1), addEventListener: () => {} };
  vi.stubGlobal(
    'navigator',
    Object.assign(navigator, {
      mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track] })) },
    }),
  );
  vi.stubGlobal(
    'AudioContext',
    class {
      audioWorklet = { addModule: async () => {} };
      createMediaStreamSource = () => ({ connect: () => {} });
      close = async () => {};
    },
  );
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = node.port;
    },
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const open = (hear: (n: number) => unknown = (n) => ({ text: `phrase ${n}.` })) => {
  let n = 0;
  const server = fakeServer(({ method, url, body }) => {
    if (url === '/api/speech/hear') return hear(++n);
    if (url === '/api/speech/warm') return { ok: true };
    if (url === '/api/speech/install')
      state = { ...state, fetching: { id: (body as any).id, state: 'running', done: 6e6, speed: 6e6 } };
    if (url === '/api/speech/pause') state = { ...state, fetching: { ...state.fetching, state: 'paused' } };
    if (url === '/api/speech/cancel') state = { ...state, fetching: null };
    if (url.startsWith('/api/speech')) return { ...state, asked: method };
    return undefined;
  });
  return { ...server, go: openSinopis(A).go };
};
const mic = () => screen.findByRole('button', { name: 'Dictate' });
const stop = () => screen.findByRole('button', { name: 'Stop dictating' });
const turns = (calls: { method: string; url: string }[]) =>
  calls.filter((c) => c.method === 'POST' && c.url.endsWith('/turns'));

describe('dictating a message', () => {
  it('turns the microphone into its stop button, and leaves the words to be read', async () => {
    const { calls } = open();
    fireEvent.change(await box(), { target: { value: 'Please' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/speech')).toBe(true));
    fireEvent.click(await mic());
    await stop();
    expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
    await waitFor(async () => expect((await box()).placeholder).toBe('Listening…'));
    speak(0.2, 10);
    // the words of a phrase not over yet
    await waitFor(async () => expect((await box()).value).toBe('Please phrase 1.'));
    speak(0, 8);
    await waitFor(async () => expect((await box()).value).toBe('Please phrase 2.'));
    speak(0.2, 5);
    fireEvent.click(await stop());
    await mic();
    expect((await box()).value).toBe('Please phrase 2. phrase 3.');
    expect((await box()).readOnly).toBe(false);
    expect([stopped > 0, turns(calls).length]).toEqual([true, 0]);
  });

  it('ends with Enter without sending, and drops everything with Escape', async () => {
    const { calls } = open();
    fireEvent.click(await mic());
    await stop();
    speak(0.2, 5);
    fireEvent.keyDown(await box(), { key: 'Enter' });
    await mic();
    await waitFor(async () => expect((await box()).value).toBe('phrase 1.'));
    fireEvent.click(await mic());
    await stop();
    speak(0.2, 10);
    await waitFor(async () => expect((await box()).value).toBe('phrase 1. phrase 2.'));
    fireEvent.keyDown(await box(), { key: 'Escape' });
    await mic();
    expect((await box()).value).toBe('phrase 1.');
    expect(turns(calls)).toHaveLength(0);
  });

  it('sends the last words too when Send is pressed meanwhile', async () => {
    const { calls } = open();
    fireEvent.click(await mic());
    await stop();
    speak(0.2, 10);
    await waitFor(async () => expect((await box()).value).toBe('phrase 1.'));
    fireEvent.click(screen.getByRole('button', { name: /^(Start|Send)/ }));
    await waitFor(() => expect(turns(calls)).toHaveLength(1));
    expect((turns(calls)[0] as any).body.prompt).toBe('phrase 2.');
  });

  it('keeps the words in their own conversation when another is opened', async () => {
    const { go } = open();
    fireEvent.click(await mic());
    await stop();
    speak(0.2, 10);
    speak(0, 8);
    await waitFor(async () => expect((await box()).value).toBe('phrase 2.'));
    await go(B);
    await waitFor(() => expect(readDraft(`${P}:${A}`).text).toBe('phrase 2.'));
    expect(readDraft(`${P}:${B}`).text).toBe('');
    expect(stopped).toBeGreaterThan(0);
  });

  it('says why when the microphone is blocked, or a phrase fails', async () => {
    open(() => new Response(JSON.stringify({ error: 'speech_failed' }), { status: 502 }));
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
    fireEvent.click(await mic());
    expect(await screen.findByText(/The microphone is blocked/)).toBeTruthy();
    fireEvent.click(await mic());
    await stop();
    speak(0.2, 5);
    speak(0, 8);
    expect(await screen.findByText(/could not turn that into words/)).toBeTruthy();
    await mic();
  });
});

describe('choosing a model', () => {
  it('opens from the microphone when there is none: install, pause, resume, cancel', async () => {
    state = {
      models: [model('parakeet', { recommended: ['en'] }), model('whisper')],
      model: null,
      language: 'auto',
      fetching: null,
    };
    open();
    await screen.findByRole('button', { name: 'Dictate' });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    fireEvent.click(await mic());
    const dialog = within(await screen.findByRole('dialog'));
    const card = () => within(dialog.getByRole('listitem', { name: 'parakeet' }));
    expect(await dialog.findByText('Recommended')).toBeTruthy();
    fireEvent.click(card().getByRole('button', { name: 'Install' }));
    expect((await card().findByRole('progressbar')).getAttribute('aria-valuenow')).toBe('1');
    // one at a time
    const other = within(dialog.getByRole('listitem', { name: 'whisper' })).getByRole('button', { name: 'Install' });
    expect((other as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(card().getByRole('button', { name: 'Pause' }));
    expect(await card().findByText('Paused at 1%')).toBeTruthy();
    fireEvent.click(card().getByRole('button', { name: 'Resume' }));
    state.fetching = { ...state.fetching, state: 'waiting' };
    expect(await card().findByText(/Connection lost/)).toBeTruthy();
    expect(card().getByRole('button', { name: 'Try now' })).toBeTruthy();
    fireEvent.click(card().getByRole('button', { name: 'Cancel' }));
    expect(await card().findByRole('button', { name: 'Install' })).toBeTruthy();
  });
});

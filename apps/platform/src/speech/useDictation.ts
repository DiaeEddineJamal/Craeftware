/*
 * Dictating into a text (DECISIONS.md D193): the microphone is heard here, its phrases go to the platform on this same
 * computer, and their words come back. Nothing is sent to an AI by it: the text waits in its box like a typed one.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorKey, uploadBytes } from '@/api';
import type { MessageKey } from '@/i18n/messages';
import { createCutter, pcm, RATE } from './phrases';

/** What runs beside the page's thread: it hands over the sound, a tenth of a second at a time. */
const WORKLET = `registerProcessor('fk-hear', class extends AudioWorkletProcessor {
  constructor() { super(); this.held = new Float32Array(${RATE / 10}); this.n = 0; }
  process(inputs) {
    const heard = inputs[0][0];
    if (heard) for (const v of heard) {
      this.held[this.n++] = v;
      if (this.n === this.held.length) { this.port.postMessage(this.held); this.held = new Float32Array(this.held.length); this.n = 0; }
    }
    return true;
  }
});`;
/** The words of a phrase still being said are asked for again once it has grown by this much. */
const GROWN = RATE * 0.9;

export type DictationState = 'off' | 'asking' | 'listening' | 'ending';
const why = (e: unknown): MessageKey => {
  const name = (e as { name?: string }).name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'dict_denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'dict_no_mic';
  if (name === 'NotReadableError' || name === 'AbortError') return 'dict_mic_busy';
  return errorKey(e);
};

type Running = { stop(): void; finish(): Promise<void>; leave(): void };
export function useDictation({ onEnd, onError }: { onEnd(words: string): void; onError(key: MessageKey): void }) {
  const [state, setState] = useState<DictationState>('off');
  const [stream, setStream] = useState<MediaStream | null>(null);
  /** The phrases that are over, and the words of the one being said: these can still change. */
  const [said, setSaid] = useState({ sure: '', live: '' });
  const run = useRef<Running | null>(null);
  const on = useRef({ onEnd, onError });
  useEffect(() => {
    on.current = { onEnd, onError };
  });

  const start = useCallback(async () => {
    if (run.current) return;
    // held at once, so a second click does not start another
    let over = false;
    let closing = () => {};
    const mine: Running = { stop: () => end(), finish: async () => end(), leave: () => end() };
    run.current = mine;
    const end = () => {
      over = true;
      closing();
      if (run.current === mine) run.current = null;
      setStream(null);
      setState('off');
      setSaid({ sure: '', live: '' });
    };
    setState('asking');
    // the model read into memory meanwhile
    void api('/api/speech/warm', { body: {} }).catch(() => {});
    setSaid({ sure: '', live: '' });
    let mic: MediaStream;
    let context: AudioContext;
    const cutter = createCutter();
    let hear = (_: Float32Array) => {};
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      closing = () => mic.getTracks().forEach((t) => t.stop());
      if (over) return closing();
      context = new AudioContext({ sampleRate: RATE });
      closing = () => {
        mic.getTracks().forEach((t) => t.stop());
        void context.close().catch(() => {});
      };
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      if (over) return closing();
      const node = new AudioWorkletNode(context, 'fk-hear', { numberOfOutputs: 0 });
      node.port.onmessage = (e) => hear(e.data as Float32Array);
      context.createMediaStreamSource(mic).connect(node);
    } catch (e) {
      if (!over) on.current.onError(why(e));
      return end();
    }

    let sure = '';
    const words = (samples: Float32Array) =>
      uploadBytes<{ text: string }>('/api/speech/hear', pcm(samples)).then((r) => r.text.trim());
    // one phrase at a time, in order; the words of the one being said only when nothing else waits
    let last = Promise.resolve();
    let queued = 0;
    let peeking = false;
    let seen = 0;
    const failed = (e: unknown) => {
      if (over) return;
      const text = sure;
      on.current.onError(why(e));
      end();
      // what was understood stays
      if (text) on.current.onEnd(text);
    };
    const take = (phrase: Float32Array) => {
      queued += 1;
      seen = 0;
      last = last
        .then(async () => {
          if (over) return;
          const text = await words(phrase);
          if (over) return;
          if (text) sure = sure ? `${sure} ${text}` : text;
          setSaid({ sure, live: '' });
        })
        .catch(failed)
        .finally(() => (queued -= 1));
    };
    const peek = () => {
      if (peeking || queued) return;
      const now = cutter.peek();
      if (!now || now.length - seen < GROWN) return;
      seen = now.length;
      peeking = true;
      words(now)
        .then((live) => !over && !queued && setSaid({ sure, live }))
        // the phrase is asked for again when it is over: an error is told then
        .catch(() => {})
        .finally(() => (peeking = false));
    };
    hear = (chunk) => {
      if (over) return;
      const phrase = cutter.push(chunk);
      if (phrase) take(phrase);
      else peek();
    };
    // unplugged, or taken away
    mic.getTracks().forEach((t) => t.addEventListener('ended', () => void run.current?.finish()));
    // the page is left: what was understood stays
    mine.leave = () => {
      const text = sure;
      end();
      if (text) on.current.onEnd(text);
    };
    let ending = false;
    mine.finish = async () => {
      if (ending || over) return;
      ending = true;
      hear = () => {};
      closing();
      setStream(null);
      setState('ending');
      const rest = cutter.flush();
      if (rest) take(rest);
      await last;
      if (over) return;
      const text = sure;
      end();
      on.current.onEnd(text);
    };
    setStream(mic);
    setState('listening');
  }, []);

  return {
    ...{ state, stream, said, start },
    /** Ends it: the last words come, then all of them are given. */
    finish: useCallback(() => void run.current?.finish(), []),
    /** Drops it: the text is as it was. */
    cancel: useCallback(() => run.current?.stop(), []),
    /** The page goes elsewhere: the microphone closes, what was understood is given. */
    leave: useCallback(() => run.current?.leave(), []),
  };
}
export type Dictation = ReturnType<typeof useDictation>;

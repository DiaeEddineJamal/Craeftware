/*
 * The speech engine in a process of its own (D193): sherpa-onnx, on the processor. The platform sends it what was said,
 * it answers with the words. A model takes up to a gigabyte of memory, which ends with this process, and a crash of the
 * engine ends this process only.
 */
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { SpeechModel } from './speech-models.js';

export type SpeechAsk = { id: number; dir: string; kind: SpeechModel['kind']; language: string; samples: Uint8Array };
export type SpeechAnswer = { id: number; text?: string; error?: string };

const RATE = 16_000;
/** Half the processor, four threads at most: the app and the AIs go on beside it. */
const threads = Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2)));
const engine = () => createRequire(import.meta.url)('sherpa-onnx-node');

type Recognizer = (samples: Float32Array) => string;
function load(dir: string, kind: SpeechAsk['kind'], language: string): Recognizer {
  const at = (f: string) => path.join(dir, f);
  const so = engine();
  const common = { tokens: at('tokens.txt'), numThreads: threads, provider: 'cpu', debug: 0 };
  // Nemotron listens more finely than the others
  const featConfig = { sampleRate: RATE, featureDim: kind === 'nemotron' ? 128 : 80 };
  const transducer = {
    ...{ encoder: at('encoder.int8.onnx'), decoder: at('decoder.int8.onnx'), joiner: at('joiner.int8.onnx') },
  };
  if (kind === 'nemotron') {
    const rec = new so.OnlineRecognizer({ featConfig, modelConfig: { ...common, transducer } });
    return (samples) => {
      const s = rec.createStream();
      if (language) s.setOption('language', language);
      s.acceptWaveform({ samples, sampleRate: RATE });
      // it works by blocks: silence after the last word brings that one out
      s.acceptWaveform({ samples: new Float32Array(RATE), sampleRate: RATE });
      s.inputFinished();
      while (rec.isReady(s)) rec.decode(s);
      return String(rec.getResult(s).text ?? '');
    };
  }
  const own = {
    parakeet: { transducer, modelType: 'nemo_transducer' },
    whisper: {
      tokens: at('turbo-tokens.txt'),
      whisper: {
        ...{ encoder: at('turbo-encoder.int8.onnx'), decoder: at('turbo-decoder.int8.onnx') },
        ...{ language, task: 'transcribe' },
      },
    },
    moonshine: { moonshine: { encoder: at('encoder_model.ort'), mergedDecoder: at('decoder_model_merged.ort') } },
  }[kind];
  const rec = new so.OfflineRecognizer({ featConfig, modelConfig: { ...common, ...own } });
  return (samples) => {
    const s = rec.createStream();
    s.acceptWaveform({ samples, sampleRate: RATE });
    rec.decode(s);
    return String(rec.getResult(s).text ?? '');
  };
}

let loaded: { key: string; hear: Recognizer } | null = null;
process.on('message', (m: SpeechAsk) => {
  const send = (a: Omit<SpeechAnswer, 'id'>) => process.send?.({ id: m.id, ...a });
  try {
    const key = [m.dir, m.language].join('|');
    if (loaded?.key !== key) {
      loaded = null;
      loaded = { key, hear: load(m.dir, m.kind, m.language) };
    }
    // sent as 16-bit samples, half the size of what the engine wants
    // (copied: what comes from another process may start at an odd byte)
    const pcm = new Int16Array(m.samples.slice().buffer);
    const samples = Float32Array.from(pcm, (x) => x / 32768);
    if (samples.length) send({ text: loaded.hear(samples).trim() });
    else send({ text: '' });
  } catch (e) {
    loaded = null;
    send({ error: String((e as Error).message ?? e) });
  }
});
process.on('disconnect', () => process.exit());

/*
 * What the microphone gives, cut into phrases at the pauses (DECISIONS.md D193): each goes to the speech model as soon
 * as it is said, so the words come while the person goes on speaking, whatever the model.
 */
export const RATE = 16_000;
/** Seconds: the silence that ends a phrase, the longest phrase, and what is kept from before its first sound. */
const PAUSE = 0.7;
const LONGEST = 24;
const LEAD = 0.3;
/** Less voice than this is a cough or a click. */
const SHORTEST = 0.2;

const loudness = (x: Float32Array) => {
  let n = 0;
  for (const v of x) n += v * v;
  return Math.sqrt(n / Math.max(1, x.length));
};
const join = (list: Float32Array[]) => {
  const out = new Float32Array(list.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of list) {
    out.set(x, at);
    at += x.length;
  }
  return out;
};
const seconds = (list: Float32Array[]) => list.reduce((n, x) => n + x.length, 0) / RATE;

export function createCutter() {
  let lead: Float32Array[] = [];
  let phrase: Float32Array[] | null = null;
  let voiced = 0;
  let quiet = 0;
  // the room's own noise, learnt while nobody speaks
  let floor = 0.004;
  const end = () => {
    const done = phrase && voiced >= SHORTEST ? join(phrase) : null;
    phrase = null;
    [voiced, quiet, lead] = [0, 0, []];
    return done;
  };
  return {
    /** Takes a tenth of a second or so; gives the phrase that just ended. */
    push(chunk: Float32Array): Float32Array | null {
      const loud = loudness(chunk);
      const speaks = loud > Math.max(0.006, floor * 2.5);
      const long = chunk.length / RATE;
      if (!speaks) floor += (loud - floor) * (loud < floor ? 0.5 : 0.05);
      if (!phrase) {
        lead.push(chunk);
        while (lead.length > 1 && seconds(lead.slice(1)) >= LEAD) lead.shift();
        if (!speaks) return null;
        phrase = lead;
        lead = [];
      } else phrase.push(chunk);
      if (speaks) {
        voiced += long;
        quiet = 0;
      } else quiet += long;
      return quiet >= PAUSE || seconds(phrase) >= LONGEST ? end() : null;
    },
    /** The phrase being said, so far. */
    peek: () => (phrase && voiced >= SHORTEST ? join(phrase) : null),
    /** The last one, cut short by the end. */
    flush: end,
  };
}

/** 16-bit samples, as the platform takes them. */
export function pcm(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const out = new Int16Array(samples.length);
  samples.forEach((v, i) => (out[i] = Math.max(-1, Math.min(1, v)) * 32767));
  return new Uint8Array(out.buffer);
}

/** Words put where the caret was, with the spaces a person would type. */
export function placed(before: string, said: string, after: string): string {
  const words = said.trim();
  if (!words) return before + after;
  const open = before && !/[\s([«“"'’-]$/.test(before) ? ' ' : '';
  const close = after && !/^[\s.,;:!?)\]»”"،؛؟]/.test(after) ? ' ' : '';
  return `${before}${open}${words}${close}${after}`;
}

/*
 * The speech models a person can choose from (DECISIONS.md D193): what each one is, what it is good at, and the exact
 * files it is made of. The files are at a fixed revision with their checksums: what is installed is what was looked
 * at. The figures are published ones, not measured here: a computer is not another. `docs/SPEECH.md` says whose.
 */
export type SpeechLocale = 'fr' | 'en' | 'ar';
export type SpeechFile = {
  /** Its name in the repository, and here. */
  name: string;
  size: number;
  /** The SHA-256 of a large file; git's own hash of a small one, all that is published for it. */
  sha256?: string;
  git?: string;
};
export type SpeechModel = {
  id: string;
  name: string;
  by: string;
  license: string;
  /** Its page, for the person. */
  page: string;
  kind: 'nemotron' | 'parakeet' | 'whisper' | 'moonshine';
  /** Languages in all, and the app's own it knows. */
  languages: number;
  knows: SpeechLocale[];
  /** Out of 5, from published benchmarks; `speed` on a processor. `about`: no figure for a processor is published. */
  rating: { overall: number; accuracy: Partial<Record<SpeechLocale, number>>; speed: number; dictation: number };
  about?: true;
  /** The one to take for these of the app's languages. */
  recommended?: SpeechLocale[];
  repo: string;
  revision: string;
  files: SpeechFile[];
};

export const SPEECH_MODELS: SpeechModel[] = [
  // TODO(craeftware): Cohere Transcribe 2 Nano, the most accurate of all, once the engine's next release runs it:
  // support came three days after sherpa-onnx 2.0.4 (docs/SPEECH.md has its files and figures)
  {
    ...{ id: 'parakeet-v3', name: 'Parakeet v3', by: 'NVIDIA', license: 'CC-BY-4.0', kind: 'parakeet' },
    page: 'https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3',
    ...{ languages: 25, knows: ['fr', 'en'], recommended: ['fr', 'en'] },
    rating: { overall: 4.5, accuracy: { fr: 4.5, en: 4.5 }, speed: 5, dictation: 4 },
    repo: 'csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
    revision: '1b9656b62082e659d631466eedad15e7fa75b2e0',
    files: [
      {
        ...{ name: 'encoder.int8.onnx', size: 653312901 },
        sha256: '75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f',
      },
      {
        ...{ name: 'decoder.int8.onnx', size: 11845274 },
        sha256: '0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5',
      },
      {
        ...{ name: 'joiner.int8.onnx', size: 6355277 },
        sha256: 'cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98',
      },
      { name: 'tokens.txt', size: 93939, git: 'fc43e1c723e262df60b70e1919614417162d1fe2' },
    ],
  },
  {
    ...{ id: 'nemotron-3.5', name: 'Nemotron 3.5', by: 'NVIDIA', license: 'OpenMDW-1.1', kind: 'nemotron' },
    page: 'https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b',
    ...{ languages: 34, knows: ['fr', 'en', 'ar'], recommended: ['ar'], about: true },
    rating: { overall: 3.5, accuracy: { fr: 3, en: 3.5, ar: 2.5 }, speed: 4, dictation: 4 },
    repo: 'csukuangfj2/sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11',
    revision: 'ab43d895f5985b1bbab8b6eac8607fcdc05343f3',
    files: [
      {
        ...{ name: 'encoder.int8.onnx', size: 657601403 },
        sha256: '012e9321373af99021415e0b0eb3ec827b4be3153be6f30d9b448fe65e896e68',
      },
      {
        ...{ name: 'decoder.int8.onnx', size: 14978075 },
        sha256: '19f9c98fc6d0a2c33a65a43b36fdb2e914c26c0aa9764be3aebc502a1e982fb0',
      },
      {
        ...{ name: 'joiner.int8.onnx', size: 9504438 },
        sha256: '4101c7c679a0bc30483794b27a059e34e79232aa2068d78d51231a22c8b0d7ce',
      },
      { name: 'tokens.txt', size: 131440, git: '47abb1d1aca744797e38d7abedd980260513976a' },
    ],
  },
  {
    ...{ id: 'whisper-turbo', name: 'Whisper Turbo', by: 'OpenAI', license: 'MIT', kind: 'whisper' },
    page: 'https://huggingface.co/openai/whisper-large-v3-turbo',
    ...{ languages: 99, knows: ['fr', 'en', 'ar'] },
    rating: { overall: 3.5, accuracy: { fr: 4, en: 4, ar: 3 }, speed: 2, dictation: 3 },
    repo: 'csukuangfj/sherpa-onnx-whisper-turbo',
    revision: '2ca6ff69fc878651b770880507669577ac41c2ff',
    files: [
      {
        ...{ name: 'turbo-encoder.int8.onnx', size: 674716297 },
        sha256: 'b02dcdf54f348741e93fe732b67d933c8dcb6735655f710640143081db38878b',
      },
      {
        ...{ name: 'turbo-decoder.int8.onnx', size: 361080764 },
        sha256: '20accd02388482eb3a46bd615631adfdc85e1eb2c7db9ea3f02a40ffe6b81547',
      },
      { name: 'turbo-tokens.txt', size: 816730, git: 'a4edf0b719c10d28cd83f8c294449f99ff5d5dc0' },
    ],
  },
  {
    ...{ id: 'moonshine-base', name: 'Moonshine Base', by: 'Moonshine AI', license: 'MIT', kind: 'moonshine' },
    page: 'https://github.com/moonshine-ai/moonshine',
    ...{ languages: 1, knows: ['en'] },
    rating: { overall: 3, accuracy: { en: 3 }, speed: 4, dictation: 3 },
    repo: 'csukuangfj2/sherpa-onnx-moonshine-base-en-quantized-2026-02-27',
    revision: '8f4d6c58c03d40bcea40043bb7120a878f2bbef6',
    files: [
      {
        ...{ name: 'decoder_model_merged.ort', size: 109424400 },
        sha256: 'd9d7b333af34bc552580576ddcf248a1c6c839e0d3b43b09afb9376ed009899d',
      },
      {
        ...{ name: 'encoder_model.ort', size: 31326816 },
        sha256: '7c66495948d0d08ec1af454cd4b5514862ae6511e94712a60e6d83eaec8dc8cf',
      },
      { name: 'tokens.txt', size: 549350, git: '138e8d16af070f5c615e88cfc5432560c3cbf480' },
    ],
  },
];
export const sizeOf = (m: Pick<SpeechModel, 'files'>) => m.files.reduce((n, f) => n + f.size, 0);

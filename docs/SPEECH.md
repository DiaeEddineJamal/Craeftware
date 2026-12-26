# Speech models: whose figures

The ratings shown beside each dictation model (`apps/platform/server/speech-models.ts`, D193) are ours, out of 5, drawn from what is published. Nothing was measured on Luzi's computer. Read on 2026-12-26.

WER is the share of words wrong: lower is better.

| Model                         | English                                | French            | Arabic    | Speed on a processor                    | Download | Licence     |
| ----------------------------- | -------------------------------------- | ----------------- | --------- | --------------------------------------- | -------- | ----------- |
| Parakeet v3 (NVIDIA)          | 4.84 (FLEURS) [1]; 6.95 (Open ASR) [2] | 4.81 (FLEURS) [1] | no        | about 24 times real time, 4 threads [3] | 672 MB   | CC-BY-4.0   |
| Nemotron 3.5 (NVIDIA)         | 7.99 [4]                               | 9.45 [4]          | 12.13 [4] | none published: estimated               | 682 MB   | OpenMDW-1.1 |
| Whisper Turbo (OpenAI)        | 8.75 [5]                               | 6.74 [5]          | 10.57 [5] | about 2 times real time, 4 threads [3]  | 1,037 MB | MIT         |
| Moonshine Base (Moonshine AI) | 9.99 (Open ASR) [6]                    | no                | no        | 7 to 9 times real time [7]              | 141 MB   | MIT         |

The test sets differ from one source to another, so two figures from different sources do not compare exactly. That is why the ratings are rounded to a half.

- **Accuracy** is per language, from the error rates.
- **Speed** is on a processor, since that is where it runs here.
- **Dictation** weighs punctuation, finding the language alone, short phrases and words invented on silence.
- **Rating** is our whole view for dictating messages, so speed counts nearly as much as accuracy.

Sources:

1. https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano (its FLEURS table)
2. https://huggingface.co/spaces/hf-audio/open_asr_leaderboard
3. https://huggingface.co/leogaudin/sherpa-onnx-nemo-parakeet-ultra-int8
4. https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b (560 ms)
5. https://github.com/TheStageAI/TheWhisper/blob/main/benchmark/README.md
6. https://huggingface.co/moonshine-ai/moonshine-base
7. https://k2-fsa.github.io/sherpa/onnx/

## Waiting: Cohere Transcribe 2 Nano

The best published figures of all: English 3.95, French 4.31, Arabic 4.35 (FLEURS) [1], Apache-2.0, 14 languages, 955 MB. `sherpa-onnx-node` 2.0.4 cannot run it: its decoder fails on every phrase ("in_n_layer_self_k_cache … Got: 0 Expected: 128"). Support was merged into sherpa-onnx on 2026-12-12, after that release; with it comes `language: 'auto'`.

Once a newer `sherpa-onnx-node` is out, add it to `speech-models.ts` and to the engine (`cohereTranscribe: { encoder, decoder, language, usePunct: 1, useItn: 1 }`), hear a phrase of each language with it, and recommend it in the three languages.

- Repository `csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8`, revision `e8087fbfca7657daa7b26e19b91f4c4ce4f366ac`
- `cohere-encoder.int8.onnx`, 754558826 bytes, SHA-256 `7625f9d004119645e2060e4838ac89eeece62b7908d69b210a4d33af56723104`
- `cohere-decoder.int8.onnx`, 199935724 bytes, SHA-256 `2cf352c3c11f894d5bee528a5adbaa66751dd541655996085e3fb0d7a52ed706`
- `tokens.txt`, 207432 bytes, git hash `4ec7dcee311e187c2b43b94372d4578e8c7f1549`

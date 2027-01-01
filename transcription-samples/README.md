# Synthetic offline transcription samples

[简体中文](README.zh-CN.md)

Four short English clips provide a no-recorder smoke suite for offline speech-to-text. Every sentence is newly authored fiction. The audio is synthesized locally; it contains no human recording, user content, account data, or third-party clip.

## Use the fixtures

From the repository root, with Node.js 18 or newer:

```sh
node validate-transcription.mjs
node validate-transcription.mjs --json
npm test
```

No `npm install`, network access, or recorder is needed. Feed each `audio/*.wav` file to the offline transcription engine, then compare its result with `reference` in `manifest.json` or the matching `references/*.txt` file. Keep the app, model, engine, device, run settings, and output in your own local results. This fixture pack does not run ASR or calculate WER, and it does not add transcription fields to the Qwen summary export.

References include punctuation. Each text file contains exactly the manifest reference plus one trailing newline; the newline is not spoken. The validator performs exact reference-file consistency checks but does not normalize ASR output. Document any case, punctuation, or whitespace normalization used by your own comparison.

## Contents

All clips are RIFF/WAVE, 16 kHz, mono, signed PCM16 little-endian. Durations are derived from PCM frame counts and rounded to the nearest millisecond. The manifest contains each sample ID, language, voice, exact reference, duration, and SHA-256 hash.

| Sample ID | Language | Voice | Duration | Reference |
| --- | --- | --- | ---: | --- |
| `en-desk-001` | en-US | slt | 2070 ms | The blue notebook is on the wooden desk. |
| `en-meeting-002` | en-US | rms | 3950 ms | The planning meeting begins at nine thirty on Tuesday morning. |
| `en-order-003` | en-US | slt | 4160 ms | The order contains seventeen green pencils and four red folders. |
| `en-weather-004` | en-US | rms | 4805 ms | A light rain is expected after sunset, so please take an umbrella. |

The dependency-free validator checks RIFF chunk integrity, PCM16/mono/16 kHz fields, non-silent data, frame-derived duration, SHA-256, safe unique sample paths and IDs, required provenance, and exact reference consistency.

## Provenance and regeneration

The committed clips were generated with Flite 2.2-3 (Ubuntu `libflite1`) through FFmpeg 4.4.2-0ubuntu0.22.04.1 and its `lavfi` `flite` source filter, using the bundled `slt` and `rms` voices. The exact command template is recorded in `manifest.json`. No synthesizer binary or voice model is vendored.

For maintainer regeneration only, `node transcription-samples/generate.mjs` requires FFmpeg built with libflite. It rewrites the WAVs, reference files, durations, and hashes. Update the Flite provenance when using a different version. Different builds may produce different waveforms, so review any resulting hash changes rather than treating regeneration as a routine formatting step.

## Limitations

Flite output is robotic and covers only two synthetic US English voices here. These clips do not represent microphone noise, distance, accents, overlapping speakers, code switching, or natural prosody. They are useful for offline pipeline and regression checks, not for certifying general transcription quality or predicting real-world WER. The installed engine has no Chinese voice, so this pack deliberately contains no Chinese audio and does not substitute tones or noise.

## License and redistribution

The newly authored transcripts and generated WAV fixtures are released under **CC0 1.0 Universal**; see `LICENSE.txt`. They may be copied, modified, and redistributed. FFmpeg and Flite remain under their own licenses and are not distributed in this directory. Keeping the manifest and provenance with redistributed clips is encouraged.

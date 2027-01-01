# SNUGOGO Offline AI Benchmarks

[简体中文](README.zh-CN.md)

Measure how quickly a phone can summarize short notes offline and whether it preserves five important facts. The first suite covers local Qwen summaries in compatible SNUGOGO Android builds. The fixtures are fictional. No recorder hardware is needed for this workload. To validate a file or try the sample, you only need Node.js 18+.

**Privacy** — Do not post real reports, recordings, transcripts or account details in public issues. This repository has no submission endpoint. The validator runs locally. The example timings are fictional.

## Files

- `suite.json`: `qwen-policy-v1`, schema version 1, the five cases in app order (`order`, `date`, `price`, `excluded`, `missing`), their source prompts, and expected constraints. `excludedSentences` documents fictional text that must never enter that case's prompt.
- `schema/benchmark-export.schema.json`: JSON Schema 2020-12 for the exact whitelisted export. Every object sets `additionalProperties: false`.
- `validate.mjs`: dependency-free validator and app-result scorer for Node.js 18 or newer.
- `examples/valid-redacted.json`: a complete fictional, schema-valid example.
- `tests/validator.test.mjs`: Node built-in tests, including source-drift checks.

## Run the short test in the app

1. Use an app build that includes the short test and JSON export. Install the model before going offline. Open SNUGOGO's **Local AI summary** screen.
2. Choose an installed on-device model and tap **Run short test** (or **Retest**). Keep the device charged and cool, and leave enough free memory and storage. The app first measures one cold and three warm runs, then evaluates the five synthetic fact cases. A pressure/cancellation result can be partial.
3. Wait for the result. The app gates enabling on all facts passing and an `ok` or `slow` result. Warm-median speed boundaries are `ok` at first output <= 5,000 ms and total <= 20,000 ms, `slow` at <= 10,000 ms and <= 45,000 ms, otherwise `unsuitable`; any single run over 60,000 ms is unsuitable.
4. Tap **Export benchmark** on that model's current test result. Review the displayed JSON carefully before sharing. The app uses a fresh random UUID `submissionId`; do not replace it with a name, email address, account ID, or device ID.
5. Tap **Share / save JSON** to send the exact reviewed JSON through your chosen sharing method, or save that JSON to a file. Do not add generations, transcripts, screenshots with private data, logs, or other fields. Only share a result you are comfortable making available to the suite maintainer.

## Offline transcription fixtures

`transcription-samples/` adds four short, newly authored English TTS clips for no-recorder offline speech-to-text checks. The pack includes exact references, PCM WAV metadata, durations, SHA-256 hashes, synthesis provenance, redistribution terms, and [usage documentation](transcription-samples/README.md). It is separate from the Qwen summary export. Validate it locally with:

```sh
node validate-transcription.mjs
```

## Validate and score

From this directory:

```sh
node validate.mjs /path/to/offline-ai-benchmark-UUID.json
node validate.mjs /path/to/offline-ai-benchmark-UUID.json --json
```

The first command prints validity and a short score; `--json` prints the machine-readable score. Invalid input, unknown/private fields, malformed metrics, fact inconsistencies, wrong suite versions, missing cases, and speed/status mismatches exit nonzero. An optional `--suite /path/to/suite.json` selects another suite definition for forward-compatible tooling, but this validator intentionally knows the `qwen-policy-v1` gating rules.

Try the included example and run tests:

```sh
node validate.mjs examples/valid-redacted.json
npm test
```

No `npm install` is needed.

**Interpretation:** the score is app-measured and self-reported. It checks the export's structure and internal consistency; it does not independently prove what the model generated, on which device, or under which conditions. Raw generations are intentionally excluded for privacy, so independent output-quality verification is impossible from this JSON alone.

## Comparing runs

Close heavy background apps and keep the same power mode. Record the app build, engine, model and quantization locally. Compare the cold start separately from warm medians. Keep platforms and test versions separate. An iOS qualification run can use a different number of calls and is outside the Android export contract. The Qwen export does not contain transcription results; use the separate synthetic transcription fixtures for those input checks. This task does not measure translation, BLE or Wi-Fi throughput.

## Check fixture drift against Android

Normal public tests do not need Android sources. Maintainers can additionally point to an Android checkout or directly to `LlmTasks.java`:

```sh
SNUGOGO_ANDROID_REPO=/path/to/android/checkout npm test
# or
SNUGOGO_LLM_TASKS=/path/to/LlmTasks.java npm test
```

The drift test then parses all five `FIX` rows and `EXCLUDED`, compares exact sentences/order/references and prompt construction, and checks the encoded expected constraints against the Java source. Without either variable that one test is explicitly skipped; all validator tests still run.

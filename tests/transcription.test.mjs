import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { validateTranscriptionSuite } from '../validate-transcription.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const suiteDirectory = join(root, 'transcription-samples');
const manifestPath = join(suiteDirectory, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

function withCopy(run) {
  const directory = mkdtempSync(join(tmpdir(), 'transcription-suite-'));
  try {
    cpSync(suiteDirectory, directory, { recursive: true });
    return run(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function writeManifest(directory, value) {
  writeFileSync(join(directory, 'manifest.json'), `${JSON.stringify(value, null, 2)}\n`);
}

test('committed synthetic transcription samples pass API and CLI validation', () => {
  assert.deepEqual(validateTranscriptionSuite(manifest, suiteDirectory), []);
  const result = spawnSync(process.execPath, [join(root, 'validate-transcription.mjs'), '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.valid, true);
  assert.equal(summary.samples, 4);
  assert.equal(summary.durationMs, manifest.samples.reduce((sum, sample) => sum + sample.durationMs, 0));
});

test('manifest sample IDs and paths must be unique', () => {
  withCopy((directory) => {
    const changed = structuredClone(manifest);
    changed.samples[1].id = changed.samples[0].id;
    writeManifest(directory, changed);
    const errors = validateTranscriptionSuite(changed, directory);
    assert.ok(errors.some((error) => error.includes('duplicates en-desk-001')));
  });
});

test('reference text files must exactly match manifest references', () => {
  withCopy((directory) => {
    const changed = structuredClone(manifest);
    writeFileSync(join(directory, changed.samples[0].referenceFile), 'A different transcript.\n');
    const errors = validateTranscriptionSuite(changed, directory);
    assert.ok(errors.some((error) => error.includes('reference file must exactly equal')));
  });
});

test('audio hashes and PCM WAV format are enforced', () => {
  withCopy((directory) => {
    const wavPath = join(directory, manifest.samples[0].file);
    const wav = readFileSync(wavPath);
    wav[wav.length - 1] ^= 1;
    writeFileSync(wavPath, wav);
    assert.ok(validateTranscriptionSuite(manifest, directory).some((error) => error.includes('SHA-256 mismatch')));

    const changed = structuredClone(manifest);
    const formatOffset = wav.indexOf(Buffer.from('fmt '));
    assert.ok(formatOffset >= 0);
    wav.writeUInt32LE(8000, formatOffset + 12);
    writeFileSync(wavPath, wav);
    changed.samples[0].sha256 = '0'.repeat(64);
    assert.ok(validateTranscriptionSuite(changed, directory).some((error) => error.includes('16000 Hz')));
  });
});

test('manifest durations must match PCM frame counts', () => {
  withCopy((directory) => {
    const changed = structuredClone(manifest);
    changed.samples[0].durationMs += 1;
    writeManifest(directory, changed);
    const errors = validateTranscriptionSuite(changed, directory);
    assert.ok(errors.some((error) => error.includes('durationMs')));
  });
});

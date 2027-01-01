#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const defaultManifest = resolve(here, 'transcription-samples/manifest.json');
const sha256Pattern = /^[0-9a-f]{64}$/;

function safeRelativePath(value) {
  return typeof value === 'string' && value.length > 0 && !value.includes('\\')
    && !value.startsWith('/') && value.split('/').every((part) => part && part !== '.' && part !== '..');
}

export function inspectPcmWav(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) throw new Error('WAV is too short');
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('expected RIFF/WAVE header');
  }
  if (buffer.readUInt32LE(4) + 8 !== buffer.length) throw new Error('RIFF size does not match file size');
  let format;
  let data;
  for (let offset = 12; offset < buffer.length;) {
    if (offset + 8 > buffer.length) throw new Error('truncated WAV chunk header');
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end > buffer.length) throw new Error('truncated WAV chunk data');
    const kind = buffer.toString('ascii', offset, offset + 4);
    if (kind === 'fmt ') {
      if (size < 16) throw new Error('fmt chunk is too short');
      format = {
        encoding: buffer.readUInt16LE(start),
        channels: buffer.readUInt16LE(start + 2),
        sampleRateHz: buffer.readUInt32LE(start + 4),
        byteRate: buffer.readUInt32LE(start + 8),
        blockAlign: buffer.readUInt16LE(start + 12),
        bitsPerSample: buffer.readUInt16LE(start + 14),
      };
    } else if (kind === 'data') {
      if (data) throw new Error('multiple data chunks are not supported');
      data = { start, size };
    }
    offset = end + (size % 2);
  }
  if (!format) throw new Error('missing fmt chunk');
  if (!data) throw new Error('missing data chunk');
  if (format.encoding !== 1 || format.bitsPerSample !== 16) throw new Error('expected signed PCM16 encoding');
  if (format.channels !== 1) throw new Error('expected mono audio');
  if (format.sampleRateHz !== 16000) throw new Error('expected 16000 Hz sample rate');
  if (format.blockAlign !== 2 || format.byteRate !== 32000) throw new Error('inconsistent PCM16 mono format fields');
  if (data.size === 0 || data.size % format.blockAlign !== 0) throw new Error('invalid PCM data size');
  let nonZero = false;
  for (let offset = data.start; offset < data.start + data.size; offset += 2) {
    if (buffer.readInt16LE(offset) !== 0) { nonZero = true; break; }
  }
  if (!nonZero) throw new Error('PCM data is entirely silent');
  const frames = data.size / format.blockAlign;
  return { frames, durationMs: Math.round(frames * 1000 / format.sampleRateHz) };
}

export function validateTranscriptionSuite(manifest, suiteDirectory) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return ['manifest must be an object'];
  if (manifest.schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (manifest.suiteVersion !== 'offline-transcription-synthetic-v1') errors.push('unexpected suiteVersion');
  if (manifest.synthetic !== true) errors.push('synthetic must be true');
  const format = manifest.format;
  if (!format || format.container !== 'RIFF/WAVE' || format.encoding !== 'PCM signed 16-bit little-endian'
      || format.sampleRateHz !== 16000 || format.channels !== 1) {
    errors.push('format must declare 16 kHz mono PCM16 RIFF/WAVE');
  }
  if (!manifest.provenance || !manifest.provenance.engine || !manifest.provenance.fliteVersion
      || !manifest.provenance.ffmpegVersion || !manifest.provenance.license) {
    errors.push('engine, Flite version, FFmpeg version, and license provenance are required');
  }
  if (!Array.isArray(manifest.samples) || manifest.samples.length === 0) {
    errors.push('samples must be a non-empty array');
    return errors;
  }
  const ids = new Set();
  const files = new Set();
  const references = new Set();
  manifest.samples.forEach((sample, index) => {
    const label = `samples[${index}]`;
    if (!sample || typeof sample !== 'object' || Array.isArray(sample)) {
      errors.push(`${label} must be an object`);
      return;
    }
    if (typeof sample.id !== 'string' || !/^[a-z0-9-]+$/.test(sample.id)) errors.push(`${label}.id is invalid`);
    if (ids.has(sample.id)) errors.push(`${label}.id duplicates ${sample.id}`);
    ids.add(sample.id);
    if (typeof sample.language !== 'string' || !/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(sample.language)) {
      errors.push(`${label}.language is invalid`);
    }
    if (!Number.isInteger(sample.durationMs) || sample.durationMs <= 0 || sample.durationMs > 15000) {
      errors.push(`${label}.durationMs must be between 1 and 15000`);
    }
    if (typeof sample.reference !== 'string' || !sample.reference.trim() || sample.reference.length > 500) {
      errors.push(`${label}.reference is invalid`);
    }
    if (!sha256Pattern.test(sample.sha256)) errors.push(`${label}.sha256 must be lowercase SHA-256`);
    if (!safeRelativePath(sample.file) || !sample.file.endsWith('.wav')) errors.push(`${label}.file is not a safe WAV path`);
    if (!safeRelativePath(sample.referenceFile) || !sample.referenceFile.endsWith('.txt')) {
      errors.push(`${label}.referenceFile is not a safe text path`);
    }
    if (files.has(sample.file)) errors.push(`${label}.file duplicates ${sample.file}`);
    if (references.has(sample.referenceFile)) errors.push(`${label}.referenceFile duplicates ${sample.referenceFile}`);
    files.add(sample.file);
    references.add(sample.referenceFile);
    if (sample.file !== `audio/${sample.id}.wav`) errors.push(`${label}.file must match its sample ID`);
    if (sample.referenceFile !== `references/${sample.id}.txt`) errors.push(`${label}.referenceFile must match its sample ID`);
    if (!safeRelativePath(sample.file) || !safeRelativePath(sample.referenceFile)) return;
    const wavPath = resolve(suiteDirectory, sample.file);
    const referencePath = resolve(suiteDirectory, sample.referenceFile);
    const root = resolve(suiteDirectory);
    if (!wavPath.startsWith(`${root}${sep}`) || !referencePath.startsWith(`${root}${sep}`)) {
      errors.push(`${label} paths escape the suite directory`);
      return;
    }
    try {
      const actualReference = readFileSync(referencePath, 'utf8');
      if (actualReference !== `${sample.reference}\n`) errors.push(`${label} reference file must exactly equal reference plus one newline`);
    } catch (error) {
      errors.push(`${label} reference: ${error.message}`);
    }
    try {
      const wav = readFileSync(wavPath);
      const actualHash = createHash('sha256').update(wav).digest('hex');
      if (actualHash !== sample.sha256) errors.push(`${label} SHA-256 mismatch`);
      const actual = inspectPcmWav(wav);
      if (actual.durationMs !== sample.durationMs) {
        errors.push(`${label} durationMs is ${sample.durationMs}, expected ${actual.durationMs}`);
      }
    } catch (error) {
      errors.push(`${label} WAV: ${error.message}`);
    }
  });
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const positional = args.filter((arg) => arg !== '--json');
  if (positional.length > 1) {
    console.error('Usage: node validate-transcription.mjs [manifest.json] [--json]');
    process.exit(2);
  }
  const manifestPath = positional[0] ? resolve(positional[0]) : defaultManifest;
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const suiteDirectory = dirname(manifestPath);
    const errors = validateTranscriptionSuite(manifest, suiteDirectory);
    if (errors.length) {
      console.error(`INVALID: ${manifestPath}`);
      for (const error of errors) console.error(`- ${error}`);
      process.exit(1);
    }
    const durationMs = manifest.samples.reduce((sum, sample) => sum + sample.durationMs, 0);
    const bytes = manifest.samples.reduce((sum, sample) => sum + statSync(resolve(suiteDirectory, sample.file)).size, 0);
    const result = { valid: true, samples: manifest.samples.length, durationMs, audioBytes: bytes };
    if (json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`VALID: ${result.samples} synthetic transcription samples`);
      console.log(`Audio: 16 kHz mono PCM16 WAV; ${(durationMs / 1000).toFixed(3)} seconds; ${bytes} bytes`);
      console.log('SHA-256 hashes, durations, and exact reference transcripts match the manifest.');
    }
  } catch (error) {
    console.error(`INVALID: ${error.message}`);
    process.exit(1);
  }
}

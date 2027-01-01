#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(here, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const ffmpeg = process.env.FFMPEG || 'ffmpeg';

function run(args) {
  const result = spawnSync(ffmpeg, args, { cwd: here, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || `ffmpeg exited ${result.status}`);
  return result.stdout;
}

function pcmFrames(path) {
  const wav = readFileSync(path);
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`${path} is not RIFF/WAVE`);
  }
  for (let offset = 12; offset + 8 <= wav.length;) {
    const size = wav.readUInt32LE(offset + 4);
    if (wav.toString('ascii', offset, offset + 4) === 'data') return size / 2;
    offset += 8 + size + (size % 2);
  }
  throw new Error(`${path} has no PCM data chunk`);
}

const version = run(['-hide_banner', '-version']).split('\n')[0].replace(/^ffmpeg version\s+/, '').split(' ')[0];
manifest.provenance.ffmpegVersion = version;
mkdirSync(join(here, 'audio'), { recursive: true });
mkdirSync(join(here, 'references'), { recursive: true });
for (const sample of manifest.samples) {
  writeFileSync(join(here, sample.referenceFile), `${sample.reference}\n`, 'utf8');
  run([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `flite=textfile=${sample.referenceFile}:voice=${sample.voice}`,
    '-af', 'aresample=16000', '-ar', '16000', '-ac', '1',
    '-c:a', 'pcm_s16le', '-map_metadata', '-1', sample.file,
  ]);
  const wavPath = join(here, sample.file);
  sample.durationMs = Math.round(pcmFrames(wavPath) * 1000 / manifest.format.sampleRateHz);
  sample.sha256 = createHash('sha256').update(readFileSync(wavPath)).digest('hex');
  console.log(`${sample.id}: ${sample.durationMs} ms, ${sample.sha256}`);
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

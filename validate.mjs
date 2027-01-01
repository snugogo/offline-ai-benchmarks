#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const defaultSuitePath = join(here, 'suite.json');
const statuses = ['ok', 'slow', 'unsuitable', 'quality', 'pressure'];
const speeds = ['ok', 'slow', 'unsuitable', 'pressure'];
const reasons = ['engine', 'ram', 'ramUnknown', 'disk', 'headroom', 'lowmem', 'thermal', 'battery', 'crash', 'cancelled', 'slowRun'];
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const metric = (v) => v === null || (Number.isInteger(v) && v >= 0);
const text = (v, max) => typeof v === 'string' && v.length <= max;

function objectFields(value, fields, path, errors) {
  if (!isObject(value)) {
    errors.push(`${path} must be an object`);
    return;
  }
  const allowed = new Set(Object.keys(fields));
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) errors.push(`${path}.${key} is not allowed (private or unknown fields must be removed)`);
  }
  for (const [key, check] of Object.entries(fields)) {
    if (!Object.hasOwn(value, key)) errors.push(`${path}.${key} is required`);
    else if (!check(value[key])) errors.push(`${path}.${key} has an invalid value`);
  }
}

/** Validate the exact export shape plus qwen-policy-v1 internal consistency. */
export function validateBenchmark(value, suite) {
  const errors = [];
  objectFields(value, {
    schemaVersion: (v) => v === 1,
    suiteVersion: (v) => v === suite.suiteVersion,
    submissionId: (v) => typeof v === 'string' && uuidV4.test(v),
    app: isObject,
    model: isObject,
    status: (v) => v === null || statuses.includes(v),
    speed: (v) => v === null || speeds.includes(v),
    reason: (v) => v === null || reasons.includes(v),
    timingsMs: isObject,
    promptTokens: metric,
    generatedTokens: metric,
    peakMiB: metric,
    facts: isObject,
    device: isObject,
    synthetic: (v) => v === true,
  }, '$', errors);
  if (!isObject(value)) return errors;

  objectFields(value.app, {
    id: (v) => text(v, 160), version: (v) => text(v, 64), build: (v) => text(v, 64),
  }, '$.app', errors);
  objectFields(value.model, {
    publicId: (v) => text(v, 160), quantization: (v) => text(v, 32), contextTokens: metric, engine: (v) => text(v, 160),
  }, '$.model', errors);
  objectFields(value.timingsMs, {
    load: metric, coldFirst: metric, coldTotal: metric, warmFirst: metric, warmTotal: metric,
  }, '$.timingsMs', errors);
  objectFields(value.device, {
    manufacturer: (v) => text(v, 80), model: (v) => text(v, 80), soc: (v) => text(v, 120),
    androidRelease: (v) => text(v, 32), androidSdk: metric, ramClassGB: metric,
  }, '$.device', errors);
  objectFields(value.facts, {
    passed: (v) => Number.isInteger(v) && v >= 0,
    total: (v) => Number.isInteger(v) && v >= 0,
    results: Array.isArray,
  }, '$.facts', errors);
  if (!isObject(value.facts) || !Array.isArray(value.facts.results)) return errors;

  if (value.facts.results.length > 64) errors.push('$.facts.results has more than 64 entries');
  value.facts.results.forEach((fact, i) => objectFields(fact, {
    id: (v) => text(v, 64) && /^[a-z0-9_-]+$/i.test(v), ok: (v) => typeof v === 'boolean',
  }, `$.facts.results[${i}]`, errors));
  if (errors.length) return errors;

  const ids = value.facts.results.map((fact) => fact.id);
  const expectedIds = suite.cases.map((item) => item.id);
  let cursor = 0;
  for (const id of ids) {
    const at = expectedIds.indexOf(id, cursor);
    if (at < 0) {
      errors.push(`$.facts.results contains an unknown, duplicate, or out-of-order case: ${id}`);
      break;
    }
    cursor = at + 1;
  }
  const passed = value.facts.results.filter((fact) => fact.ok).length;
  if (value.facts.passed !== passed) errors.push(`$.facts.passed is ${value.facts.passed}, expected ${passed}`);
  if (value.status === 'pressure') {
    const earlyPressure = value.facts.total === 0 && ids.length === 0;
    const interruptedRun = value.facts.total === expectedIds.length && ids.length <= expectedIds.length;
    if (!earlyPressure && !interruptedRun) {
      errors.push(`pressure facts must be total=0 with no results, or total=${expectedIds.length} with an ordered prefix`);
    }
    if (value.speed !== null && value.speed !== 'pressure') errors.push('pressure status requires null or pressure speed');
  } else {
    if (value.facts.total !== expectedIds.length) errors.push(`$.facts.total is ${value.facts.total}, expected ${expectedIds.length}`);
    if (ids.length !== expectedIds.length) errors.push(`non-pressure exports must contain all ${expectedIds.length} suite cases in order`);
    if (value.speed === null || value.speed === 'pressure') errors.push('completed status requires ok, slow, or unsuitable speed');
    if (ids.length === expectedIds.length) {
      const expectedStatus = passed === expectedIds.length ? value.speed : 'quality';
      if (value.status !== expectedStatus) errors.push(`$.status is ${value.status}, expected ${expectedStatus} from facts and speed`);
    }
  }

  const { warmFirst, warmTotal } = value.timingsMs;
  if (value.speed && value.speed !== 'pressure' && warmFirst !== null && warmTotal !== null && value.reason !== 'slowRun') {
    const measuredSpeed = warmFirst <= 5000 && warmTotal <= 20000 ? 'ok'
      : warmFirst <= 10000 && warmTotal <= 45000 ? 'slow' : 'unsuitable';
    if (value.speed !== measuredSpeed) errors.push(`$.speed is ${value.speed}, expected ${measuredSpeed} from warm timing medians`);
  }
  return errors;
}

export function scoreBenchmark(value) {
  return {
    suiteVersion: value.suiteVersion,
    submissionId: value.submissionId,
    appMeasured: true,
    independentlyVerified: false,
    status: value.status,
    speed: value.speed,
    factsPassed: value.facts.passed,
    factsTotal: value.facts.total,
    factsRatio: value.facts.total ? value.facts.passed / value.facts.total : null,
    warmFirstMs: value.timingsMs.warmFirst,
    warmTotalMs: value.timingsMs.warmTotal,
    peakMiB: value.peakMiB,
    eligibleByAppGate: value.status === 'ok' || value.status === 'slow',
  };
}

function usage() {
  return 'Usage: node validate.mjs <export.json> [--suite <suite.json>] [--json]';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const suiteFlag = args.indexOf('--suite');
  const positional = args.filter((arg, i) => arg !== '--json' && arg !== '--suite' && args[i - 1] !== '--suite');
  const file = positional[0];
  const suitePath = suiteFlag >= 0 ? args[suiteFlag + 1] : defaultSuitePath;
  if (!file || !suitePath || positional.length !== 1) {
    console.error(usage());
    process.exit(2);
  }
  try {
    const suite = JSON.parse(readFileSync(suitePath, 'utf8'));
    const value = JSON.parse(readFileSync(file, 'utf8'));
    const errors = validateBenchmark(value, suite);
    if (errors.length) {
      console.error(`INVALID: ${file}`);
      for (const error of errors) console.error(`- ${error}`);
      process.exit(1);
    }
    const score = scoreBenchmark(value);
    if (json) console.log(JSON.stringify({ valid: true, score }, null, 2));
    else {
      console.log(`VALID: ${file}`);
      console.log(`App-reported facts: ${score.factsPassed}/${score.factsTotal}; speed: ${score.speed}; status: ${score.status}`);
      console.log('Self-reported by the app; raw generations are absent, so model output is not independently verified.');
    }
  } catch (error) {
    console.error(`INVALID: ${error.message}`);
    process.exit(1);
  }
}

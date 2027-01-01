import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { validateBenchmark, scoreBenchmark } from '../validate.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const suite = read('suite.json');
const example = read('examples/valid-redacted.json');
const copy = () => structuredClone(example);

test('valid redacted example passes and has a deterministic app-reported score', () => {
  assert.deepEqual(validateBenchmark(example, suite), []);
  assert.deepEqual(scoreBenchmark(example), {
    suiteVersion: 'qwen-policy-v1', submissionId: example.submissionId,
    appMeasured: true, independentlyVerified: false, status: 'ok', speed: 'ok',
    factsPassed: 5, factsTotal: 5, factsRatio: 1, warmFirstMs: 900,
    warmTotalMs: 7000, peakMiB: 730, eligibleByAppGate: true,
  });
});

test('schema rejects additional properties at every object level', () => {
  const schema = read('schema/benchmark-export.schema.json');
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'object') {
      assert.equal(node.additionalProperties, false);
      assert.deepEqual(Object.keys(node.properties).sort(), [...node.required].sort());
    }
    for (const value of Object.values(node)) visit(value);
  };
  visit(schema);
  assert.equal(schema.properties.suiteVersion.const, 'qwen-policy-v1');
  assert.equal(schema.properties.schemaVersion.const, 1);
});

test('malformed types and metrics fail', () => {
  const value = copy();
  value.timingsMs.warmFirst = 1.5;
  value.facts.passed = -1;
  value.synthetic = false;
  const errors = validateBenchmark(value, suite);
  assert.ok(errors.some((e) => e.includes('warmFirst')));
  assert.ok(errors.some((e) => e.includes('facts.passed')));
  assert.ok(errors.some((e) => e.includes('synthetic')));
});

test('extra and private fields fail closed at top level and nested levels', () => {
  const value = copy();
  value.accountId = 'private';
  value.rawGenerations = ['private'];
  value.device.serial = 'private';
  value.facts.results[0].text = 'private';
  const errors = validateBenchmark(value, suite);
  assert.ok(errors.some((e) => e.includes('accountId')));
  assert.ok(errors.some((e) => e.includes('rawGenerations')));
  assert.ok(errors.some((e) => e.includes('device.serial')));
  assert.ok(errors.some((e) => e.includes('results[0].text')));
});

test('inconsistent fact counts, case order, and status fail', () => {
  const value = copy();
  value.facts.results[2].ok = false;
  value.facts.passed = 5;
  const errors = validateBenchmark(value, suite);
  assert.ok(errors.some((e) => e.includes('expected 4')));
  value.facts.passed = 4;
  assert.ok(validateBenchmark(value, suite).some((e) => e.includes('expected quality')));
  const reordered = copy();
  [reordered.facts.results[0], reordered.facts.results[1]] = [reordered.facts.results[1], reordered.facts.results[0]];
  assert.ok(validateBenchmark(reordered, suite).some((e) => e.includes('out-of-order')));
});

test('wrong suite and missing cases fail', () => {
  const wrong = copy();
  wrong.suiteVersion = 'other-suite';
  assert.ok(validateBenchmark(wrong, suite).some((e) => e.includes('suiteVersion')));
  const missing = copy();
  missing.facts.results.pop();
  assert.ok(validateBenchmark(missing, suite).some((e) => e.includes('all 5')));
});

test('speed medians must agree with the Android gate', () => {
  const value = copy();
  value.timingsMs.warmTotal = 21000;
  assert.ok(validateBenchmark(value, suite).some((e) => e.includes('expected slow')));
  value.speed = 'slow';
  value.status = 'slow';
  assert.deepEqual(validateBenchmark(value, suite), []);
});

test('early pressure accepts total zero with no fact results', () => {
  const value = copy();
  value.status = 'pressure';
  value.speed = null;
  value.reason = 'thermal';
  value.facts = { passed: 0, total: 0, results: [] };
  assert.deepEqual(validateBenchmark(value, suite), []);
});

test('interrupted pressure accepts total five with any ordered fact prefix', () => {
  for (let length = 0; length <= 5; length++) {
    const value = copy();
    value.status = 'pressure';
    value.speed = 'pressure';
    value.reason = 'cancelled';
    value.facts.results = value.facts.results.slice(0, length);
    value.facts.total = 5;
    value.facts.passed = length;
    assert.deepEqual(validateBenchmark(value, suite), [], `prefix length ${length}`);
  }
});

test('pressure rejects result-count totals and results with early total zero', () => {
  const invalidTotal = copy();
  invalidTotal.status = 'pressure';
  invalidTotal.speed = 'pressure';
  invalidTotal.reason = 'thermal';
  invalidTotal.facts.results = invalidTotal.facts.results.slice(0, 2);
  invalidTotal.facts.total = 2;
  invalidTotal.facts.passed = 2;
  assert.ok(validateBenchmark(invalidTotal, suite).some((e) => e.includes('pressure facts')));

  const earlyWithResults = copy();
  earlyWithResults.status = 'pressure';
  earlyWithResults.speed = null;
  earlyWithResults.reason = 'thermal';
  earlyWithResults.facts.total = 0;
  assert.ok(validateBenchmark(earlyWithResults, suite).some((e) => e.includes('pressure facts')));
});

test('malformed JSON exits nonzero without a stack trace', () => {
  const result = spawnSync(process.execPath, [join(root, 'validate.mjs'), join(root, 'suite.json')], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^INVALID:/);
  assert.ok(!result.stderr.includes('\n    at '));
});

const javaPath = process.env.SNUGOGO_LLM_TASKS
  || (process.env.SNUGOGO_ANDROID_REPO ? join(process.env.SNUGOGO_ANDROID_REPO, 'android/app/src/cardLab/java/com/aihwstack/airecorder/LlmTasks.java') : null);
test('suite fixtures and constraints match authoritative LlmTasks.java', { skip: !javaPath || !existsSync(javaPath) ? 'set SNUGOGO_LLM_TASKS or SNUGOGO_ANDROID_REPO to run drift check' : false }, () => {
  const java = readFileSync(javaPath, 'utf8');
  const fixtures = [];
  const fixtureBlock = java.match(/static final String\[\]\[\] FIX=\{([\s\S]*?)\n \};/);
  assert.ok(fixtureBlock, 'FIX block found');
  for (const match of fixtureBlock[1].matchAll(/\{"(order|date|price|excluded|missing)","((?:\\.|[^"\\])*)","([\d,]+)"\}/g)) {
    fixtures.push({ id: match[1], sentences: JSON.parse(`"${match[2]}"`).split('|'), refs: match[3].split(',').map(Number) });
  }
  assert.equal(fixtures.length, 5);
  assert.deepEqual(suite.cases.map(({ id, sourceSentences, expectedSourceRefs }) => ({ id, sentences: sourceSentences, refs: expectedSourceRefs })), fixtures);
  assert.equal(JSON.parse(java.match(/static final String EXCLUDED=("(?:\\.|[^"\\])*");/)[1]), suite.cases.find((c) => c.id === 'excluded').excludedSentences[0]);
  for (const item of suite.cases) {
    const english = item.id === 'price';
    const expectedPrompt = `${english ? 'Task: meeting summary' : '任务：会议摘要'}\n${item.sourceSentences.map((s, i) => `[${i + 1}] ${s}`).join('\n')}`;
    assert.equal(item.sourcePrompt, expectedPrompt);
    const expected = item.expected;
    for (const key of ['requiredPatterns', 'forbiddenLinePatterns', 'forbiddenPatterns']) {
      for (const pattern of expected[key] || []) assert.ok(java.includes(JSON.stringify(pattern)), `${item.id} ${key} drifted: ${pattern}`);
    }
    for (const key of ['requiredLiterals', 'forbiddenLiterals']) {
      for (const literal of expected[key] || []) assert.ok(java.includes(JSON.stringify(literal)), `${item.id} ${key} drifted: ${literal}`);
    }
  }
  assert.ok(java.includes('if(line.contains("周三发货")&&!line.contains("取消"))return false'));
  assert.ok(java.includes('line.contains("19")&&line.toLowerCase(Locale.ROOT).contains("approved")&&!NEG.matcher(line).find()'));
  assert.ok(java.includes('Pattern.CASE_INSENSITIVE').valueOf());
});

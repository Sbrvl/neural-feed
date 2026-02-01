import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'vitest';
import { BENCH_OPTIONS, expectWithinBudget } from '../perf-budget';
import { createTopicClassifier } from './classifier';

/** Spec section 18: at most 1 ms per text once the model is loaded (no percentile named). */
const BUDGET_MS = 1;

const ROOT = join(import.meta.dirname, '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path));
const readJson = (path: string): unknown => JSON.parse(read(path).toString('utf8'));
const texts = read('../docs/evals/topics.jsonl')
  .toString('utf8')
  .trim()
  .split('\n')
  .map((line) => (JSON.parse(line) as { text: string }).text);

const classifier = createTopicClassifier({
  loadAssets: () => {
    const model = read('public/models/topic-model.bin');
    return Promise.resolve({
      model: model.buffer.slice(model.byteOffset, model.byteOffset + model.byteLength),
      tokenizer: readJson('public/models/topic-tokenizer.json'),
      head: readJson('public/models/topic-head.json'),
    });
  },
  detectLanguage: () => Promise.resolve({ languages: [{ language: 'en', percentage: 99 }] }),
});

test('the classifier labels a text within budget once loaded', BENCH_OPTIONS, async ({ bench }) => {
  // The model loads once per worker life, off the measured path.
  await classifier.classify(texts[0] ?? '');
  let next = 0;
  const { latency } = await bench('classify one text', async () => {
    await classifier.classify(texts[next++ % texts.length] ?? '');
  }).run({ retainSamples: true, iterations: 1_000 });
  expectWithinBudget('classify-one-text', latency, { ms: BUDGET_MS, on: 'median' });
});

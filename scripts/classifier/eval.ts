/**
 * Scores the shipped classifier (model, tokenizer and head from extension/public/models) once on
 * the test split and on the realistic split, and prints the markdown report kept in
 * docs/evals.md. Model choices are made on dev (pnpm bench, pnpm build:head), never here.
 *
 *   pnpm eval
 */
import { performance } from 'node:perf_hooks';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { TOPICS } from '../../extension/src/core/taxonomy.ts';
import { MODEL_DIR, MODEL_FILE, TOKENIZER_FILE } from './build-model.ts';
import { LABELS, loadDataset } from './dataset.ts';
import { predictTopic } from '../../extension/src/classifier/topics.ts';
import { score } from './evaluate.ts';
import { HEAD_FILE, loadShippedClassifier } from './shipped.ts';

const { examples, hash } = await loadDataset();
const loadStart = performance.now();
const { embedder, head } = await loadShippedClassifier();
const loadMs = performance.now() - loadStart;
if (!head.model.endsWith(hash)) {
  throw new Error(`The head was built from another dataset (${head.model}); run pnpm build:head`);
}

const embedSplit = (split: string) =>
  examples
    .filter((example) => example.split === split)
    .map((example) => ({ ...example, vector: embedder.embed(example.text) }));
const test = embedSplit('test');
const realistic = embedSplit('realistic');
const predict = (vector: Float32Array | null) => predictTopic(vector, head).topic;
const timedStart = performance.now();
for (const example of examples) embedder.embed(example.text);
const perTextMs = (performance.now() - timedStart) / examples.length;
const scores = score(test, predict);
const realisticScores = score(realistic, predict);

const sizes = await Promise.all(
  [MODEL_FILE, TOKENIZER_FILE, HEAD_FILE].map(
    async (file) => (await stat(join(MODEL_DIR, file))).size,
  ),
);
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const short = (label: string) => label.split('_')[0]?.slice(0, 5) ?? label;
const label = (id: string) =>
  id in TOPICS ? TOPICS[id as keyof typeof TOPICS].label : 'Unclassified';

const lines = [
  `Model \`${head.model}\`, threshold ${head.threshold}.`,
  '',
  '| Metric | Value |',
  '|---|--:|',
  `| Test accuracy (${test.length} items) | ${pct(scores.accuracy)} |`,
  `| Test macro-F1 (25 classes) | ${scores.macroF1.toFixed(3)} |`,
  `| Realistic accuracy (${realistic.length} items) | ${pct(realisticScores.accuracy)} |`,
  `| Bundled size (model, tokenizer, head) | ${sizes.map((b) => (b / 1e6).toFixed(2)).join(' + ')} MB |`,
  `| Load time in Node | ${loadMs.toFixed(0)} ms |`,
  `| Per-text latency in Node | ${perTextMs.toFixed(3)} ms |`,
  '',
  '| Topic | F1 |',
  '|---|--:|',
  ...LABELS.map((id) => `| ${label(id)} | ${scores.f1[id].toFixed(2)} |`),
  '',
  'Confusion matrix (rows: actual, columns: predicted; blank is 0):',
  '',
  `| | ${LABELS.map(short).join(' | ')} |`,
  `|---|${LABELS.map(() => '--:').join('|')}|`,
  ...LABELS.map(
    (actual) =>
      `| ${short(actual)} | ${LABELS.map((p) => scores.confusion[actual][p] || '').join(' | ')} |`,
  ),
];
process.stdout.write(lines.join('\n') + '\n');

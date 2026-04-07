/**
 * Scores the shipped classifier (model, tokenizer and centroids from extension/public/models) on
 * the test split and prints the markdown report kept in docs/evals.md.
 *
 *   pnpm eval
 */
import { performance } from 'node:perf_hooks';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { TOPICS } from '../../extension/src/core/taxonomy.ts';
import { MODEL_DIR, MODEL_FILE, TOKENIZER_FILE } from './build-model.ts';
import { LABELS, loadDataset } from './dataset.ts';
import { score } from './evaluate.ts';
import { CENTROIDS_FILE, loadShippedClassifier } from './shipped.ts';

const { examples, hash } = await loadDataset();
const loadStart = performance.now();
const { embedder, centroids } = await loadShippedClassifier();
const loadMs = performance.now() - loadStart;
if (!centroids.model.endsWith(hash)) {
  throw new Error(
    `Centroids were built from another dataset (${centroids.model}); run pnpm build:centroids`,
  );
}

const test = examples.filter((example) => example.split === 'test');
const embedded = test.map((example) => ({ ...example, vector: embedder.embed(example.text) }));
const timedStart = performance.now();
for (const example of examples) embedder.embed(example.text);
const perTextMs = (performance.now() - timedStart) / examples.length;
const scores = score(embedded, centroids);

const sizes = await Promise.all(
  [MODEL_FILE, TOKENIZER_FILE, CENTROIDS_FILE].map(
    async (file) => (await stat(join(MODEL_DIR, file))).size,
  ),
);
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const short = (label: string) => label.split('_')[0]?.slice(0, 5) ?? label;
const label = (id: string) =>
  id in TOPICS ? TOPICS[id as keyof typeof TOPICS].label : 'Unclassified';

const lines = [
  `Model \`${centroids.model}\`, ${test.length} test items, threshold ${centroids.threshold}.`,
  '',
  '| Metric | Value |',
  '|---|--:|',
  `| Accuracy | ${pct(scores.accuracy)} |`,
  `| Macro-F1 (25 classes) | ${scores.macroF1.toFixed(3)} |`,
  `| Bundled size (model, tokenizer, centroids) | ${sizes.map((b) => (b / 1e6).toFixed(2)).join(' + ')} MB |`,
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

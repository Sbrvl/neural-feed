/**
 * Fits topic centroids on the train split with the shipped model, tunes the unclassified
 * threshold on dev, and writes extension/public/models/topic-centroids.json. Run after
 * `pnpm build:model` or any change to docs/evals/topics.jsonl.
 */
import { join } from 'node:path';
import type { CentroidsAsset } from '../../extension/src/classifier/topics.ts';
import { writeOutput } from '../lib/files.ts';
import { MODEL_DIR } from './build-model.ts';
import { loadDataset } from './dataset.ts';
import { fitAndScore } from './evaluate.ts';
import { BUNDLED_MODEL } from './models.ts';
import { CENTROIDS_FILE, loadShippedEmbedder } from './shipped.ts';

const round = (values: Iterable<number>) => Array.from(values, (x) => Math.round(x * 1e6) / 1e6);

const { examples, hash } = await loadDataset();
const embedder = await loadShippedEmbedder();
const model = `${BUNDLED_MODEL.name}-${BUNDLED_MODEL.dims}d-int8-topics-${hash}`;
const fitted = fitAndScore(
  examples.map((example) => ({ ...example, vector: embedder.embed(example.text) })),
  embedder.dim,
  model,
);
const asset: CentroidsAsset = {
  model,
  threshold: Math.round(fitted.centroids.threshold * 1e6) / 1e6,
  center: round(fitted.centroids.center),
  centroids: Object.fromEntries(
    fitted.centroids.topics.map((topic, i) => [topic, round(fitted.centroids.vectors[i] ?? [])]),
  ) as CentroidsAsset['centroids'],
};
await writeOutput(join(MODEL_DIR, CENTROIDS_FILE), JSON.stringify(asset) + '\n');
process.stderr.write(
  `${model}: threshold ${asset.threshold}, dev macro-F1 ${fitted.dev.macroF1.toFixed(3)}, test accuracy ${fitted.test.accuracy.toFixed(3)}\n`,
);

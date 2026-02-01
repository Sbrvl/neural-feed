/**
 * Trains the softmax topic head on the train split with the shipped model, picks its
 * regularisation and unclassified threshold on dev, and writes
 * extension/public/models/topic-head.json. Run after `pnpm build:model` or any change to
 * docs/evals/topics.jsonl.
 */
import { join } from 'node:path';
import type { TopicHeadAsset } from '../../extension/src/classifier/topics.ts';
import { writeOutput } from '../lib/files.ts';
import { MODEL_DIR } from './build-model.ts';
import { loadDataset } from './dataset.ts';
import { fitHead } from './evaluate.ts';
import { BUNDLED_MODEL } from './models.ts';
import { HEAD_FILE, loadShippedEmbedder } from './shipped.ts';

const round = (values: Iterable<number>) => Array.from(values, (x) => Math.round(x * 1e5) / 1e5);

const { examples, hash } = await loadDataset();
const embedder = await loadShippedEmbedder();
const model = `${BUNDLED_MODEL.name}-${BUNDLED_MODEL.dims}d-int8-softmax-${hash}`;
const { head, config, dev } = fitHead(
  examples.map((example) => ({ ...example, vector: embedder.embed(example.text) })),
  embedder.dim,
  model,
);
const asset: TopicHeadAsset = {
  model,
  threshold: head.threshold,
  center: round(head.center),
  labels: [...head.labels],
  weights: head.weights.map(round),
};
await writeOutput(join(MODEL_DIR, HEAD_FILE), JSON.stringify(asset) + '\n');
process.stderr.write(
  `${model}: l2 ${config.l2}, threshold ${head.threshold}, dev accuracy ${dev.accuracy.toFixed(3)}, dev macro-F1 ${dev.macroF1.toFixed(3)}\n`,
);

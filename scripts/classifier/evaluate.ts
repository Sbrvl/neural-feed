import { TOPIC_IDS, UNCLASSIFIED } from '../../extension/src/core/taxonomy.ts';
import type { TopicId } from '../../extension/src/core/domain.ts';
import { dot, normalize } from '../../extension/src/classifier/model.ts';
import { centered, predictTopic, type TopicHead } from '../../extension/src/classifier/topics.ts';
import { LABELS, type Example } from './dataset.ts';

export type Embedded = Example & { vector: Float32Array | null };
export type Predict = (vector: Float32Array | null) => TopicId;

export interface Scores {
  n: number;
  accuracy: number;
  macroF1: number;
  f1: Record<TopicId, number>;
  /** confusion[actual][predicted] */
  confusion: Record<TopicId, Record<TopicId, number>>;
}

export function score(examples: readonly Embedded[], predict: Predict): Scores {
  const confusion = Object.fromEntries(
    LABELS.map((actual) => [actual, Object.fromEntries(LABELS.map((p) => [p, 0]))]),
  ) as Scores['confusion'];
  let correct = 0;
  for (const example of examples) {
    const topic = predict(example.vector);
    confusion[example.topic][topic] += 1;
    if (topic === example.topic) correct += 1;
  }
  const f1 = Object.fromEntries(
    LABELS.map((label) => {
      const tp = confusion[label][label];
      const predicted = LABELS.reduce((total, actual) => total + confusion[actual][label], 0);
      const actual = LABELS.reduce((total, p) => total + confusion[label][p], 0);
      return [label, tp === 0 ? 0 : (2 * tp) / (predicted + actual)];
    }),
  ) as Record<TopicId, number>;
  const macroF1 = LABELS.reduce((total, label) => total + f1[label], 0) / LABELS.length;
  return { n: examples.length, accuracy: correct / examples.length, macroF1, f1, confusion };
}

export const bySplit = (embedded: readonly Embedded[], split: Example['split']) =>
  embedded.filter((example) => example.split === split);

/** The mean of the train vectors: the common direction the head removes. */
export function fitCenter(train: readonly Embedded[], dim: number): Float32Array {
  const vectors = train.flatMap(({ vector }) => (vector ? [vector] : []));
  const center = new Float32Array(dim);
  for (const vector of vectors) vector.forEach((x, j) => (center[j] = (center[j] ?? 0) + x));
  return center.map((x) => x / vectors.length);
}

/** The threshold from `candidates` with the best dev macro-F1; ties go to the lower one. */
export function tuneThreshold(
  dev: readonly Embedded[],
  candidates: readonly number[],
  predictAt: (threshold: number) => Predict,
): { threshold: number; macroF1: number } {
  let best = { threshold: candidates[0] ?? 0, macroF1: -1 };
  for (const threshold of [...candidates].sort((a, b) => a - b)) {
    const { macroF1 } = score(dev, predictAt(threshold));
    if (macroF1 > best.macroF1) best = { threshold, macroF1 };
  }
  return best;
}

export interface SoftmaxConfig {
  l2: number;
  epochs: number;
}

/** The grid searched on dev; more epochs kept helping up to 2,000 on this data. */
export const SOFTMAX_GRID: readonly SoftmaxConfig[] = [
  { l2: 1e-5, epochs: 2000 },
  { l2: 1e-4, epochs: 2000 },
  { l2: 1e-3, epochs: 2000 },
];
const LEARNING_RATE = 2.5;

/**
 * Multinomial logistic regression by full-batch gradient descent on centred unit vectors, every
 * label (unclassified included) a class. Deterministic: weights start at zero.
 */
export function trainSoftmax(
  train: readonly Embedded[],
  dim: number,
  center: Float32Array,
  { l2, epochs }: SoftmaxConfig,
): Float32Array[] {
  const rows = train.flatMap((example) =>
    example.vector
      ? [{ x: centered(example.vector, center), y: LABELS.indexOf(example.topic) }]
      : [],
  );
  const weights = LABELS.map(() => new Float32Array(dim + 1));
  const grad = LABELS.map(() => new Float64Array(dim + 1));
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (const g of grad) g.fill(0);
    for (const { x, y } of rows) {
      const logits = weights.map((w) => dot(x, w) + (w[dim] ?? 0));
      const max = Math.max(...logits);
      const exps = logits.map((logit) => Math.exp(logit - max));
      const total = exps.reduce((sum, e) => sum + e, 0);
      exps.forEach((e, k) => {
        const g = grad[k];
        if (!g) return;
        const delta = e / total - (k === y ? 1 : 0);
        for (let j = 0; j < dim; j++) g[j] = (g[j] ?? 0) + delta * (x[j] ?? 0);
        g[dim] = (g[dim] ?? 0) + delta;
      });
    }
    weights.forEach((w, k) => {
      const g = grad[k];
      if (!g) return;
      for (let j = 0; j <= dim; j++) {
        const decay = j < dim ? l2 * (w[j] ?? 0) : 0;
        w[j] = (w[j] ?? 0) - LEARNING_RATE * ((g[j] ?? 0) / rows.length + decay);
      }
    });
  }
  return weights;
}

export interface FittedHead {
  head: TopicHead;
  config: SoftmaxConfig;
  dev: Scores;
}

/** Trains the softmax grid on train and keeps the configuration and threshold best on dev. */
export function fitHead(embedded: readonly Embedded[], dim: number, model: string): FittedHead {
  const train = bySplit(embedded, 'train');
  const dev = bySplit(embedded, 'dev');
  const center = fitCenter(train, dim);
  let best: FittedHead | undefined;
  for (const config of SOFTMAX_GRID) {
    const base = {
      model,
      center,
      labels: LABELS,
      weights: trainSoftmax(train, dim, center, config),
    };
    const thresholds = Array.from({ length: 46 }, (_, i) => i / 50);
    const { threshold, macroF1 } = tuneThreshold(
      dev,
      thresholds,
      (t) => (vector) => predictTopic(vector, { ...base, threshold: t }).topic,
    );
    if (!best || macroF1 > best.dev.macroF1) {
      const head = { ...base, threshold };
      best = { head, config, dev: score(dev, (vector) => predictTopic(vector, head).topic) };
    }
  }
  if (!best) throw new Error('Empty softmax grid');
  return best;
}

/** The centroid baseline from the first version, for comparison: cosine to topic means. */
export function fitCentroidBaseline(embedded: readonly Embedded[], dim: number): { dev: Scores } {
  const train = bySplit(embedded, 'train');
  const center = fitCenter(train, dim);
  const centroids = TOPIC_IDS.map((topic) => {
    const sum = new Float32Array(dim);
    for (const { vector } of train.filter((example) => example.topic === topic)) {
      if (vector) centered(vector, center).forEach((x, j) => (sum[j] = (sum[j] ?? 0) + x));
    }
    return normalize(sum);
  });
  const predictAt =
    (threshold: number): Predict =>
    (vector) => {
      if (!vector) return UNCLASSIFIED;
      const x = centered(vector, center);
      let best = 0;
      const sims = centroids.map((c) => dot(x, c));
      sims.forEach((s, i) => {
        if (s > (sims[best] ?? -Infinity)) best = i;
      });
      return (sims[best] ?? -1) >= threshold ? (TOPIC_IDS[best] ?? UNCLASSIFIED) : UNCLASSIFIED;
    };
  const dev = bySplit(embedded, 'dev');
  const { threshold } = tuneThreshold(
    dev,
    Array.from({ length: 41 }, (_, i) => i / 50 - 0.2),
    predictAt,
  );
  return { dev: score(dev, predictAt(threshold)) };
}

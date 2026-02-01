import { TOPIC_IDS, type ClassifiedTopicId } from '../../extension/src/core/taxonomy.ts';
import type { TopicId } from '../../extension/src/core/domain.ts';
import { normalize } from '../../extension/src/classifier/model.ts';
import {
  centered,
  nearestTopic,
  type TopicCentroids,
} from '../../extension/src/classifier/topics.ts';
import { LABELS, type Example } from './dataset.ts';

export type Embedded = Example & { vector: Float32Array | null };

/** The mean train vector as the center, and the normalised mean of each topic's centered vectors. */
export function fitCentroids(
  train: readonly Embedded[],
  dim: number,
): { center: Float32Array; centroids: Map<ClassifiedTopicId, Float32Array> } {
  const vectors = train.flatMap((example) => (example.vector ? [example] : []));
  const center = new Float32Array(dim);
  for (const { vector } of vectors)
    vector?.forEach((x, j) => (center[j] = (center[j] ?? 0) + x / vectors.length));
  const centroids = new Map<ClassifiedTopicId, Float32Array>();
  for (const topic of TOPIC_IDS) {
    const sum = new Float32Array(dim);
    for (const { vector } of vectors.filter((example) => example.topic === topic)) {
      if (vector) centered(vector, center).forEach((x, j) => (sum[j] = (sum[j] ?? 0) + x));
    }
    centroids.set(topic, normalize(sum));
  }
  return { center, centroids };
}

export interface Scores {
  accuracy: number;
  macroF1: number;
  f1: Record<TopicId, number>;
  /** confusion[actual][predicted] */
  confusion: Record<TopicId, Record<TopicId, number>>;
}

export function score(examples: readonly Embedded[], centroids: TopicCentroids): Scores {
  const confusion = Object.fromEntries(
    LABELS.map((actual) => [actual, Object.fromEntries(LABELS.map((p) => [p, 0]))]),
  ) as Scores['confusion'];
  let correct = 0;
  for (const example of examples) {
    const { topic } = nearestTopic(example.vector, centroids);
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
  return { accuracy: correct / examples.length, macroF1, f1, confusion };
}

/**
 * The threshold with the best dev macro-F1 (unclassified counted as a class). Candidates are the
 * dev items' own top similarities; ties go to the lower threshold, which classifies more.
 */
export function tuneThreshold(
  dev: readonly Embedded[],
  base: Omit<TopicCentroids, 'threshold'>,
): number {
  const open = { ...base, threshold: -1 };
  const candidates = [
    -1,
    ...dev.map((example) => nearestTopic(example.vector, open).similarity),
  ].sort((a, b) => a - b);
  let best = { threshold: -1, macroF1: -1 };
  for (const threshold of candidates) {
    const { macroF1 } = score(dev, { ...base, threshold });
    if (macroF1 > best.macroF1) best = { threshold, macroF1 };
  }
  return best.threshold;
}

export interface Fitted {
  centroids: TopicCentroids;
  dev: Scores;
  test: Scores;
  /** Test accuracy on topical items with the threshold off: the centroids alone. */
  topicalTop1: number;
}

export function fitAndScore(embedded: readonly Embedded[], dim: number, model: string): Fitted {
  const split = (name: Example['split']) => embedded.filter((example) => example.split === name);
  const { center, centroids: fitted } = fitCentroids(split('train'), dim);
  const base = { model, center, topics: [...fitted.keys()], vectors: [...fitted.values()] };
  const centroids = { ...base, threshold: tuneThreshold(split('dev'), base) };
  const topical = split('test').filter((example) => example.topic !== 'unclassified');
  return {
    centroids,
    dev: score(split('dev'), centroids),
    test: score(split('test'), centroids),
    topicalTop1: score(topical, { ...base, threshold: -1 }).accuracy,
  };
}

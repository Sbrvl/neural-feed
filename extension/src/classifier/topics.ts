import { z } from 'zod';
import { TopicIdSchema, type TopicId } from '@neuralfeed/core/domain';
import { TOPIC_IDS, UNCLASSIFIED } from '@neuralfeed/core/taxonomy';
import { dot, normalize } from './model';

/**
 * A softmax linear head over the centred embedding, trained on the labelled train split with
 * `unclassified` as a class of its own; the confidence threshold is tuned on dev.
 */
export const TopicHeadAssetSchema = z.object({
  /** Stored on each item as `topicModel`, so items can be reclassified after an upgrade. */
  model: z.string().min(1).max(64),
  /** Below this probability for the best class, text is unclassified. */
  threshold: z.number().min(0).max(1),
  /** The mean train embedding. Static embeddings share a large common direction; removing it
   * before the head spreads the topics apart. */
  center: z.array(z.number()),
  /** One class per row of `weights`: every topic and `unclassified`, each once. */
  labels: z.array(TopicIdSchema),
  /** Per class, `dim` weights followed by the bias. */
  weights: z.array(z.array(z.number())),
});
export type TopicHeadAsset = z.infer<typeof TopicHeadAssetSchema>;

export interface TopicHead {
  model: string;
  threshold: number;
  center: Float32Array;
  labels: readonly TopicId[];
  weights: readonly Float32Array[];
}

export interface TopicPrediction {
  topic: TopicId;
  /** The head's probability for the best class, or 0 when nothing could be embedded. */
  confidence: number;
}

export function toTopicHead(asset: TopicHeadAsset, dim: number): TopicHead {
  const expected = [...TOPIC_IDS, UNCLASSIFIED].sort();
  if (asset.center.length !== dim) {
    throw new Error(`Center has ${asset.center.length} dims, not ${dim}`);
  }
  if (JSON.stringify([...asset.labels].sort()) !== JSON.stringify(expected)) {
    throw new Error('The head must have one class per topic and one for unclassified');
  }
  if (asset.weights.length !== asset.labels.length) throw new Error('One weight row per class');
  const weights = asset.weights.map((row, i) => {
    if (row.length !== dim + 1) {
      throw new Error(`Class ${asset.labels[i] ?? i} has ${row.length} weights, not ${dim + 1}`);
    }
    return Float32Array.from(row);
  });
  return {
    model: asset.model,
    threshold: asset.threshold,
    center: Float32Array.from(asset.center),
    labels: asset.labels,
    weights,
  };
}

/** The embedding minus the center, at unit length. */
export function centered(embedding: Float32Array, center: Float32Array): Float32Array {
  return normalize(embedding.map((x, j) => x - (center[j] ?? 0)));
}

/** Class probabilities for a centred unit vector, in `head.labels` order. */
export function probabilities(features: Float32Array, weights: readonly Float32Array[]): number[] {
  const logits = weights.map((row) => dot(features, row) + (row[features.length] ?? 0));
  const max = Math.max(...logits);
  const exps = logits.map((logit) => Math.exp(logit - max));
  const total = exps.reduce((sum, x) => sum + x, 0);
  return exps.map((x) => x / total);
}

/** The most probable class, or unclassified when that class is not probable enough. */
export function predictTopic(embedding: Float32Array | null, head: TopicHead): TopicPrediction {
  if (!embedding) return { topic: UNCLASSIFIED, confidence: 0 };
  const probs = probabilities(centered(embedding, head.center), head.weights);
  let best = 0;
  probs.forEach((p, i) => {
    if (p > (probs[best] ?? 0)) best = i;
  });
  const confidence = probs[best] ?? 0;
  const topic = head.labels[best] ?? UNCLASSIFIED;
  return { topic: confidence >= head.threshold ? topic : UNCLASSIFIED, confidence };
}

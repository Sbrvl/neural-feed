import { z } from 'zod';
import type { TopicId } from '../core/domain';
import { TOPIC_IDS, UNCLASSIFIED, type ClassifiedTopicId } from '../core/taxonomy';
import { dot, normalize } from './model';

/** Topic centroids built from the labelled train split, and the threshold tuned on dev. */
export const CentroidsAssetSchema = z.object({
  /** Stored on each item as `topicModel`, so items can be reclassified after an upgrade. */
  model: z.string().min(1).max(64),
  /** Below this cosine similarity to every centroid, text is unclassified. */
  threshold: z.number().min(-1).max(1),
  /** The mean train embedding. Static embeddings share a large common direction; removing it
   * before comparing spreads the topics apart. */
  center: z.array(z.number()),
  centroids: z.record(z.enum(TOPIC_IDS), z.array(z.number())),
});
export type CentroidsAsset = z.infer<typeof CentroidsAssetSchema>;

export interface TopicCentroids {
  model: string;
  threshold: number;
  center: Float32Array;
  topics: readonly ClassifiedTopicId[];
  vectors: readonly Float32Array[];
}

export interface TopicPrediction {
  topic: TopicId;
  /** Cosine similarity to the nearest centroid, or 0 when nothing could be embedded. */
  similarity: number;
}

export function toTopicCentroids(asset: CentroidsAsset, dim: number): TopicCentroids {
  if (asset.center.length !== dim) {
    throw new Error(`Center has ${asset.center.length} dims, not ${dim}`);
  }
  // The schema's enum-keyed record is exhaustive, so every topic has a centroid.
  const topics = TOPIC_IDS;
  const vectors = topics.map((topic) => {
    const values = asset.centroids[topic];
    if (values.length !== dim) {
      throw new Error(`Centroid ${topic} has ${values.length} dims, not ${dim}`);
    }
    return Float32Array.from(values);
  });
  return {
    model: asset.model,
    threshold: asset.threshold,
    center: Float32Array.from(asset.center),
    topics,
    vectors,
  };
}

/** The embedding minus the center, at unit length. */
export function centered(embedding: Float32Array, center: Float32Array): Float32Array {
  return normalize(embedding.map((x, j) => x - (center[j] ?? 0)));
}

/** Cosine similarities of an embedding to every centroid, in `centroids.topics` order. */
export function similarities(embedding: Float32Array, centroids: TopicCentroids): number[] {
  const vector = centered(embedding, centroids.center);
  return centroids.vectors.map((centroid) => dot(vector, centroid));
}

/** The nearest centroid's topic, or unclassified below the threshold. */
export function nearestTopic(
  embedding: Float32Array | null,
  centroids: TopicCentroids,
): TopicPrediction {
  if (!embedding) return { topic: UNCLASSIFIED, similarity: 0 };
  let best = -Infinity;
  let topic: TopicId = UNCLASSIFIED;
  similarities(embedding, centroids).forEach((similarity, index) => {
    if (similarity > best) {
      best = similarity;
      topic = centroids.topics[index] ?? UNCLASSIFIED;
    }
  });
  return best >= centroids.threshold
    ? { topic, similarity: best }
    : { topic: UNCLASSIFIED, similarity: best };
}

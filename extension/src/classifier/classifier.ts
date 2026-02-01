import { UNCLASSIFIED } from '@neuralfeed/core/taxonomy';
import { isConfidentlyNotEnglish, type DetectLanguage } from './language';
import { parseEmbeddingMatrix, StaticEmbedder, TokenizerAssetSchema } from './model';
import {
  predictTopic,
  TopicHeadAssetSchema,
  toTopicHead,
  type TopicHead,
  type TopicPrediction,
} from './topics';

/** The three bundled files, as loaded but not yet parsed. */
export interface ClassifierAssets {
  model: ArrayBuffer;
  tokenizer: unknown;
  head: unknown;
}

export interface TopicClassification extends TopicPrediction {
  /** The classifier build, stored with the item as `topicModel`. */
  model: string;
}

export interface TopicClassifier {
  classify(text: string): Promise<TopicClassification>;
}

export interface TopicClassifierDeps {
  loadAssets: () => Promise<ClassifierAssets>;
  detectLanguage: DetectLanguage;
}

interface Loaded {
  embedder: StaticEmbedder;
  head: TopicHead;
}

export function parseClassifierAssets(assets: ClassifierAssets): Loaded {
  const embedder = new StaticEmbedder(
    parseEmbeddingMatrix(assets.model),
    TokenizerAssetSchema.parse(assets.tokenizer),
  );
  const head = toTopicHead(TopicHeadAssetSchema.parse(assets.head), embedder.dim);
  return { embedder, head };
}

/**
 * Classifies text in memory; the text is never kept (D22). The assets load on first use and stay
 * for the worker's lifetime. A failed load is not cached, so the next call tries again.
 */
export function createTopicClassifier({
  loadAssets,
  detectLanguage,
}: TopicClassifierDeps): TopicClassifier {
  let loading: Promise<Loaded> | undefined;
  const load = () => {
    loading ??= loadAssets()
      .then(parseClassifierAssets)
      .catch((error: unknown) => {
        loading = undefined;
        throw error;
      });
    return loading;
  };

  return {
    async classify(text) {
      const trimmed = text.trim();
      const [{ embedder, head }, language] = await Promise.all([
        load(),
        trimmed ? detectLanguage(trimmed) : undefined,
      ]);
      if (!language || isConfidentlyNotEnglish(language)) {
        return { topic: UNCLASSIFIED, confidence: 0, model: head.model };
      }
      return { ...predictTopic(embedder.embed(trimmed), head), model: head.model };
    },
  };
}

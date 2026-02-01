import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseClassifierAssets } from '../../extension/src/classifier/classifier.ts';
import {
  parseEmbeddingMatrix,
  StaticEmbedder,
  TokenizerAssetSchema,
} from '../../extension/src/classifier/model.ts';
import { MODEL_DIR, MODEL_FILE, TOKENIZER_FILE } from './build-model.ts';

export const CENTROIDS_FILE = 'topic-centroids.json';

const readBuffer = async (file: string) => {
  const bytes = await readFile(join(MODEL_DIR, file));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
const readJson = async (file: string): Promise<unknown> =>
  JSON.parse(await readFile(join(MODEL_DIR, file), 'utf8'));

/** The embedder exactly as the extension ships it. */
export async function loadShippedEmbedder(): Promise<StaticEmbedder> {
  return new StaticEmbedder(
    parseEmbeddingMatrix(await readBuffer(MODEL_FILE)),
    TokenizerAssetSchema.parse(await readJson(TOKENIZER_FILE)),
  );
}

/** The embedder and centroids exactly as the extension ships them. */
export async function loadShippedClassifier() {
  return parseClassifierAssets({
    model: await readBuffer(MODEL_FILE),
    tokenizer: await readJson(TOKENIZER_FILE),
    centroids: await readJson(CENTROIDS_FILE),
  });
}

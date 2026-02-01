import { z } from 'zod';
import { WordPieceTokenizer } from './wordpiece';

/**
 * A static embedding model (model2vec): one vector per token, mean-pooled and L2-normalised.
 * The matrix ships int8-quantised with one float32 scale per row (see scripts/classifier).
 *
 * Binary layout, little-endian: magic "NFSE", u32 format version, u32 rows, u32 dim,
 * f32 scales[rows], i8 values[rows * dim].
 */
export const MODEL_FORMAT_VERSION = 1;
const MAGIC = 0x4553464e; // "NFSE" read as a little-endian u32
const HEADER_BYTES = 16;

export const TokenizerAssetSchema = z.object({
  /** The source model and its Hugging Face revision, for provenance. */
  source: z.string().min(1),
  continuingSubwordPrefix: z.string(),
  maxInputCharsPerWord: z.number().int().positive(),
  /** model2vec truncates the text to this many characters before tokenising... */
  maxChars: z.number().int().positive(),
  /** ...and the ids to this many tokens. */
  maxTokens: z.number().int().positive(),
  vocab: z.array(z.string().min(1)).min(1),
});
export type TokenizerAsset = z.infer<typeof TokenizerAssetSchema>;

export interface EmbeddingMatrix {
  rows: number;
  dim: number;
  scales: Float32Array;
  values: Int8Array;
}

export function parseEmbeddingMatrix(buffer: ArrayBuffer): EmbeddingMatrix {
  if (buffer.byteLength < HEADER_BYTES) throw new Error('Model asset is truncated');
  const header = new DataView(buffer, 0, HEADER_BYTES);
  if (header.getUint32(0, true) !== MAGIC) throw new Error('Model asset has the wrong magic');
  const version = header.getUint32(4, true);
  if (version !== MODEL_FORMAT_VERSION) throw new Error(`Unsupported model format ${version}`);
  const rows = header.getUint32(8, true);
  const dim = header.getUint32(12, true);
  const expected = HEADER_BYTES + rows * 4 + rows * dim;
  if (rows === 0 || dim === 0 || buffer.byteLength !== expected) {
    throw new Error(`Model asset is ${buffer.byteLength} bytes, expected ${expected}`);
  }
  return {
    rows,
    dim,
    scales: new Float32Array(buffer, HEADER_BYTES, rows),
    values: new Int8Array(buffer, HEADER_BYTES + rows * 4, rows * dim),
  };
}

export class StaticEmbedder {
  readonly dim: number;
  private readonly tokenizer: WordPieceTokenizer;

  constructor(
    private readonly matrix: EmbeddingMatrix,
    private readonly asset: TokenizerAsset,
  ) {
    if (asset.vocab.length !== matrix.rows) {
      throw new Error(`Tokenizer has ${asset.vocab.length} pieces, model ${matrix.rows} rows`);
    }
    this.dim = matrix.dim;
    this.tokenizer = new WordPieceTokenizer(asset);
  }

  tokenize(text: string): number[] {
    const { maxChars, maxTokens } = this.asset;
    // Python slices code points; text.length counts UTF-16 units, so it is an upper bound.
    const clipped = text.length > maxChars ? Array.from(text).slice(0, maxChars).join('') : text;
    return this.tokenizer.encode(clipped).slice(0, maxTokens);
  }

  /** The unit-length mean of the token vectors, or null when no token is known. */
  embed(text: string): Float32Array | null {
    const ids = this.tokenize(text);
    if (ids.length === 0) return null;
    const { dim, scales, values } = this.matrix;
    const sum = new Float32Array(dim);
    for (const id of ids) {
      const scale = scales[id] ?? 0;
      const offset = id * dim;
      for (let j = 0; j < dim; j++) sum[j] = (sum[j] ?? 0) + (values[offset + j] ?? 0) * scale;
    }
    // The mean's 1/n cancels in the normalisation.
    return normalize(sum);
  }
}

/** Scales `vector` to unit length in place; a zero vector is returned unchanged. */
export function normalize(vector: Float32Array): Float32Array {
  let squares = 0;
  for (const x of vector) squares += x * x;
  const norm = Math.sqrt(squares);
  if (norm > 0) for (let j = 0; j < vector.length; j++) vector[j] = (vector[j] ?? 0) / norm;
  return vector;
}

export function dot(a: Float32Array, b: Float32Array): number {
  let total = 0;
  for (let j = 0; j < a.length; j++) total += (a[j] ?? 0) * (b[j] ?? 0);
  return total;
}

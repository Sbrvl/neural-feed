/**
 * Downloads a potion static-embedding model once, keeps the Latin-script vocabulary, optionally
 * keeps only the leading (highest-variance PCA) dimensions, quantises each row to int8 with its own
 * scale, and writes the binary matrix and a trimmed tokenizer for the extension.
 *
 *   pnpm build:model                 the bundled model, into extension/public/models
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MODEL_FORMAT_VERSION, type TokenizerAsset } from '../../extension/src/classifier/model.ts';
import { cachedDownload, EXTENSION_DIR, writeOutput } from '../lib/files.ts';
import { BUNDLED_MODEL, STATIC_MODELS, type StaticModelName } from './models.ts';

export const MODEL_DIR = join(EXTENSION_DIR, 'public', 'models');
export const MODEL_FILE = 'topic-model.bin';
export const TOKENIZER_FILE = 'topic-tokenizer.json';

export interface BuildOptions {
  model: StaticModelName;
  /** Keep this many leading dimensions; potion matrices are PCA-ordered. */
  dims: number;
}

export interface BuiltModel {
  binary: Uint8Array;
  tokenizer: TokenizerAsset;
  originalRows: number;
  rows: number;
  dims: number;
}

/** A piece is kept when every character is Latin or script-neutral (digits, punctuation). */
const LATIN_PIECE = /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+$/u;
/** model2vec's default `max_length`, in tokens. */
const MAX_TOKENS = 512;

interface HfTokenizer {
  normalizer: {
    type: string;
    clean_text: boolean;
    handle_chinese_chars: boolean;
    strip_accents: boolean | null;
    lowercase: boolean;
  };
  pre_tokenizer: { type: string };
  model: {
    type: string;
    continuing_subword_prefix: string;
    max_input_chars_per_word: number;
    vocab: Record<string, number>;
  };
  added_tokens: { content: string; special: boolean }[];
}

/** The runtime only implements BERT-style WordPiece; refuse anything else loudly. */
function checkSupported(tokenizer: HfTokenizer): void {
  const { normalizer: n, pre_tokenizer: pre, model } = tokenizer;
  const supported =
    n.type === 'BertNormalizer' &&
    n.clean_text &&
    n.handle_chinese_chars &&
    n.lowercase &&
    n.strip_accents !== false &&
    pre.type === 'BertPreTokenizer' &&
    model.type === 'WordPiece';
  if (!supported) throw new Error('Only lowercase BERT WordPiece tokenizers are supported');
}

function readSafetensorsMatrix(bytes: Uint8Array): {
  rows: number;
  dim: number;
  data: Float32Array;
} {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = Number(view.getBigUint64(0, true));
  const header = JSON.parse(
    new TextDecoder().decode(bytes.subarray(8, 8 + headerLength)),
  ) as Record<string, { dtype: string; shape: [number, number]; data_offsets: [number, number] }>;
  const tensor = header.embeddings;
  if (tensor?.dtype !== 'F32' || tensor.shape.length !== 2) {
    throw new Error('Expected a 2-D F32 "embeddings" tensor');
  }
  const [rows, dim] = tensor.shape;
  const [start, end] = tensor.data_offsets;
  const body = bytes.slice(8 + headerLength + start, 8 + headerLength + end);
  return { rows, dim, data: new Float32Array(body.buffer, body.byteOffset, rows * dim) };
}

/** model2vec truncates text to `max_length * median_token_length` characters. */
function medianLength(pieces: readonly string[]): number {
  const lengths = pieces.map((piece) => Array.from(piece).length).sort((a, b) => a - b);
  const mid = lengths.length >> 1;
  const median =
    lengths.length % 2 === 1
      ? (lengths[mid] ?? 0)
      : ((lengths[mid - 1] ?? 0) + (lengths[mid] ?? 0)) / 2;
  return Math.trunc(median);
}

export async function buildStaticModel({ model, dims }: BuildOptions): Promise<BuiltModel> {
  const source = STATIC_MODELS[model];
  const fetchFile = (file: keyof typeof source.files) =>
    cachedDownload(
      `https://huggingface.co/${source.repo}/resolve/${source.revision}/${file}`,
      `hf/${source.repo}/${source.revision}/${file}`,
      source.files[file],
    );
  const [weights, tokenizerBytes] = await Promise.all([
    fetchFile('model.safetensors'),
    fetchFile('tokenizer.json'),
  ]);
  const tokenizer = JSON.parse(new TextDecoder().decode(tokenizerBytes)) as HfTokenizer;
  checkSupported(tokenizer);

  const pieces: string[] = [];
  for (const [piece, id] of Object.entries(tokenizer.model.vocab)) pieces[id] = piece;
  const matrix = readSafetensorsMatrix(weights);
  if (matrix.rows !== pieces.length) {
    throw new Error(`${matrix.rows} embedding rows for ${pieces.length} vocabulary pieces`);
  }
  if (dims < 1 || dims > matrix.dim) throw new Error(`dims must be in 1..${matrix.dim}`);

  const special = new Set(tokenizer.added_tokens.filter((t) => t.special).map((t) => t.content));
  const kept = pieces.flatMap((piece, id) =>
    !special.has(piece) && LATIN_PIECE.test(piece) ? [id] : [],
  );

  const scalesBytes = kept.length * 4;
  const binary = new Uint8Array(16 + scalesBytes + kept.length * dims);
  const header = new DataView(binary.buffer);
  binary.set(new TextEncoder().encode('NFSE'), 0);
  header.setUint32(4, MODEL_FORMAT_VERSION, true);
  header.setUint32(8, kept.length, true);
  header.setUint32(12, dims, true);
  const scales = new Float32Array(binary.buffer, 16, kept.length);
  const values = new Int8Array(binary.buffer, 16 + scalesBytes, kept.length * dims);
  kept.forEach((id, row) => {
    const offset = id * matrix.dim;
    let maxAbs = 0;
    for (let j = 0; j < dims; j++)
      maxAbs = Math.max(maxAbs, Math.abs(matrix.data[offset + j] ?? 0));
    const scale = maxAbs / 127;
    scales[row] = scale;
    if (scale === 0) return;
    for (let j = 0; j < dims; j++) {
      values[row * dims + j] = Math.round((matrix.data[offset + j] ?? 0) / scale);
    }
  });

  return {
    binary,
    tokenizer: {
      source: `${source.repo}@${source.revision}`,
      continuingSubwordPrefix: tokenizer.model.continuing_subword_prefix,
      maxInputCharsPerWord: tokenizer.model.max_input_chars_per_word,
      maxChars: MAX_TOKENS * medianLength(pieces),
      maxTokens: MAX_TOKENS,
      vocab: kept.map((id) => pieces[id] ?? ''),
    },
    originalRows: matrix.rows,
    rows: kept.length,
    dims,
  };
}

async function main(): Promise<void> {
  const built = await buildStaticModel({ model: BUNDLED_MODEL.name, dims: BUNDLED_MODEL.dims });
  await writeOutput(join(MODEL_DIR, MODEL_FILE), built.binary);
  await writeOutput(join(MODEL_DIR, TOKENIZER_FILE), JSON.stringify(built.tokenizer) + '\n');
  process.stderr.write(`kept ${built.rows} of ${built.originalRows} pieces, ${built.dims} dims\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();

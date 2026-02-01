/**
 * Benchmarks candidate topic models on docs/evals/topics.jsonl: a softmax head (and the centroid
 * baseline) trained on train, tuned and scored on dev, plus size, load time and per-text latency
 * in Node. The model is chosen from these dev scores; the test split is scored once, for the
 * shipped model only, by pnpm eval.
 *
 *   pnpm bench        prints a markdown table and writes docs/evals/topic-benchmark.json
 *
 * Needs uv (for the Python-only multilingual model) and downloads every model once into the cache.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { env, pipeline } from '@huggingface/transformers';
import {
  parseEmbeddingMatrix,
  StaticEmbedder,
  TokenizerAssetSchema,
} from '../../extension/src/classifier/model.ts';
import { CACHE_DIR, REPO_ROOT, writeOutput } from '../lib/files.ts';
import { buildStaticModel } from './build-model.ts';
import { loadDataset, type Example } from './dataset.ts';
import { fitCentroidBaseline, fitHead, type Embedded } from './evaluate.ts';
import type { StaticModelName } from './models.ts';

interface Measured {
  vectors: (Float32Array | null)[];
  dim: number;
  bytes: number;
  gzipBytes: number | null;
  loadMs: number | null;
  latencyMs: number | null;
  runtime: string;
}

const now = () => performance.now();

function timePerText(texts: readonly string[], run: (text: string) => void): number {
  for (const text of texts.slice(0, 20)) run(text);
  const start = now();
  for (const text of texts) run(text);
  return (now() - start) / texts.length;
}

async function measureStatic(
  texts: string[],
  model: StaticModelName,
  dims: number,
): Promise<Measured> {
  const built = await buildStaticModel({ model, dims });
  const tokenizerJson = JSON.stringify(built.tokenizer);
  const binary = built.binary.slice().buffer;
  const start = now();
  const embedder = new StaticEmbedder(
    parseEmbeddingMatrix(binary),
    TokenizerAssetSchema.parse(JSON.parse(tokenizerJson)),
  );
  const loadMs = now() - start;
  return {
    vectors: texts.map((text) => embedder.embed(text)),
    dim: dims,
    bytes: built.binary.length + tokenizerJson.length,
    gzipBytes: gzipSync(built.binary).length + gzipSync(tokenizerJson).length,
    loadMs,
    latencyMs: timePerText(texts, (text) => embedder.embed(text)),
    runtime: 'TypeScript, int8',
  };
}

async function hubFileSize(repo: string, revision: string, path: string): Promise<number> {
  const response = await fetch(
    `https://huggingface.co/api/models/${repo}/tree/${revision}?recursive=true`,
  );
  if (!response.ok) throw new Error(`${repo}: HTTP ${response.status}`);
  const files = (await response.json()) as { path: string; size: number }[];
  const match = files.find((entry) => entry.path === path);
  if (!match) throw new Error(`${repo} has no ${path}`);
  return match.size;
}

async function measurePython(
  examples: Example[],
  repo: string,
  revision: string,
): Promise<Measured> {
  const out = join(CACHE_DIR, 'bench', `${repo.replace('/', '_')}-${revision}.json`);
  await mkdir(join(CACHE_DIR, 'bench'), { recursive: true });
  const result = spawnSync('pnpm', ['reference', 'embed', `${repo}@${revision}`, out], {
    cwd: join(REPO_ROOT, 'scripts'),
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error(`Python reference failed for ${repo}`);
  const byId = JSON.parse(await readFile(out, 'utf8')) as Record<string, number[]>;
  const vectors = examples.map(({ id }) => {
    const values = byId[id];
    if (!values) throw new Error(`No embedding for ${id}`);
    return values.every((x) => x === 0) ? null : Float32Array.from(values);
  });
  return {
    vectors,
    dim: vectors.find((v) => v)?.length ?? 0,
    bytes: await hubFileSize(repo, revision, 'model.safetensors'),
    gzipBytes: null,
    loadMs: null,
    latencyMs: null,
    runtime: 'Python model2vec, float32',
  };
}

async function measureTransformers(
  texts: string[],
  repo: string,
  revision: string,
  dtype: 'fp32' | 'q8',
): Promise<Measured> {
  env.cacheDir = join(CACHE_DIR, 'transformers');
  const options = { dtype, revision } as const;
  await pipeline('feature-extraction', repo, options); // downloads once, so the timing below is a load
  const start = now();
  const extract = await pipeline('feature-extraction', repo, options);
  const loadMs = now() - start;
  const embed = async (text: string) =>
    Float32Array.from(
      (await extract(text, { pooling: 'mean', normalize: true })).data as Float32Array,
    );
  const vectors: Float32Array[] = [];
  for (const text of texts.slice(0, 20)) await embed(text);
  const timed = now();
  for (const text of texts) vectors.push(await embed(text));
  const latencyMs = (now() - timed) / texts.length;
  const file = dtype === 'fp32' ? 'onnx/model.onnx' : 'onnx/model_quantized.onnx';
  return {
    vectors,
    dim: vectors[0]?.length ?? 0,
    bytes: await hubFileSize(repo, revision, file),
    gzipBytes: null,
    loadMs,
    latencyMs,
    runtime: `transformers.js (ONNX, ${dtype})`,
  };
}

const MINILM = {
  repo: 'Xenova/all-MiniLM-L6-v2',
  revision: '751bff37182d3f1213fa05d7196b954e230abad9',
};
const MULTILINGUAL = {
  repo: 'minishlab/potion-multilingual-128M',
  revision: '73908c3438cf03b6a01bcb9611d62b23d0726f08',
};

const CANDIDATES: { name: string; measure: (examples: Example[]) => Promise<Measured> }[] = [
  { name: 'potion-base-8M', measure: (e) => measureStatic(texts(e), 'potion-base-8M', 256) },
  {
    name: 'potion-base-8M, first 192 dims',
    measure: (e) => measureStatic(texts(e), 'potion-base-8M', 192),
  },
  { name: 'potion-base-4M', measure: (e) => measureStatic(texts(e), 'potion-base-4M', 128) },
  { name: 'potion-base-2M', measure: (e) => measureStatic(texts(e), 'potion-base-2M', 64) },
  {
    name: 'potion-multilingual-128M',
    measure: (e) => measurePython(e, MULTILINGUAL.repo, MULTILINGUAL.revision),
  },
  {
    name: 'all-MiniLM-L6-v2',
    measure: (e) => measureTransformers(texts(e), MINILM.repo, MINILM.revision, 'fp32'),
  },
  {
    name: 'all-MiniLM-L6-v2, int8',
    measure: (e) => measureTransformers(texts(e), MINILM.repo, MINILM.revision, 'q8'),
  },
];

function texts(examples: Example[]): string[] {
  return examples.map((example) => example.text);
}

const pct = (x: number) => (100 * x).toFixed(1);
const mb = (bytes: number | null) => (bytes === null ? 'n/a' : (bytes / 1e6).toFixed(1) + ' MB');
const ms = (x: number | null, digits: number) => (x === null ? 'n/a' : x.toFixed(digits));

async function main(): Promise<void> {
  const { examples, hash } = await loadDataset();
  const rows = [];
  for (const candidate of CANDIDATES) {
    const measured = await candidate.measure(examples);
    const embedded: Embedded[] = examples.map((example, i) => ({
      ...example,
      vector: measured.vectors[i] ?? null,
    }));
    const fitted = fitHead(embedded, measured.dim, candidate.name);
    const baseline = fitCentroidBaseline(embedded, measured.dim);
    rows.push({
      name: candidate.name,
      runtime: measured.runtime,
      dim: measured.dim,
      devAccuracy: fitted.dev.accuracy,
      devMacroF1: fitted.dev.macroF1,
      centroidDevMacroF1: baseline.dev.macroF1,
      l2: fitted.config.l2,
      threshold: fitted.head.threshold,
      bytes: measured.bytes,
      gzipBytes: measured.gzipBytes,
      loadMs: measured.loadMs,
      latencyMs: measured.latencyMs,
    });
    process.stderr.write(`${candidate.name}: dev accuracy ${pct(fitted.dev.accuracy)}%\n`);
  }
  await writeOutput(
    join(REPO_ROOT, 'docs', 'evals', 'topic-benchmark.json'),
    JSON.stringify({ dataset: hash, node: process.version, rows }, null, 2) + '\n',
  );
  const lines = [
    '| Model | Runtime | Dims | Dev accuracy | Dev macro-F1 | Centroid dev macro-F1 | Size | Gzipped | Load (ms) | Per text (ms) |',
    '|---|---|--:|--:|--:|--:|--:|--:|--:|--:|',
    ...rows.map(
      (r) =>
        `| ${r.name} | ${r.runtime} | ${r.dim} | ${pct(r.devAccuracy)}% | ${r.devMacroF1.toFixed(3)} | ${r.centroidDevMacroF1.toFixed(3)} | ${mb(r.bytes)} | ${mb(r.gzipBytes)} | ${ms(r.loadMs, 0)} | ${ms(r.latencyMs, 3)} |`,
    ),
  ];
  process.stdout.write(lines.join('\n') + '\n');
}

await main();

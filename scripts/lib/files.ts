import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The repository root, so scripts work from any working directory. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const EXTENSION_DIR = join(REPO_ROOT, 'extension');

/** Downloads are cached outside the repository; raw models never get committed. */
export const CACHE_DIR = process.env.NEURALFEED_CACHE ?? join(homedir(), '.cache', 'neuralfeed');

export const sha256 = (data: Uint8Array | string) =>
  createHash('sha256').update(data).digest('hex');

/**
 * Returns the bytes of `url`, downloading them once into the cache. With `expectedSha256`, a
 * download or cached copy with any other hash is an error, so builds stay reproducible.
 */
export async function cachedDownload(
  url: string,
  cacheKey: string,
  expectedSha256?: string,
): Promise<Uint8Array> {
  const path = join(CACHE_DIR, cacheKey);
  const cached = await readFile(path).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  });
  const bytes = cached ?? (await fetchBytes(url));
  const actual = sha256(bytes);
  if (expectedSha256 !== undefined && actual !== expectedSha256) {
    throw new Error(`${url}: sha256 ${actual}, expected ${expectedSha256}`);
  }
  if (!cached) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(`${path}.part`, bytes);
    await rename(`${path}.part`, path);
  }
  return bytes;
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  process.stderr.write(`downloading ${url}\n`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

export async function writeOutput(path: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
  process.stderr.write(
    `wrote ${path} (${data.length} ${typeof data === 'string' ? 'chars' : 'bytes'})\n`,
  );
}

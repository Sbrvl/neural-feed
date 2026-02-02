import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TOPIC_IDS, UNCLASSIFIED } from '../../extension/src/core/taxonomy.ts';
import type { TopicId } from '../../extension/src/core/domain.ts';
import { REPO_ROOT, sha256 } from '../lib/files.ts';

export const DATASET_PATH = join(REPO_ROOT, 'docs', 'evals', 'topics.jsonl');
export const LABELS: readonly TopicId[] = [...TOPIC_IDS, UNCLASSIFIED];
const SPLITS = ['train', 'dev', 'test'] as const;
const STYLES = ['linkedin', 'tweet', 'reddit', 'caption', 'lede'] as const;

export interface Example {
  id: string;
  topic: TopicId;
  split: (typeof SPLITS)[number];
  style: (typeof STYLES)[number];
  text: string;
}

const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (values as readonly string[]).includes(value);

export async function loadDataset(): Promise<{ examples: Example[]; hash: string }> {
  const raw = await readFile(DATASET_PATH, 'utf8');
  const examples = raw
    .split('\n')
    .filter((line) => line.trim())
    .map((line, index) => {
      const row = JSON.parse(line) as Record<string, unknown>;
      const { id, topic, split, style, text } = row;
      if (
        typeof id !== 'string' ||
        !oneOf(LABELS, topic) ||
        !oneOf(SPLITS, split) ||
        !oneOf(STYLES, style) ||
        typeof text !== 'string' ||
        !text.trim()
      ) {
        throw new Error(`${DATASET_PATH}:${index + 1}: invalid row`);
      }
      return { id, topic, split, style, text };
    });
  if (examples.some((example) => example.topic === UNCLASSIFIED && example.split === 'train')) {
    throw new Error('Unclassified examples belong in dev and test only');
  }
  return { examples, hash: sha256(raw).slice(0, 8) };
}

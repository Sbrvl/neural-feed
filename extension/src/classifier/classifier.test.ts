import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { TopicIdSchema } from '@neuralfeed/core/domain';
import { TOPIC_IDS, UNCLASSIFIED } from '@neuralfeed/core/taxonomy';
import { createTopicClassifier, parseClassifierAssets, type ClassifierAssets } from './classifier';
import reference from './fixtures/reference.json';
import { isConfidentlyNotEnglish, type LanguageDetection } from './language';
import { dot, MODEL_FORMAT_VERSION, normalize, parseEmbeddingMatrix } from './model';
import { predictTopic, probabilities, toTopicHead, TopicHeadAssetSchema } from './topics';
import { normalizeBert, splitWords } from './wordpiece';

const ROOT = join(import.meta.dirname, '..', '..');
const readBuffer = (path: string) => {
  const bytes = readFileSync(join(ROOT, path));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
const readJson = (path: string): unknown => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

const assets: ClassifierAssets = {
  model: readBuffer('public/models/topic-model.bin'),
  tokenizer: readJson('public/models/topic-tokenizer.json'),
  head: readJson('public/models/topic-head.json'),
};
const { embedder, head } = parseClassifierAssets(assets);
const vocab = (assets.tokenizer as { vocab: string[] }).vocab;

const english: LanguageDetection = { languages: [{ language: 'en', percentage: 97 }] };
const french: LanguageDetection = {
  isReliable: true,
  languages: [{ language: 'fr', percentage: 90 }],
};

describe('parity with the Python model2vec reference', () => {
  it('has 50 tokenizer strings and 20 embedding strings', () => {
    expect(reference.tokens).toHaveLength(50);
    expect(reference.embeddings).toHaveLength(20);
  });

  it.each(reference.tokens)('tokenizes $text', ({ text, pieces }) => {
    expect(embedder.tokenize(text).map((id) => vocab[id])).toEqual(pieces);
  });

  it.each(reference.embeddings)('embeds $text within 1e-3 cosine', ({ text, vector }) => {
    const embedding = embedder.embed(text);
    if (vector.every((x) => x === 0)) {
      expect(embedding).toBeNull(); // model2vec returns zeros when no token is known
      return;
    }
    // The bundle keeps the leading PCA dimensions; truncating commutes with mean pooling.
    const expected = normalize(Float32Array.from(vector.slice(0, embedder.dim)));
    expect(embedding).not.toBeNull();
    expect(dot(embedding ?? new Float32Array(embedder.dim), expected)).toBeGreaterThan(1 - 1e-3);
  });
});

describe('BERT normalisation and pre-tokenisation', () => {
  it('strips accents, lowercases per code point and drops control characters', () => {
    expect(normalizeBert('Crème BRÛLÉE')).toBe('creme brulee');
    expect(normalizeBert('ΟΔΟΣ')).toBe('οδοσ'); // no context-dependent final sigma
    expect(normalizeBert('a\x00b\u{200b}c\tz')).toBe('abc z');
  });

  it('isolates CJK ideographs and punctuation', () => {
    expect(splitWords(normalizeBert('東京2026!'))).toEqual(['東', '京', '2026', '!']);
    expect(splitWords("don't-stop...now")).toEqual([
      'don',
      "'",
      't',
      '-',
      'stop',
      '.',
      '.',
      '.',
      'now',
    ]);
  });

  it('never yields whitespace or empty words, and is stable when renormalised', async () => {
    await fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 80 }), (text) => {
        const words = splitWords(normalizeBert(text));
        for (const word of words) expect(word).toMatch(/^\S+$/u);
        expect(splitWords(normalizeBert(normalizeBert(text)))).toEqual(words);
      }),
    );
  });
});

describe('StaticEmbedder', () => {
  it('skips scripts the bundled vocabulary dropped, and words over 100 characters', () => {
    expect(embedder.tokenize('Привет мир')).toEqual([]);
    expect(embedder.tokenize('x'.repeat(101))).toEqual([]);
    expect(embedder.embed('   ')).toBeNull();
  });

  it('returns ids inside the vocabulary and unit vectors that ignore word order', async () => {
    const word = fc.constantFrom('market', 'goal', 'recipe', 'guitar', 'puppy', 'senate', 'pixel');
    await fc.assert(
      fc.property(fc.array(word, { minLength: 1, maxLength: 12 }), (words) => {
        for (const id of embedder.tokenize(words.join(' '))) expect(id).toBeLessThan(vocab.length);
        const forward = embedder.embed(words.join(' ')) ?? new Float32Array(embedder.dim);
        const backward =
          embedder.embed([...words].reverse().join(' ')) ?? new Float32Array(embedder.dim);
        expect(dot(forward, forward)).toBeCloseTo(1, 5);
        expect(dot(forward, backward)).toBeCloseTo(1, 5);
      }),
    );
  });
});

describe('parseEmbeddingMatrix', () => {
  const asset = (magic: string, version: number, rows: number, dim: number, extra = 0) => {
    const buffer = new ArrayBuffer(16 + rows * 4 + rows * dim + extra);
    const view = new DataView(buffer);
    for (let i = 0; i < magic.length; i++) view.setUint8(i, magic.charCodeAt(i));
    view.setUint32(4, version, true);
    view.setUint32(8, rows, true);
    view.setUint32(12, dim, true);
    return buffer;
  };

  it('reads a well-formed matrix', () => {
    const matrix = parseEmbeddingMatrix(asset('NFSE', MODEL_FORMAT_VERSION, 3, 2));
    expect([matrix.rows, matrix.dim, matrix.values.length, matrix.scales.length]).toEqual([
      3, 2, 6, 3,
    ]);
  });

  it.each([
    ['a truncated header', new ArrayBuffer(8), /truncated/],
    ['the wrong magic', asset('ONNX', MODEL_FORMAT_VERSION, 3, 2), /magic/],
    ['an unknown version', asset('NFSE', 99, 3, 2), /Unsupported/],
    ['a size mismatch', asset('NFSE', MODEL_FORMAT_VERSION, 3, 2, 1), /expected/],
    ['no rows', asset('NFSE', MODEL_FORMAT_VERSION, 0, 2), /expected/],
  ])('rejects %s', (_, buffer, message) => {
    expect(() => parseEmbeddingMatrix(buffer)).toThrow(message);
  });

  it('rejects a tokenizer that does not match the matrix', () => {
    expect(() =>
      parseClassifierAssets({ ...assets, model: asset('NFSE', MODEL_FORMAT_VERSION, 3, 2) }),
    ).toThrow(/pieces/);
  });
});

describe('isConfidentlyNotEnglish', () => {
  it.each<[string, LanguageDetection, boolean]>([
    ['English', english, false],
    ['a regional English', { languages: [{ language: 'en-GB', percentage: 60 }] }, false],
    ['nothing detected', { isReliable: false, languages: [] }, false],
    [
      'undetermined',
      { isReliable: false, languages: [{ language: 'und', percentage: 100 }] },
      false,
    ],
    [
      'an unreliable guess',
      { isReliable: false, languages: [{ language: 'fr', percentage: 55 }] },
      false,
    ],
    [
      'a reliable French answer',
      { isReliable: true, languages: [{ language: 'fr', percentage: 60 }] },
      true,
    ],
    [
      'a high-share German answer',
      { isReliable: false, languages: [{ language: 'de', percentage: 90 }] },
      true,
    ],
    [
      'mostly German beside some English',
      {
        isReliable: true,
        languages: [
          { language: 'en', percentage: 30 },
          { language: 'de', percentage: 70 },
        ],
      },
      true,
    ],
  ])('%s -> %s', (_, detection, expected) => {
    expect(isConfidentlyNotEnglish(detection)).toBe(expected);
  });
});

describe('the softmax head', () => {
  const asset = TopicHeadAssetSchema.parse(assets.head);

  it('is unclassified for nothing to embed or a probability under the threshold', () => {
    expect(predictTopic(null, head)).toEqual({ topic: UNCLASSIFIED, confidence: 0 });
    const embedding = embedder.embed('The senate passed the budget bill after a long debate');
    expect(predictTopic(embedding, head).topic).toBe('news_politics');
    expect(predictTopic(embedding, { ...head, threshold: 1.01 }).topic).toBe(UNCLASSIFIED);
  });

  it('rejects a head for another dimension or with a missing class', () => {
    expect(() => toTopicHead(asset, embedder.dim + 1)).toThrow(/dims/);
    expect(() => toTopicHead({ ...asset, labels: asset.labels.slice(1) }, embedder.dim)).toThrow(
      /one class per topic/,
    );
    expect(() =>
      toTopicHead({ ...asset, weights: asset.weights.map((row) => row.slice(1)) }, embedder.dim),
    ).toThrow(/weights/);
  });

  it('gives probabilities that sum to 1', async () => {
    await fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 200 }), (text) => {
        const embedding = embedder.embed(text);
        if (!embedding) return;
        const features = normalize(embedding.map((x, j) => x - (head.center[j] ?? 0)));
        const total = probabilities(features, head.weights).reduce((sum, p) => sum + p, 0);
        expect(total).toBeCloseTo(1, 5);
      }),
    );
  });
});

describe('createTopicClassifier', () => {
  const make = (detection = english) => {
    const loadAssets = vi.fn(() => Promise.resolve(assets));
    const detectLanguage = vi.fn(() => Promise.resolve(detection));
    return {
      loadAssets,
      detectLanguage,
      classifier: createTopicClassifier({ loadAssets, detectLanguage }),
    };
  };

  it('loads the assets once and classifies English text', async () => {
    const { loadAssets, classifier } = make();
    const [first, second] = await Promise.all([
      classifier.classify('Our striker scored twice in the derby and the fans went wild'),
      classifier.classify('Slow-roasted garlic chicken with a lemon and thyme glaze'),
    ]);
    expect(first).toMatchObject({ topic: 'sports', model: head.model });
    expect(second.topic).toBe('food_drink');
    expect(loadAssets).toHaveBeenCalledTimes(1);
  });

  it.each<[string, LanguageDetection]>([
    ['nothing', { isReliable: false, languages: [] }],
    ['und', { isReliable: false, languages: [{ language: 'und', percentage: 100 }] }],
    [
      'an unreliable Spanish guess',
      { isReliable: false, languages: [{ language: 'es', percentage: 50 }] },
    ],
  ])('classifies a tweet-length text when CLD reports %s', async (_, detection) => {
    const { classifier } = make(detection);
    expect((await classifier.classify('new pb on deadlifts today 🏋️ #gymtok')).topic).not.toBe(
      UNCLASSIFIED,
    );
  });

  it('leaves other languages and empty text unclassified', async () => {
    const { classifier, detectLanguage } = make(french);
    expect(await classifier.classify('Le match de ce soir était incroyable')).toEqual({
      topic: UNCLASSIFIED,
      confidence: 0,
      model: head.model,
    });
    await classifier.classify('   ');
    expect(detectLanguage).toHaveBeenCalledTimes(1);
  });

  it('retries a failed load on the next call', async () => {
    const loadAssets = vi
      .fn<() => Promise<ClassifierAssets>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(assets);
    const classifier = createTopicClassifier({
      loadAssets,
      detectLanguage: () => Promise.resolve(english),
    });
    await expect(classifier.classify('hello')).rejects.toThrow('offline');
    expect(TopicIdSchema.safeParse((await classifier.classify('hello')).topic).success).toBe(true);
    expect(loadAssets).toHaveBeenCalledTimes(2);
  });
});

describe('regression on the labelled test split', () => {
  const rows = readFileSync(join(ROOT, '..', 'docs', 'evals', 'topics.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { topic: string; split: string; text: string });
  const test = rows.filter((row) => row.split === 'test');

  it('covers every topic and unclassified', () => {
    expect(new Set(test.map((row) => row.topic))).toEqual(new Set([...TOPIC_IDS, UNCLASSIFIED]));
  });

  it('stays above the accuracy floor', () => {
    const correct = test.filter(
      (row) => predictTopic(embedder.embed(row.text), head).topic === row.topic,
    ).length;
    // About 3 points under the accuracy reported in docs/evals.md; raise it with the model.
    expect(correct / test.length).toBeGreaterThan(0.69);
  });
});

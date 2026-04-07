/** Hugging Face models the build and the benchmark know, pinned to a revision and hash. */
export interface StaticModelSource {
  repo: string;
  revision: string;
  files: { 'model.safetensors': string; 'tokenizer.json': string };
}

const POTION_VOCAB_HASH = 'e67e803f624fb4d67dea1c730d06e1067e1b14d830e2c2202569e3ef0f70bb50';

export const STATIC_MODELS = {
  'potion-base-8M': {
    repo: 'minishlab/potion-base-8M',
    revision: 'bf8b056651a2c21b8d2565580b8569da283cab23',
    files: {
      'model.safetensors': 'f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2',
      'tokenizer.json': POTION_VOCAB_HASH,
    },
  },
  'potion-base-4M': {
    repo: 'minishlab/potion-base-4M',
    revision: '9b3cff412d30be9ae8603fe10224c224f3401869',
    files: {
      'model.safetensors': '8a7140edd17ffab30ddcff1135eda127df57abfae856203dbd7b3d061295c31a',
      'tokenizer.json': POTION_VOCAB_HASH,
    },
  },
  'potion-base-2M': {
    repo: 'minishlab/potion-base-2M',
    revision: '389b9f64be5aa4ae7a6bc6fe95ef20ce485ae5da',
    files: {
      'model.safetensors': 'f95ffde02ad06f63ae38eb9d400038cd5ccaf8411ec3cb650c6025113f96cbb8',
      'tokenizer.json': POTION_VOCAB_HASH,
    },
  },
} as const satisfies Record<string, StaticModelSource>;

export type StaticModelName = keyof typeof STATIC_MODELS;

export const isStaticModelName = (name: string): name is StaticModelName =>
  Object.hasOwn(STATIC_MODELS, name);

/** The model bundled with the extension; docs/evals.md explains the choice. */
export const BUNDLED_MODEL: { name: StaticModelName; dims: number } = {
  name: 'potion-base-8M',
  dims: 192,
};

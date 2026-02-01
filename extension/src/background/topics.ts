import type { TopicClassifier } from './ingest';

/** The model isn't loaded (yet, or after a failure): the text stays unclassified. */
export class ModelUnavailable extends Error {
  override name = 'ModelUnavailable';
}

/** How long a classification waits for a model still loading before giving up on that text. */
export const MODEL_WAIT_MS = 2_000;
/** The first retry after a failed load; each further failure doubles it, up to the maximum. */
export const LOAD_RETRY_MS = 60_000;
export const LOAD_RETRY_MAX_MS = 30 * 60_000;

interface GateDeps {
  now(): number;
  sleep(ms: number): Promise<void>;
}

type State =
  | { status: 'loading'; done: Promise<boolean> }
  | { status: 'ready' }
  | { status: 'failed'; retryAt: number; delay: number };

/**
 * Starts loading the model at once, in the background, and never lets ingest wait on it for
 * long: while it loads, a text waits at most MODEL_WAIT_MS; after a failed load, texts fail fast
 * until a retry with exponential backoff, so the model files are never fetched once per item.
 */
export function createGatedClassifier(inner: TopicClassifier, deps: GateDeps): TopicClassifier {
  let state: State;
  const load = (delay: number) => {
    // An empty text loads and parses the model without classifying anything.
    const done = inner.classify('').then(
      () => {
        state = { status: 'ready' };
        return true;
      },
      (error: unknown) => {
        console.warn('NeuralFeed could not load the topic model; texts stay unclassified', error);
        state = { status: 'failed', retryAt: deps.now() + delay, delay };
        return false;
      },
    );
    state = { status: 'loading', done };
  };
  load(LOAD_RETRY_MS);

  return {
    async classify(text) {
      if (state.status === 'failed' && deps.now() >= state.retryAt)
        load(Math.min(state.delay * 2, LOAD_RETRY_MAX_MS));
      if (state.status === 'loading') {
        const ready = await Promise.race([state.done, deps.sleep(MODEL_WAIT_MS).then(() => false)]);
        if (!ready) throw new ModelUnavailable('The topic model is not loaded.');
      }
      if (state.status !== 'ready') throw new ModelUnavailable('The topic model failed to load.');
      return inner.classify(text);
    },
  };
}

import { createTopicClassifier, type ClassifierAssets, type TopicClassifier } from './classifier';
import type { DetectLanguage } from './language';
import type { PublicPath } from 'wxt/browser';

export type { TopicClassification, TopicClassifier } from './classifier';

export const MODEL_PATHS = {
  model: '/models/topic-model.bin',
  tokenizer: '/models/topic-tokenizer.json',
  centroids: '/models/topic-centroids.json',
} as const;

async function fetchPackaged(path: PublicPath): Promise<Response> {
  // An extension-internal URL: the files ship in the package, so nothing leaves the device.
  const response = await fetch(browser.runtime.getURL(path));
  if (!response.ok) throw new Error(`Could not load ${path}: HTTP ${response.status}`);
  return response;
}

export async function loadPackagedAssets(): Promise<ClassifierAssets> {
  const [model, tokenizer, centroids] = await Promise.all([
    fetchPackaged(MODEL_PATHS.model).then((response) => response.arrayBuffer()),
    fetchPackaged(MODEL_PATHS.tokenizer).then((response) => response.json() as Promise<unknown>),
    fetchPackaged(MODEL_PATHS.centroids).then((response) => response.json() as Promise<unknown>),
  ]);
  return { model, tokenizer, centroids };
}

/** Chrome's CLD language detector, available in the service worker. */
export const detectLanguageWithBrowser: DetectLanguage = (text) =>
  browser.i18n.detectLanguage(text);

/** The topic classifier for the service worker, on the bundled model. */
export const createPackagedTopicClassifier = (): TopicClassifier =>
  createTopicClassifier({
    loadAssets: loadPackagedAssets,
    detectLanguage: detectLanguageWithBrowser,
  });

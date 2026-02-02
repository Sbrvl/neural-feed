import { instagram } from './instagram';
import { tiktok } from './tiktok';
import { youtube } from './youtube';
import type { ClipAdapter } from './types';

export const ADAPTERS: readonly ClipAdapter[] = [instagram, tiktok, youtube];

export function adapterFor(url: string): ClipAdapter | undefined {
  return ADAPTERS.find((adapter) => adapter.matches(url));
}

/** The adapter for the site a content script runs on, whatever page of it is open. */
export function adapterForHost(hostname: string): ClipAdapter | undefined {
  return ADAPTERS.find((adapter) => adapter.hostname === hostname);
}

// v2 code reads the lens platforms as Platform; NeuralFeed 3 code imports Platform from @neuralfeed/core/domain.
export type { ClipAdapter, ClipPlatform as Platform } from './types';

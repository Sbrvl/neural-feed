import { instagram } from './instagram';
import { tiktok } from './tiktok';
import { youtube } from './youtube';
import type { PlatformAdapter } from './types';

export const ADAPTERS: readonly PlatformAdapter[] = [instagram, tiktok, youtube];

export function adapterFor(url: string): PlatformAdapter | undefined {
  return ADAPTERS.find((adapter) => adapter.matches(url));
}

/** The adapter for the site a content script runs on, whatever page of it is open. */
export function adapterForHost(hostname: string): PlatformAdapter | undefined {
  return ADAPTERS.find((adapter) => adapter.hostname === hostname);
}

export type { Platform, PlatformAdapter } from './types';

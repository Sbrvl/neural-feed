import { instagram } from './instagram';
import { tiktok } from './tiktok';
import { youtube } from './youtube';
import type { PlatformAdapter } from './types';

export const ADAPTERS: readonly PlatformAdapter[] = [instagram, tiktok, youtube];

export function adapterFor(url: string): PlatformAdapter | undefined {
  return ADAPTERS.find((adapter) => adapter.matches(url));
}

export type { Platform, PlatformAdapter } from './types';

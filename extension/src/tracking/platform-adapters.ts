import type { PlatformAdapter } from '../adapters/types';
import { platformForHost } from '../core/hosts';

/**
 * The deep platform adapters the content script picks from by host. Empty until the adapters
 * land in their own PR; until then platform pages report page activity only.
 */
export const PLATFORM_ADAPTERS: readonly PlatformAdapter[] = [];

/** The adapter for a page's host, or null on any other site. */
export function adapterForHost(
  adapters: readonly PlatformAdapter[],
  hostname: string,
): PlatformAdapter | null {
  const platform = platformForHost(hostname);
  return adapters.find((adapter) => adapter.platform === platform) ?? null;
}

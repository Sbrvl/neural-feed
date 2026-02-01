import { instagramAdapter } from './instagram';
import { linkedinAdapter } from './linkedin';
import { redditAdapter } from './reddit';
import { tiktokAdapter } from './tiktok';
import type { PlatformAdapter } from './types';
import { platformForHost } from '@neuralfeed/core/hosts';
import { xAdapter } from './x';
import { youtubeAdapter } from './youtube';

/** The NeuralFeed 3 adapters, one per platform. */
export const FEED_ADAPTERS: readonly PlatformAdapter[] = [
  youtubeAdapter,
  tiktokAdapter,
  instagramAdapter,
  linkedinAdapter,
  xAdapter,
  redditAdapter,
];

/** The adapter whose site serves `url`, whatever page of it is open. */
export function feedAdapterFor(url: URL): PlatformAdapter | undefined {
  const platform = platformForHost(url.hostname);
  return FEED_ADAPTERS.find((adapter) => adapter.platform === platform);
}

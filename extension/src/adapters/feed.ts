// Explicit index paths: the v2 lens files (youtube.ts, tiktok.ts, instagram.ts) share the names.
import { instagramAdapter } from './instagram/index';
import { linkedinAdapter } from './linkedin/index';
import { redditAdapter } from './reddit/index';
import { tiktokAdapter } from './tiktok/index';
import type { PlatformAdapter } from './types';
import { xAdapter } from './x/index';
import { youtubeAdapter } from './youtube/index';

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
  return FEED_ADAPTERS.find((adapter) =>
    adapter.origins.some((origin) => URL.parse(origin)?.host === url.host),
  );
}

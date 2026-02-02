import { defineAdapter, firstMatch, playingVideo } from './define-adapter';

const CODE = /^\/(?:reels?|p)\/([A-Za-z0-9_-]+)/;
/** Feed, reels, posts and explore. Messages, settings and the rest are never recorded. */
const CLIP_PAGES = /^\/(?:$|reels?\/|p\/|explore\/)/;

export const instagram = defineAdapter({
  platform: 'instagram',
  hostname: 'www.instagram.com',
  matches(url) {
    const parsed = URL.parse(url);
    return parsed?.hostname === 'www.instagram.com' && CLIP_PAGES.test(parsed.pathname);
  },
  clipId(doc, loc) {
    const fromUrl = firstMatch(loc.pathname, CODE);
    if (fromUrl) return fromUrl;
    // In the home feed the URL does not change: read the permalink of the post that is playing.
    const link = playingVideo(doc)
      ?.closest('article')
      ?.querySelector<HTMLAnchorElement>('a[href^="/reel/"], a[href^="/p/"]');
    return firstMatch(link?.getAttribute('href'), CODE);
  },
});

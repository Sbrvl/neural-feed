import { defineAdapter, firstMatch, hostOf, playingVideo } from './define-adapter';

const CODE = /^\/(?:reels?|p)\/([A-Za-z0-9_-]+)/;

export const instagram = defineAdapter({
  platform: 'instagram',
  matches: (url) => hostOf(url) === 'www.instagram.com',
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

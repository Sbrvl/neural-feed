import { defineAdapter, firstMatch, hostOf, playingVideo } from './define-adapter';

const VIDEO_ID = /\/video\/(\d+)/;

export const tiktok = defineAdapter({
  platform: 'tiktok',
  matches: (url) => hostOf(url) === 'www.tiktok.com',
  clipId(doc, loc) {
    const fromUrl = firstMatch(loc.pathname, VIDEO_ID);
    if (fromUrl) return fromUrl;
    // The For You feed keeps one URL; the player wrapper id ends with the video id.
    const video = playingVideo(doc);
    const wrapper = video?.closest('[id^="xgwrapper-"]');
    if (wrapper) return firstMatch(wrapper.id, /-(\d+)$/);
    const link = video
      ?.closest('article, [data-e2e="recommend-list-item-container"]')
      ?.querySelector<HTMLAnchorElement>('a[href*="/video/"]');
    return firstMatch(link?.getAttribute('href'), VIDEO_ID);
  },
});

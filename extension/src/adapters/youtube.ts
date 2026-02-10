import { defineAdapter, firstMatch } from './define-adapter';

const SHORT_ID = /^\/shorts\/([A-Za-z0-9_-]+)/;

export const youtube = defineAdapter({
  platform: 'youtube',
  hostname: 'www.youtube.com',
  matches(url) {
    const parsed = URL.parse(url);
    return parsed?.hostname === 'www.youtube.com' && SHORT_ID.test(parsed.pathname);
  },
  clipId: (_doc, loc) => firstMatch(loc.pathname, SHORT_ID),
});

import { hashHandle, type Format, type Source } from '../../core/domain';
import { PLATFORM_ORIGINS, platformForHost } from '../../core/hosts';
import type { PlatformAdapter } from '../types';
import {
  capture,
  clipText,
  first,
  hasLabel,
  itemKey,
  outermost,
  pageSource,
  pageUrl,
  videoMs,
} from '../dom';

const FEED_PAGES = /^\/(?:$|shorts\/|watch$|feed\/subscriptions\/?$|results$)/;
/** Home and subscription grids, search results, the Shorts player, ads and the watch page. */
const ITEM = [
  'ytd-rich-item-renderer',
  'ytd-video-renderer',
  'ytd-reel-video-renderer',
  'ytd-ad-slot-renderer',
  'ytm-shorts-lockup-view-model-v2',
  'yt-lockup-view-model',
  'ytd-watch-flexy',
  // m.youtube.com
  'ytm-rich-item-renderer',
  'ytm-video-with-context-renderer',
  'ytm-reel-item-renderer',
].join(', ');
const AD = [
  'ytd-ad-slot-renderer',
  'ytd-in-feed-ad-layout-renderer',
  'ytd-promoted-sparkles-web-renderer',
  'ad-slot-renderer',
  'ytm-promoted-sparkles-web-renderer',
].join(', ');
const THUMBNAIL_BADGE = [
  'yt-thumbnail-badge-view-model',
  'ytd-thumbnail-overlay-time-status-renderer',
  'ytm-thumbnail-overlay-time-status-renderer',
].join(', ');
const VIDEO_ID = /[?&]v=([\w-]{11})/;
const SHORT_ID = /\/shorts\/([\w-]+)/;
const HANDLE = /^\/(@[^/?#]+)/;
/** Thumbnail length badges read 4:05 or 1:02:03 in every language. */
const CLOCK = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/;

function videoId(el: Element): string | null {
  if (el.localName === 'ytd-watch-flexy') {
    return el.getAttribute('video-id') ?? capture(pageUrl(el)?.search, VIDEO_ID);
  }
  for (const link of el.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href');
    const id = capture(href, VIDEO_ID) ?? capture(href, SHORT_ID);
    if (id) return id;
  }
  // The Shorts player only links the Short on screen; the URL names it too.
  if (el.localName === 'ytd-reel-video-renderer' && el.hasAttribute('is-active')) {
    return capture(pageUrl(el)?.pathname, SHORT_ID);
  }
  return null;
}

function isShort(el: Element): boolean {
  if (el.localName === 'ytd-watch-flexy') return false;
  return (
    el.localName === 'ytd-reel-video-renderer' ||
    el.querySelector('ytm-shorts-lockup-view-model, a[href^="/shorts/"]') !== null
  );
}

function clockMs(text: string): number | undefined {
  const parts = text.trim().match(CLOCK);
  if (!parts) return undefined;
  const [, hours = '0', minutes = '0', seconds = '0'] = parts;
  return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
}

function mediaMs(el: Element): number | undefined {
  const fromPlayer = videoMs(el.querySelector('video'));
  if (fromPlayer !== undefined) return fromPlayer;
  const badge = el.querySelector(THUMBNAIL_BADGE);
  return badge ? clockMs(badge.textContent) : undefined;
}

/** Live streams carry LIVE in the thumbnail badge; a LIVE ring on the avatar is the channel. */
function format(el: Element): Format {
  const badges = el.querySelectorAll(THUMBNAIL_BADGE);
  if (Array.from(badges).some((badge) => hasLabel(badge, ['LIVE', 'Live']))) return 'live';
  return isShort(el) ? 'short_video' : 'long_video';
}

function author(el: Element): string | undefined {
  const link = first(el, 'ytd-video-owner-renderer a[href^="/@"]', 'a[href^="/@"]');
  return capture(link?.getAttribute('href'), HANDLE) ?? undefined;
}

function title(el: Element): string | undefined {
  const heading = first(
    el,
    'ytd-watch-metadata h1',
    'yt-shorts-video-title-view-model',
    '#video-title',
    'h3',
  );
  return clipText(heading?.textContent);
}

function isSponsored(el: Element): boolean {
  return el.matches(AD) || el.querySelector(AD) !== null || hasLabel(el, ['Sponsored', 'Ad']);
}

function surfaceSource(url: URL): Source {
  const path = url.pathname;
  if (path.startsWith('/feed/subscriptions')) return 'followed';
  if (path === '/results') return 'searched';
  if (path === '/' || path.startsWith('/shorts/')) return 'suggested';
  return 'unknown';
}

export const youtubeAdapter: PlatformAdapter = {
  platform: 'youtube',
  origins: PLATFORM_ORIGINS.youtube,
  isFeedPage: (url) => platformForHost(url.hostname) === 'youtube' && FEED_PAGES.test(url.pathname),
  surfaceSource,
  // YouTube keeps pages you left in the DOM, hidden; only the page on screen counts.
  items: (root) =>
    outermost(root.querySelectorAll(ITEM), ITEM).filter((el) => el.closest('[hidden]') === null),
  extract(el) {
    const sponsored = isSponsored(el);
    const id = videoId(el);
    // Ads without a video still count: key them by where they lead.
    const adLink = sponsored ? el.querySelector('a[href]')?.getAttribute('href') : null;
    const key = id ?? (adLink ? `ad-${hashHandle('youtube', adLink)}` : null);
    if (key === null) return null;
    return {
      key: itemKey('youtube', key),
      format: format(el),
      source: sponsored ? 'sponsored' : pageSource(el, surfaceSource),
      mediaMs: mediaMs(el),
      author: author(el),
      text: title(el),
    };
  },
  isExpanded: (el) => el.querySelector('ytd-text-inline-expander[is-expanded]') !== null,
  media: (el) => el.querySelector('video'),
};

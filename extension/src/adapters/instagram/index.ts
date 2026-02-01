import type { Format, Source } from '../../core/domain';
import { PLATFORM_ORIGINS, platformForHost } from '../../core/hosts';
import type { PlatformAdapter } from '../types';
import {
  capture,
  hasExpandedToggle,
  hasFollowButton,
  hasLabel,
  itemKey,
  longestText,
  outermost,
  pageSource,
  pageUrl,
  videoMs,
} from '../dom';

const FEED_PAGES = /^\/(?:$|reels?\/|explore\/?$|(?:[\w.]+\/)?p\/)/;
/** Home and post pages wrap posts in articles; Explore is a grid of permalinks. */
const POST = 'article, main a[href*="/p/"], main a[href*="/reel/"]';
const CODE = /\/(?:p|reels?)\/([\w-]+)/;
/** Profile links: /name/ on posts, /name/reels/ on Reels. */
const PROFILE = /^\/([\w.]+)\/(?:reels\/)?$/;
const NOT_PROFILES = new Set(['explore', 'reels', 'reel', 'p', 'accounts', 'direct', 'stories']);
const SPONSORED = ['Sponsored', 'Ad', 'Paid partnership'];
const SUGGESTED = ['Suggested for you', 'Suggested posts', 'Suggested'];
/** Captions sit in h1 on posts and in dir=auto text on Reels. */
const CAPTION = 'h1, [dir="auto"]';

/**
 * Reels have no article: each reel is the largest box around its video that holds no other
 * video, found by climbing from the video.
 */
function reelOf(video: Element): Element {
  let box = video;
  while (box.parentElement && box.parentElement.querySelectorAll('video').length === 1) {
    if (box.parentElement.matches('main, body')) break;
    box = box.parentElement;
  }
  return box;
}

function items(root: ParentNode): Element[] {
  const reels = Array.from(root.querySelectorAll('main video'))
    .filter((video) => video.closest(POST) === null)
    .map(reelOf);
  const posts = outermost(root.querySelectorAll(POST), POST).filter(
    (post) => !reels.some((reel) => reel.contains(post)),
  );
  return [...reels, ...posts].sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
}

function code(el: Element): string | null {
  const own = capture(el.getAttribute('href'), CODE);
  if (own) return own;
  for (const link of el.querySelectorAll('a[href]')) {
    const found = capture(link.getAttribute('href'), CODE);
    if (found) return found;
  }
  // A reel links nowhere; the URL names the one playing.
  const video = el.querySelector('video');
  return video && !video.paused ? capture(pageUrl(el)?.pathname, CODE) : null;
}

function author(el: Element): string | undefined {
  for (const link of el.querySelectorAll('a[href]')) {
    const name = capture(link.getAttribute('href'), PROFILE);
    if (name && !NOT_PROFILES.has(name)) return name;
  }
  return undefined;
}

function format(el: Element): Format {
  const slides = el.querySelectorAll('ul > li img, ul > li video').length;
  if (slides > 1) return 'carousel';
  if (el.querySelector('video') || el.matches('a[href*="/reel/"]')) return 'short_video';
  return 'image';
}

function surfaceSource(url: URL): Source {
  const path = url.pathname;
  // Home shows accounts you follow; suggestions in it are labelled.
  if (path === '/') return 'followed';
  if (path.startsWith('/reels/') || path.startsWith('/explore')) return 'suggested';
  return 'unknown';
}

export const instagramAdapter: PlatformAdapter = {
  platform: 'instagram',
  origins: PLATFORM_ORIGINS.instagram,
  isFeedPage: (url) =>
    platformForHost(url.hostname) === 'instagram' && FEED_PAGES.test(url.pathname),
  surfaceSource,
  items,
  extract(el) {
    const id = code(el);
    if (id === null) return null;
    const video = el.querySelector('video');
    const source: Source = hasLabel(el, SPONSORED, CAPTION)
      ? 'sponsored'
      : hasLabel(el, SUGGESTED, CAPTION) || hasFollowButton(el)
        ? 'suggested'
        : pageSource(el, surfaceSource);
    return {
      key: itemKey('instagram', id),
      format: format(el),
      source,
      mediaMs: videoMs(video),
      author: author(el),
      text: longestText(el, el.querySelector('h1') ? 'h1' : CAPTION),
    };
  },
  isExpanded: (el) => hasExpandedToggle(el),
  media: (el) => el.querySelector('video'),
};

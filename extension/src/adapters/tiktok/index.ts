import type { Format, Source } from '../../core/domain';
import { PLATFORM_ORIGINS, platformForHost } from '../../core/hosts';
import type { PlatformAdapter } from '../types';
import {
  capture,
  clipText,
  hasExpandedToggle,
  hasFollowButton,
  hasLabel,
  itemKey,
  outermost,
  pageSource,
  pageUrl,
  videoMs,
} from '../dom';

const FEED_PAGES = /^\/(?:$|foryou\/?$|following\/?$|explore\/?$|@[^/]+\/(?:video|photo)\/\d+)/;
/** Feed cards, Explore grid tiles and the video page player. */
const ITEM = [
  'article[data-e2e="recommend-list-item-container"]',
  '[data-e2e="explore-item"]',
  '[data-e2e="detail-video"]',
].join(', ');
const POST_ID = /\/(?:video|photo)\/(\d+)/;
const HANDLE = /^\/(@[^/?#]+)/;
const SPONSORED = ['Sponsored', 'Ad', 'Promoted'];
const CAPTION = '[data-e2e="video-desc"]';

function postId(el: Element): string | null {
  const player = el.querySelector('[data-player-item-id]')?.getAttribute('data-player-item-id');
  if (player) return player;
  const wrapper = el.querySelector('[id^="xgwrapper-"]');
  if (wrapper) return capture(wrapper.id, /-(\d+)$/);
  const link = el.querySelector('a[href*="/video/"], a[href*="/photo/"]');
  if (link) return capture(link.getAttribute('href'), POST_ID);
  return el.matches('[data-e2e="detail-video"]') ? capture(pageUrl(el)?.pathname, POST_ID) : null;
}

/**
 * The feed shows one caption, author and action bar for the card on screen, outside the cards,
 * and tags its menu with that card's id. A card's own details win when it renders them itself.
 */
function details(el: Element, id: string): Element {
  if (el.querySelector(`${CAPTION}, a[href^="/@"]`)) return el;
  const doc = el.ownerDocument;
  const onScreen = doc
    .querySelector('[data-more-menu-item-id]')
    ?.getAttribute('data-more-menu-item-id');
  const layer = doc.querySelector('[data-e2e="anchoring-description-layer"]');
  return onScreen === id && layer ? layer : el;
}

function format(el: Element): Format {
  const isPhoto = el.querySelector('a[href*="/photo/"]') !== null;
  return isPhoto || pageUrl(el)?.pathname.includes('/photo/') === true ? 'carousel' : 'short_video';
}

function surfaceSource(url: URL): Source {
  const path = url.pathname.replace(/\/$/, '');
  if (path === '/following') return 'followed';
  if (path === '' || path === '/foryou' || path === '/explore') return 'suggested';
  return 'unknown';
}

export const tiktokAdapter: PlatformAdapter = {
  platform: 'tiktok',
  origins: PLATFORM_ORIGINS.tiktok,
  isFeedPage: (url) => platformForHost(url.hostname) === 'tiktok' && FEED_PAGES.test(url.pathname),
  surfaceSource,
  items: (root) => outermost(root.querySelectorAll(ITEM), ITEM),
  extract(el) {
    const id = postId(el);
    if (id === null) return null;
    const info = details(el, id);
    const source: Source =
      hasLabel(el, SPONSORED, CAPTION) || hasLabel(info, SPONSORED, CAPTION)
        ? 'sponsored'
        : hasFollowButton(info)
          ? 'suggested'
          : pageSource(el, surfaceSource);
    return {
      key: itemKey('tiktok', id),
      format: format(el),
      source,
      mediaMs: videoMs(el.querySelector('video')),
      author:
        capture(info.querySelector('a[href^="/@"]')?.getAttribute('href'), HANDLE) ?? undefined,
      text: clipText(info.querySelector(CAPTION)?.textContent),
    };
  },
  isExpanded(el) {
    const id = postId(el);
    return hasExpandedToggle(id === null ? el : details(el, id));
  },
  media: (el) => el.querySelector('video'),
};

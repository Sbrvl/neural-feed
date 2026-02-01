import type { Format, Source } from '@neuralfeed/core/domain';
import { PLATFORM_ORIGINS, platformForHost } from '@neuralfeed/core/hosts';
import type { PlatformAdapter } from '../types';
import {
  capture,
  clipText,
  hasExpandedToggle,
  hasButton,
  hasLabel,
  itemKey,
  outermost,
  pageSource,
  pageUrl,
  videoMs,
} from '../dom';
import { labelsFor } from '../labels';

const FEED_PAGES = /^\/(?:$|foryou\/?$|following\/?$|explore\/?$|@[^/]+\/(?:video|photo)\/\d+)/;
/** Feed cards, Explore grid tiles and the video page player. */
const ITEM = [
  'article[data-e2e="recommend-list-item-container"]',
  '[data-e2e="explore-item"]',
  '[data-e2e="detail-video"]',
].join(', ');
const POST_ID = /\/(?:video|photo)\/(\d+)/;
const HANDLE = /^\/(@[^/?#]+)/;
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
 * and tags its menu with that card's id. A card that renders its own menu, caption or author is
 * its own details.
 */
function details(el: Element, id: string): Element {
  if (el.querySelector(`[data-more-menu-item-id], ${CAPTION}, a[href^="/@"]`)) return el;
  const host = el.ownerDocument.querySelector('[data-e2e="anchoring-chrome-host"]');
  const onScreen = host
    ?.querySelector('[data-more-menu-item-id]')
    ?.getAttribute('data-more-menu-item-id');
  const layer = host?.querySelector('[data-e2e="anchoring-description-layer"]');
  return onScreen === id && layer ? layer : el;
}

function format(el: Element): Format {
  const isPhoto = el.querySelector('a[href*="/photo/"]') !== null;
  return isPhoto || pageUrl(el)?.pathname.includes('/photo/') === true ? 'carousel' : 'short_video';
}

/**
 * A Sponsored label or a Follow button decides; without them, the surface does. A page in a
 * language the label tables don't cover can't be read, so its items are `unknown`.
 */
function itemSource(el: Element, info: Element): Source {
  const labels = labelsFor(el);
  if (!labels) return 'unknown';
  const sponsored = [el, info].some((scope) => hasLabel(scope, labels.sponsored, CAPTION));
  if (sponsored) return 'sponsored';
  if (hasButton(info, labels.follow)) return 'suggested';
  return pageSource(el, surfaceSource);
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
    const source = itemSource(el, info);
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

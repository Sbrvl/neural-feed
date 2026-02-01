import type { Format, Source } from '@neuralfeed/core/domain';
import { PLATFORM_ORIGINS, platformForHost } from '@neuralfeed/core/hosts';
import type { PlatformAdapter } from '../types';
import {
  capture,
  clipText,
  hasExpandedToggle,
  hasLabel,
  itemKey,
  outermost,
  pageSource,
  videoFormat,
  videoMs,
} from '../dom';
import { labelsFor } from '../labels';

const FEED_PAGES = /^\/(?:home|search|[\w]+\/status\/\d+)\/?$/;
const POST = 'article[data-testid="tweet"]';
const STATUS = /\/status\/(\d+)/;
const HANDLE = /^\/(\w+)\/?$/;
/** Post text carries a lang attribute; labels outside it are the platform's own. */
const POST_TEXT = '[lang]';

/** The post's own permalink is the one around its timestamp; quoted posts come later. */
function statusId(el: Element): string | null {
  const stamped = el.querySelector('time')?.closest('a[href*="/status/"]');
  const link = stamped ?? el.querySelector('a[href*="/status/"]');
  return capture(link?.getAttribute('href'), STATUS);
}

function author(el: Element): string | undefined {
  for (const link of el.querySelectorAll('[data-testid="User-Name"] a[href]')) {
    const handle = capture(link.getAttribute('href'), HANDLE);
    if (handle) return `@${handle}`;
  }
  return undefined;
}

function format(el: Element, mediaMs: number | undefined): Format {
  if (el.querySelector('[data-testid="videoPlayer"], video')) return videoFormat(mediaMs);
  const photos = el.querySelectorAll('[data-testid="tweetPhoto"]').length;
  if (photos > 1) return 'carousel';
  if (photos === 1) return 'image';
  if (el.querySelector('[data-testid="card.wrapper"]')) return 'link';
  return 'text';
}

/**
 * Ads sit inside a placementTracking wrapper. The same test id also wraps video players inside
 * ordinary posts, so only an ancestor counts. Backed up by the Ad label X prints in the post's
 * header row, read in the page's language and never in the post text.
 */
function isAd(el: Element): boolean {
  if (el.closest('[data-testid="placementTracking"]') !== null) return true;
  const labels = labelsFor(el);
  const header = el.querySelector('[data-testid="User-Name"]')?.parentElement?.parentElement;
  return labels !== null && header != null && hasLabel(header, labels.sponsored, POST_TEXT);
}

/**
 * Home keeps one URL for every tab, so the selected tab says who chose the posts: For you is
 * suggested; Following and pinned lists (links to /i/lists/) hold accounts the user picked.
 * The tab is read by its link, then its text in the page's language; otherwise `unknown`.
 */
function homeTabSource(doc: Document): Source {
  const tab = doc.querySelector('[data-testid="primaryColumn"] [role="tab"][aria-selected="true"]');
  if (!tab) return 'unknown';
  if (tab.getAttribute('href')?.startsWith('/i/lists/')) return 'followed';
  const labels = labelsFor(tab);
  const text = tab.textContent.trim();
  if (labels?.forYou.includes(text)) return 'suggested';
  if (labels?.following.includes(text)) return 'followed';
  return 'unknown';
}

function sourceIn(doc: Document, url: URL): Source {
  const path = url.pathname.replace(/\/$/, '');
  if (path === '/home') return homeTabSource(doc);
  if (path === '/search') return 'searched';
  return 'unknown';
}

export const xAdapter: PlatformAdapter = {
  platform: 'x',
  origins: PLATFORM_ORIGINS.x,
  isFeedPage: (url) => platformForHost(url.hostname) === 'x' && FEED_PAGES.test(url.pathname),
  // The tracker asks about the page it runs in; extract reads each item's own document.
  surfaceSource: (url) => sourceIn(document, url),
  items: (root) => outermost(root.querySelectorAll(POST), POST),
  extract(el) {
    const id = statusId(el);
    if (id === null) return null;
    const mediaMs = videoMs(el.querySelector('video'));
    return {
      key: itemKey('x', id),
      format: format(el, mediaMs),
      source: isAd(el) ? 'sponsored' : pageSource(el, (url) => sourceIn(el.ownerDocument, url)),
      mediaMs,
      author: author(el),
      text: clipText(el.querySelector('[data-testid="tweetText"]')?.textContent),
    };
  },
  isExpanded: (el) => hasExpandedToggle(el),
  media: (el) => el.querySelector('video'),
};

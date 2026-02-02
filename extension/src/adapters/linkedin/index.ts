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
  videoFormat,
  videoMs,
} from '../dom';

/** The feed and its tabs (/feed/foryou/, /feed/following/, /feed/topics/), not single posts. */
const FEED_PAGES = /^\/feed(?:\/(?!update\/)[\w-]+)?\/?$/;
/**
 * The server-driven feed (Dec 2026) lists posts as listitems with a componentkey; the older feed
 * marks them with an activity URN.
 */
const ITEM = '[data-testid="mainFeed"] [role="listitem"], [data-urn^="urn:li:activity:"]';
const AUTHOR = /^(?:https:\/\/www\.linkedin\.com)?\/((?:in|company|showcase)\/[^/?#]+)/;
const PAGER = /^Page \d+ of \d+$/;
const CONTENT = 'p, span[dir="ltr"], [data-testid="expandable-text-box"]';

function postId(el: Element): string | null {
  return el.getAttribute('componentkey') || el.getAttribute('data-urn') || null;
}

/** The composer and "New posts" pill are listitems too, but they have no author. */
function author(el: Element): string | null {
  for (const link of el.querySelectorAll('a[href]')) {
    const handle = capture(link.getAttribute('href'), AUTHOR);
    if (handle) return handle;
  }
  return null;
}

function format(el: Element, mediaMs: number | undefined): Format {
  if (el.querySelector('video')) return videoFormat(mediaMs);
  const paged = Array.from(el.querySelectorAll('button, [role="button"]')).some((button) =>
    PAGER.test(button.getAttribute('aria-label') ?? button.textContent.trim()),
  );
  if (paged) return 'document';
  if (el.querySelector('figure img')) return 'image';
  if (el.querySelector('a[href*="/pulse/"], article a[href^="http"]')) return 'link';
  return 'text';
}

/**
 * Promoted posts are sponsored; a Follow button or a Suggested label means you don't follow the
 * author; any other post with an author comes from your network.
 */
function itemSource(el: Element): Source {
  if (hasLabel(el, ['Promoted', 'Sponsored'])) return 'sponsored';
  if (hasFollowButton(el) || hasLabel(el, ['Suggested'])) return 'suggested';
  return 'followed';
}

function surfaceSource(url: URL): Source {
  const tab = url.pathname.replace(/^\/feed\/?|\/$/g, '');
  if (tab === 'following') return 'followed';
  if (tab === '' || tab === 'foryou' || tab === 'topics') return 'suggested';
  return 'unknown';
}

export const linkedinAdapter: PlatformAdapter = {
  platform: 'linkedin',
  origins: PLATFORM_ORIGINS.linkedin,
  isFeedPage: (url) =>
    platformForHost(url.hostname) === 'linkedin' && FEED_PAGES.test(url.pathname),
  surfaceSource,
  items: (root) => outermost(root.querySelectorAll(ITEM), ITEM),
  extract(el) {
    const id = postId(el);
    const handle = author(el);
    if (id === null || handle === null) return null;
    const mediaMs = videoMs(el.querySelector('video'));
    const own = itemSource(el);
    // The Following tab only shows people you follow, whatever the post shows.
    const surface = pageSource(el, surfaceSource);
    return {
      key: itemKey('linkedin', id),
      format: format(el, mediaMs),
      source: own === 'sponsored' || surface !== 'followed' ? own : surface,
      mediaMs,
      author: handle,
      text: longestText(el, CONTENT),
    };
  },
  isExpanded: (el) => hasExpandedToggle(el),
  media: (el) => el.querySelector('video'),
};

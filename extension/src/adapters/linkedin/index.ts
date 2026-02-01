import type { Format, Source } from '@neuralfeed/core/domain';
import { PLATFORM_ORIGINS, platformForHost } from '@neuralfeed/core/hosts';
import type { PlatformAdapter } from '../types';
import {
  capture,
  findPhrase,
  hasButton,
  hasExpandedToggle,
  hasLabel,
  itemKey,
  longestText,
  outermost,
  pageSource,
  videoFormat,
  videoMs,
} from '../dom';
import { labelsFor, type Labels } from '../labels';

/** The feed and its tabs (/feed/foryou/, /feed/following/, /feed/topics/), not single posts. */
const FEED_PAGES = /^\/feed(?:\/(?!update\/)[\w-]+)?\/?$/;
/**
 * The server-driven feed (Dec 2026) lists posts as listitems with a componentkey, which stays the
 * same when the list virtualises the post away and back; the older feed marks them with an
 * activity URN.
 */
const ITEM = '[data-testid="mainFeed"] [role="listitem"], [data-urn^="urn:li:activity:"]';
const AUTHOR = /^(?:https:\/\/www\.linkedin\.com)?\/((?:in|company|showcase)\/[^/?#]+)/;
const PAGER = /^Page \d+ of \d+$/;
const CONTENT = 'p, span[dir="ltr"], [data-testid="expandable-text-box"]';

function postId(el: Element): string | null {
  return el.getAttribute('componentkey') || el.getAttribute('data-urn') || null;
}

/**
 * The header LinkedIn puts above a post it shows because someone in your network reacted to it
 * ("Ada commented on this"), or null. Read only in the page's language.
 */
function activityHeader(el: Element, labels: Labels | null): Element | null {
  return labels ? findPhrase(el, labels.activity, 'end') : null;
}

/**
 * The post's actor: the first profile link after the activity header, whose own link is the
 * connection who reacted. The composer and "New posts" pill have no author and aren't posts.
 */
function author(el: Element, header: Element | null): string | null {
  for (const link of el.querySelectorAll('a[href]')) {
    if (header && (header.contains(link) || !follows(header, link))) continue;
    const handle = capture(link.getAttribute('href'), AUTHOR);
    if (handle) return handle;
  }
  return null;
}

const follows = (before: Node, after: Node) =>
  (before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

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
 * Promoted posts are sponsored. A post shown because of a connection's activity, or offering to
 * Follow or Connect with its author, or labelled Suggested, comes from outside your network; any
 * other post with an author comes from it. Unknown languages can't be read.
 */
function itemSource(el: Element, labels: Labels | null, header: Element | null): Source {
  if (!labels) return 'unknown';
  if (hasLabel(el, labels.sponsored)) return 'sponsored';
  if (header) return 'suggested';
  if (hasButton(el, [...labels.follow, ...labels.connect])) return 'suggested';
  if (hasLabel(el, labels.suggested)) return 'suggested';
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
    const labels = labelsFor(el);
    const header = activityHeader(el, labels);
    const handle = author(el, header);
    if (id === null || handle === null) return null;
    const mediaMs = videoMs(el.querySelector('video'));
    const own = itemSource(el, labels, header);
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

import type { Format, Source } from '../../core/domain';
import type { PlatformAdapter } from '../types';
import {
  capture,
  clipText,
  hasExpandedToggle,
  itemKey,
  outermost,
  pageSource,
  videoFormat,
  videoMs,
} from '../dom';

const HOST = 'www.reddit.com';
const HOME_SORTS = /^\/(?:best|hot|new|top|rising)?\/?$/;
const FEED_PAGES =
  /^\/(?:(?:best|hot|new|top|rising)\/?)?$|^\/search\/?$|^\/r\/[\w]+\/?(?:(?:best|hot|new|top|rising|controversial)\/?)?$/;
const ALL_FEEDS = /^\/r\/(?:popular|all)\b/;
/** Posts, ads, and search results (search uses plain elements, not shreddit-post). */
const ITEM = 'shreddit-post, shreddit-ad-post, [data-testid="search-post-unit"]';
const POST_ID = /\/comments\/(\w+)/;

/** Every element under `root` that matches, looking inside open shadow roots too. */
function deepQueryAll(root: ParentNode, selector: string): Element[] {
  const found = Array.from(root.querySelectorAll(selector));
  for (const el of root.querySelectorAll('*')) {
    if (el.shadowRoot) found.push(...deepQueryAll(el.shadowRoot, selector));
  }
  return found;
}

/** The first video under `root`, looking inside open shadow roots too. */
function deepVideo(root: ParentNode): HTMLVideoElement | null {
  const own = root.querySelector('video');
  if (own) return own;
  for (const el of root.querySelectorAll('*')) {
    const inner = el.shadowRoot ? deepVideo(el.shadowRoot) : null;
    if (inner) return inner;
  }
  return null;
}

/** Reddit's player keeps its video in its own shadow root. */
function media(el: Element): HTMLMediaElement | null {
  return deepVideo(el) ?? (el.shadowRoot ? deepVideo(el.shadowRoot) : null);
}

function postId(el: Element): string | null {
  const id = el.getAttribute('id');
  if (id?.startsWith('t3_')) return id;
  const permalink =
    el.getAttribute('permalink') ?? el.querySelector('a[href*="/comments/"]')?.getAttribute('href');
  const short = capture(permalink, POST_ID);
  return short ? `t3_${short}` : null;
}

const POST_TYPES: Partial<Record<string, Format>> = {
  text: 'text',
  self: 'text',
  image: 'image',
  gallery: 'carousel',
  multi_media: 'carousel',
  link: 'link',
};

function format(el: Element, mediaMs: number | undefined): Format {
  const type = el.getAttribute('post-type') ?? '';
  if (type === 'video' || type === 'gif') return videoFormat(mediaMs);
  return POST_TYPES[type] ?? 'text';
}

function isAd(el: Element): boolean {
  return (
    el.localName === 'shreddit-ad-post' ||
    el.hasAttribute('is-promoted') ||
    el.hasAttribute('promoted')
  );
}

/**
 * Home mixes joined communities with recommendations, which carry a recommendation-source
 * (an empty value means the post is from a joined community).
 */
function itemSource(el: Element): Source {
  if (isAd(el)) return 'sponsored';
  if (el.getAttribute('recommendation-source')) return 'suggested';
  return pageSource(el, (url) => sourceIn(el.ownerDocument, url));
}

function sourceIn(doc: Document, url: URL): Source {
  const path = url.pathname;
  if (HOME_SORTS.test(path)) return 'followed';
  if (ALL_FEEDS.test(path)) return 'suggested';
  if (path.startsWith('/search')) return 'searched';
  // A community you joined is followed; one you are only browsing is not labelled.
  const join = doc.querySelector('shreddit-join-button');
  return join?.hasAttribute('subscribed') ? 'followed' : 'unknown';
}

export const redditAdapter: PlatformAdapter = {
  platform: 'reddit',
  origins: ['https://www.reddit.com/*'],
  isFeedPage: (url) => url.hostname === HOST && FEED_PAGES.test(url.pathname),
  surfaceSource: (url) => sourceIn(document, url),
  items: (root) => outermost(deepQueryAll(root, ITEM), ITEM),
  extract(el) {
    const id = postId(el);
    if (id === null) return null;
    const mediaMs = videoMs(media(el));
    const title =
      el.getAttribute('post-title') ?? el.querySelector('[data-testid="post-title"]')?.textContent;
    return {
      key: itemKey('reddit', id),
      format: format(el, mediaMs),
      source: itemSource(el),
      mediaMs,
      author: el.getAttribute('author') ?? undefined,
      text: clipText(title),
    };
  },
  isExpanded: (el) => hasExpandedToggle(el),
  media,
};

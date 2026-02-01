import type { Format, Source } from '@neuralfeed/core/domain';
import { PLATFORM_ORIGINS, platformForHost } from '@neuralfeed/core/hosts';
import type { PlatformAdapter } from '../types';
import {
  capture,
  clipText,
  findPhrase,
  first,
  hasExpandedToggle,
  hasLabel,
  itemKey,
  outermost,
  pageSource,
  pageUrl,
  videoFormat,
  videoMs,
} from '../dom';
import { labelsFor } from '../labels';

const HOME_SORTS = /^\/(?:best|hot|new|top|rising)?\/?$/;
const FEED_PAGES =
  /^\/(?:(?:best|hot|new|top|rising)\/?)?$|^\/search\/?$|^\/r\/[\w]+\/?(?:(?:best|hot|new|top|rising|controversial)\/?)?$/;
const ALL_FEEDS = /^\/r\/(?:popular|all)\b/;
/** Posts, ads and search results; old.reddit.com marks its posts with data-fullname. */
const ITEM = [
  'shreddit-post',
  'shreddit-ad-post',
  '[data-testid="search-post-unit"]',
  '[data-fullname^="t3_"]',
].join(', ');
const POST_ID = /\/comments\/(\w+)/;

/** Shadow hosts found under a scope, kept until the scope gains or loses children. */
const hostCache = new WeakMap<ParentNode, { children: number; hosts: Element[] }>();

/** The elements under `scope` with an open shadow root (custom elements only, so the walk is short). */
function shadowHosts(scope: ParentNode): Element[] {
  const cached = hostCache.get(scope);
  if (cached?.children === scope.childElementCount) return cached.hosts;
  const hosts = Array.from(scope.querySelectorAll('*')).filter(
    (el) => el.localName.includes('-') && el.shadowRoot !== null,
  );
  hostCache.set(scope, { children: scope.childElementCount, hosts });
  return hosts;
}

/**
 * Every element under `root` that matches, looking inside open shadow roots too. Feeds are
 * searched from their shreddit-feed, so the rest of the page isn't walked.
 */
function deepQueryAll(root: ParentNode, selector: string): Element[] {
  const scope = root.querySelector('shreddit-feed') ?? root;
  const found = Array.from(scope.querySelectorAll(selector));
  for (const host of shadowHosts(scope)) {
    if (host.shadowRoot) found.push(...deepQueryAll(host.shadowRoot, selector));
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
  const id = el.getAttribute('id') ?? el.getAttribute('data-fullname');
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

/** old.reddit.com has no post type; the link's domain says what it is. */
function oldFormat(el: Element, mediaMs: number | undefined): Format {
  const domain = el.getAttribute('data-domain') ?? '';
  if (el.getAttribute('data-is-gallery') === 'true') return 'carousel';
  if (domain.startsWith('self.')) return 'text';
  if (domain === 'v.redd.it') return videoFormat(mediaMs);
  if (domain === 'i.redd.it' || domain === 'i.imgur.com') return 'image';
  return 'link';
}

function format(el: Element, mediaMs: number | undefined): Format {
  if (el.hasAttribute('data-fullname')) return oldFormat(el, mediaMs);
  const type = el.getAttribute('post-type') ?? '';
  if (type === 'video' || type === 'gif') return videoFormat(mediaMs);
  return POST_TYPES[type] ?? 'text';
}

function isAd(el: Element): boolean {
  return (
    el.localName === 'shreddit-ad-post' ||
    el.hasAttribute('is-promoted') ||
    el.hasAttribute('promoted') ||
    el.getAttribute('data-promoted') === 'true'
  );
}

/**
 * Ads are marked by element and attributes, backed up by a Promoted label. Recommendations
 * carry a recommendation-source (empty for joined communities) or a context line such as
 * "Because you visited…". On home, a post with neither readable is `unknown`, not followed.
 * Labels are read in the page's language only.
 */
function itemSource(el: Element): Source {
  const labels = labelsFor(el);
  if (isAd(el) || (labels && hasLabel(el, labels.sponsored))) return 'sponsored';
  const recommendation = el.getAttribute('recommendation-source');
  if (recommendation) return 'suggested';
  if (labels && findPhrase(el, labels.recommended, 'start')) return 'suggested';
  const surface = pageSource(el, (url) => sourceIn(el.ownerDocument, url));
  const onHome = HOME_SORTS.test(pageUrl(el)?.pathname ?? '');
  const readable = recommendation !== null || el.hasAttribute('data-fullname');
  return onHome && !readable ? 'unknown' : surface;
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
  origins: PLATFORM_ORIGINS.reddit,
  isFeedPage: (url) => platformForHost(url.hostname) === 'reddit' && FEED_PAGES.test(url.pathname),
  surfaceSource: (url) => sourceIn(document, url),
  items: (root) => outermost(deepQueryAll(root, ITEM), ITEM),
  extract(el) {
    const id = postId(el);
    if (id === null) return null;
    const mediaMs = videoMs(media(el));
    const title =
      el.getAttribute('post-title') ??
      first(el, '[data-testid="post-title"]', 'a[data-event-action="title"]')?.textContent;
    return {
      key: itemKey('reddit', id),
      format: format(el, mediaMs),
      source: itemSource(el),
      mediaMs,
      author: el.getAttribute('author') ?? el.getAttribute('data-author') ?? undefined,
      text: clipText(title),
    };
  },
  isExpanded: (el) => hasExpandedToggle(el),
  media,
};

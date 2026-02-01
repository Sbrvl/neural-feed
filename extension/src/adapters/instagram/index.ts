import type { Format, Source } from '@neuralfeed/core/domain';
import { PLATFORM_ORIGINS, platformForHost } from '@neuralfeed/core/hosts';
import type { PlatformAdapter } from '../types';
import {
  capture,
  clipText,
  first,
  hasButton,
  hasExpandedToggle,
  hasLabel,
  itemKey,
  longestText,
  outermost,
  pageSource,
  pageUrl,
  videoMs,
} from '../dom';
import { labelsFor } from '../labels';

const FEED_PAGES = /^\/(?:$|reels?\/|explore\/?$|(?:[\w.]+\/)?p\/)/;
/** Home and post pages wrap posts in articles. */
const ARTICLE = 'article';
/** Explore is a grid of permalinks; other pages' grids ("More posts from") are not the feed. */
const TILE = 'main a[href*="/p/"], main a[href*="/reel/"]';
const CODE = /\/(?:p|reels?)\/([\w-]+)/;
/** Profile links: /name/ on posts, /name/reels/ on Reels. */
const PROFILE = /^\/([\w.]+)\/(?:reels\/)?$/;
const NOT_PROFILES = new Set(['explore', 'reels', 'reel', 'p', 'accounts', 'direct', 'stories']);
/**
 * The caption: h1 on posts, the "more" button's text on Reels. Comments sit in lists. Labels
 * such as Sponsored also use dir=auto, so only these blocks are skipped when reading labels.
 */
const CAPTION = 'h1, [role="button"] [dir="auto"]';
const COMMENTS = 'ul';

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

const onExplore = (el: Element) => pageUrl(el)?.pathname.startsWith('/explore') === true;

function items(root: ParentNode): Element[] {
  const reels = Array.from(root.querySelectorAll('main video'))
    .filter((video) => video.closest(ARTICLE) === null && video.closest(TILE) === null)
    .map(reelOf);
  const tiles = Array.from(root.querySelectorAll(TILE)).filter(onExplore);
  const posts = outermost([...root.querySelectorAll(ARTICLE), ...tiles], `${ARTICLE}, ${TILE}`);
  const loose = posts.filter((post) => !reels.some((reel) => reel.contains(post)));
  return [...reels, ...loose].sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
}

/** Codes handed to reels from the URL, so one code never names two reels. */
const urlCodes = new WeakMap<Element, string>();
const urlCodeOwners = new Map<string, WeakRef<Element>>();

/** True when the element spans the middle of the viewport, where the playing reel sits. */
function atViewportCentre(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  if (!view) return false;
  const box = el.getBoundingClientRect();
  const middle = view.innerHeight / 2;
  return box.height > 0 && box.top <= middle && box.bottom >= middle;
}

/**
 * A reel with no permalink takes the code in the URL, which names the reel on screen. Only the
 * reel that is playing at the viewport centre gets it, and a code given to one reel is never
 * given to another, so a URL that lags the scroll can't mislabel the next reel.
 */
function codeFromUrl(el: Element): string | null {
  const known = urlCodes.get(el);
  if (known) return known;
  const video = el.querySelector('video');
  if (!video || video.paused || !atViewportCentre(el)) return null;
  const code = capture(pageUrl(el)?.pathname, CODE);
  if (!code) return null;
  const owner = urlCodeOwners.get(code)?.deref();
  if (owner && owner !== el && owner.isConnected && owner.ownerDocument === el.ownerDocument) {
    return null;
  }
  urlCodes.set(el, code);
  urlCodeOwners.set(code, new WeakRef(el));
  return code;
}

function code(el: Element): string | null {
  const own = capture(el.getAttribute('href'), CODE);
  if (own) return own;
  for (const link of el.querySelectorAll('a[href]')) {
    const found = capture(link.getAttribute('href'), CODE);
    if (found) return found;
  }
  return el.localName === ARTICLE ? null : codeFromUrl(el);
}

function author(el: Element): string | undefined {
  for (const link of el.querySelectorAll('a[href]')) {
    const name = capture(link.getAttribute('href'), PROFILE);
    if (name && !NOT_PROFILES.has(name)) return name;
  }
  return undefined;
}

/** A carousel shows its slides in a list with a next control. */
function format(el: Element): Format {
  const next = labelsFor(el)?.next ?? [];
  const slides = el.querySelectorAll('ul > li img, ul > li video').length;
  const controls = Array.from(el.querySelectorAll('button[aria-label]')).some((button) =>
    next.includes(button.getAttribute('aria-label') ?? ''),
  );
  if (slides > 1 && controls) return 'carousel';
  if (el.querySelector('video') || el.matches('a[href*="/reel/"]')) return 'short_video';
  return 'image';
}

/**
 * Sponsored and Paid partnership labels, then a Suggested label or a Follow button, decide;
 * without them, the surface does. A page in a language the tables don't cover is `unknown`.
 */
function itemSource(el: Element): Source {
  const labels = labelsFor(el);
  if (!labels) return 'unknown';
  const skip = `${CAPTION}, ${COMMENTS}`;
  if (hasLabel(el, [...labels.sponsored, ...labels.paidPartnership], skip)) return 'sponsored';
  if (hasLabel(el, labels.suggested, skip) || hasButton(el, labels.follow)) return 'suggested';
  return pageSource(el, surfaceSource);
}

function caption(el: Element): string | undefined {
  const heading = first(el, 'h1');
  if (heading) return clipText(heading.textContent);
  return longestText(el, '[role="button"] [dir="auto"]');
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
    return {
      key: itemKey('instagram', id),
      format: format(el),
      source: itemSource(el),
      mediaMs: videoMs(el.querySelector('video')),
      author: author(el),
      text: caption(el),
    };
  },
  isExpanded: (el) => hasExpandedToggle(el),
  media: (el) => el.querySelector('video'),
};

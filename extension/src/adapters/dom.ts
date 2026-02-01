import type { Format, ItemKey, Platform, Source } from '@neuralfeed/core/domain';
import { MAX_TEXT_CHARS } from '@neuralfeed/core/constants';

/** YouTube's limit for a Short. Videos up to this long count as short video on every platform. */
export const SHORT_VIDEO_MAX_MS = 3 * 60_000;

/** The URL of the page an element is on, or null for a detached document without one. */
export function pageUrl(el: Element): URL | null {
  return URL.parse(el.ownerDocument.URL);
}

/** The source the page an element is on implies; `unknown` when the page has no URL. */
export function pageSource(el: Element, surfaceSource: (url: URL) => Source): Source {
  const url = pageUrl(el);
  return url ? surfaceSource(url) : 'unknown';
}

/** The first element under `root` that matches the earliest selector that matches anything. */
export function first(root: ParentNode, ...selectors: string[]): Element | null {
  for (const selector of selectors) {
    const match = root.querySelector(selector);
    if (match) return match;
  }
  return null;
}

/** The elements that have no ancestor matching `selector`, so nested matches count once. */
export function outermost(els: Iterable<Element>, selector: string): Element[] {
  return Array.from(els).filter((el) => el.parentElement?.closest(selector) == null);
}

export function itemKey(platform: Platform, id: string): ItemKey {
  return `${platform}:${id.slice(0, 200)}`;
}

/** The first capture group of `pattern` in `text`, or null. */
export function capture(text: string | null | undefined, pattern: RegExp): string | null {
  return text?.match(pattern)?.[1] ?? null;
}

/** Text with whitespace squeezed and cut to MAX_TEXT_CHARS, or undefined when there is none. */
export function clipText(text: string | null | undefined): string | undefined {
  const squeezed = text?.replace(/\s+/g, ' ').trim();
  return squeezed ? squeezed.slice(0, MAX_TEXT_CHARS) : undefined;
}

/** The longest text among the elements under `root` that match `selector`, clipped. */
export function longestText(root: Element, selector: string): string | undefined {
  let longest = '';
  for (const el of root.querySelectorAll(selector)) {
    const text = el.textContent.trim();
    if (text.length > longest.length) longest = text;
  }
  return clipText(longest);
}

const SHOW_ELEMENT = 0x1;
const FILTER_ACCEPT = 1;
const FILTER_REJECT = 2;

/**
 * The first element under `root` (root included) for which `test` holds, in document order.
 * Subtrees matching `ignore` (the post's own text, comments) are skipped whole, and the walk
 * stops at the first match, so callers pass the smallest block that can hold what they look for.
 */
export function findElement(
  root: Element,
  test: (el: Element) => boolean,
  ignore?: string,
): Element | null {
  const walker = root.ownerDocument.createTreeWalker(root, SHOW_ELEMENT, {
    acceptNode: (node) =>
      ignore !== undefined && (node as Element).matches(ignore) ? FILTER_REJECT : FILTER_ACCEPT,
  });
  for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
    const el = node as Element;
    if (test(el)) return el;
  }
  return null;
}

/**
 * True when an element under `root` with no element children reads exactly one of `labels`,
 * the way platforms print Sponsored or Promoted. Leaves inside `ignore` don't count, so a
 * post that says "Ad" isn't an ad.
 */
export function hasLabel(root: Element, labels: readonly string[], ignore?: string): boolean {
  const isLabel = (el: Element) =>
    el.childElementCount === 0 && labels.includes(el.textContent.trim());
  return findElement(root, isLabel, ignore) !== null;
}

/** Texts this long or longer are post text, never a platform's own label or header line. */
const MAX_PHRASE_CHARS = 160;

/** The first short element under `root` whose text starts or ends with one of `phrases`. */
export function findPhrase(
  root: Element,
  phrases: readonly string[],
  at: 'start' | 'end',
  ignore?: string,
): Element | null {
  const matches = (el: Element) => {
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    if (text.length === 0 || text.length >= MAX_PHRASE_CHARS) return false;
    return phrases.some((phrase) =>
      at === 'start' ? text.startsWith(phrase) : text.endsWith(phrase),
    );
  };
  return findElement(root, matches, ignore);
}

/**
 * True when a button's text or label starts with one of `words` ("Follow", "Follow Ada"), as a
 * whole word, so "Following" doesn't count.
 */
export function hasButton(root: Element, words: readonly string[]): boolean {
  const offers = (label: string) =>
    words.some((word) => label === word || label.startsWith(`${word} `));
  return Array.from(root.querySelectorAll('button, [role="button"]')).some(
    (button) =>
      offers(button.textContent.trim()) || offers(button.getAttribute('aria-label')?.trim() ?? ''),
  );
}

const MORE_OR_LESS = /\b(?:more|less)\b/i;

/** True when a "see more" toggle under `root` reports itself expanded. */
export function hasExpandedToggle(root: Element): boolean {
  return Array.from(root.querySelectorAll('[aria-expanded="true"]')).some((toggle) =>
    MORE_OR_LESS.test(toggle.getAttribute('aria-label') ?? toggle.textContent),
  );
}

/** The length of a video in milliseconds once the player knows it. */
export function videoMs(video: HTMLMediaElement | null | undefined): number | undefined {
  const seconds = video?.duration;
  return seconds !== undefined && Number.isFinite(seconds) && seconds > 0
    ? Math.round(seconds * 1000)
    : undefined;
}

/** Short or long video by length; a video of unknown length counts as long. */
export function videoFormat(mediaMs: number | undefined): Format {
  return mediaMs !== undefined && mediaMs <= SHORT_VIDEO_MAX_MS ? 'short_video' : 'long_video';
}

import type { Format, ItemKey, Platform, Source } from '@neuralfeed/core/domain';

/** What an adapter reads from one feed item on the page. */
export interface ExtractedItem {
  key: ItemKey;
  format: Format;
  /** The item's own label (Sponsored, Promoted) when it has one, otherwise the surface's source. */
  source: Source;
  mediaMs?: number;
  author?: string;
  /** Up to MAX_TEXT_CHARS of visible text, sent for classification and never stored (D22). */
  text?: string;
}

/**
 * Reads one platform's pages (D23, D25). Adapters only read the DOM: they own no timers,
 * observers or listeners, and never change the page. The attention tracker drives them.
 */
export interface PlatformAdapter {
  readonly platform: Platform;
  /** Match patterns for the optional host permission and the runtime content script. */
  readonly origins: readonly string[];
  /** True on pages whose items are tracked (feeds, Shorts, search results). */
  isFeedPage(url: URL): boolean;
  /** The source the page itself implies: Following is `followed`, For You is `suggested`. */
  surfaceSource(url: URL): Source;
  /** Feed item elements under `root`, in document order. */
  items(root: ParentNode): Element[];
  /** Null when the element can't be identified yet, for example while it is still loading. */
  extract(el: Element): ExtractedItem | null;
  /** True once the user has opened "see more" on the item. */
  isExpanded(el: Element): boolean;
  /** The item's video or audio, for platforms where playback counts as activity. */
  media?(el: Element): HTMLMediaElement | null;
}

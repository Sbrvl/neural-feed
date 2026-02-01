import type { ExtractedItem, PlatformAdapter } from '../adapters/types';

/** The focal item must reach into this band of the viewport, given as fractions of its height. */
export const FOCAL_BAND = [0.25, 0.75] as const;

export interface VerticalExtent {
  top: number;
  bottom: number;
}

/**
 * Index of the focal item: the most visible item in the central band of the viewport (D21).
 * An item counts as visible when half of it is on screen, or, for items taller than the
 * viewport, when it covers half the viewport. Ties go to the first item. -1 when none qualifies.
 */
export function pickFocal(extents: readonly VerticalExtent[], viewportHeight: number): number {
  const bandTop = viewportHeight * FOCAL_BAND[0];
  const bandBottom = viewportHeight * FOCAL_BAND[1];
  let best = -1;
  let bestScore = 0;
  extents.forEach(({ top, bottom }, index) => {
    const height = bottom - top;
    const onScreen = Math.min(bottom, viewportHeight) - Math.max(top, 0);
    const visible =
      height > 0 &&
      (onScreen >= height / 2 || (height > viewportHeight && onScreen >= viewportHeight / 2));
    const score = Math.min(bottom, bandBottom) - Math.max(top, bandTop);
    if (visible && score > bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return best;
}

export interface ItemIndex {
  /** The adapter's item elements, re-queried after the feed's children change. */
  elements(): readonly Element[];
  /** The element's item, extracted again whenever anything inside it changed (virtualised feeds reuse nodes). */
  extract(el: Element): ExtractedItem | null;
  dispose(): void;
}

/** Maps feed nodes to items, invalidating an entry whenever its node is mutated. */
export function createItemIndex(adapter: PlatformAdapter, doc: Document): ItemIndex {
  const extracted = new WeakMap<Element, ExtractedItem | null>();
  let elements: readonly Element[] | null = null;

  const invalidate = (records: readonly MutationRecord[]) => {
    for (const record of records) {
      if (record.type === 'childList') elements = null;
      for (let node: Node | null = record.target; node !== null; node = node.parentNode)
        if (node instanceof Element) extracted.delete(node);
    }
  };
  const observer = new MutationObserver(invalidate);
  observer.observe(doc, { subtree: true, childList: true, attributes: true, characterData: true });

  return {
    elements() {
      // Apply mutations still waiting for the observer's callback, so a tick never reads a stale item.
      invalidate(observer.takeRecords());
      elements ??= adapter.items(doc);
      return elements;
    },
    extract(el) {
      if (!extracted.has(el)) extracted.set(el, adapter.extract(el));
      return extracted.get(el) ?? null;
    },
    dispose() {
      observer.disconnect();
    },
  };
}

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
  /** The adapter's item elements, re-queried after a feed container's children change. */
  elements(): readonly Element[];
  /** The element's item, extracted again whenever anything inside it changed (virtualised feeds reuse nodes). */
  extract(el: Element): ExtractedItem | null;
  dispose(): void;
}

/**
 * Maps feed nodes to items. Only the feeds' containers are observed, for added and removed nodes
 * anywhere inside them (virtualised feeds reuse a node by replacing its content); the records
 * are applied once per tick, when the tracker next asks for elements.
 */
export function createItemIndex(adapter: PlatformAdapter, doc: Document): ItemIndex {
  const extracted = new WeakMap<Element, ExtractedItem | null>();
  const observed = new WeakSet<Element>();
  const pending: MutationRecord[] = [];
  let elements: readonly Element[] = [];

  const observer = new MutationObserver((records) => {
    pending.push(...records);
  });

  const applyPending = () => {
    pending.push(...observer.takeRecords());
    for (const record of pending.splice(0)) {
      if (record.target instanceof Element && observed.has(record.target)) elements = [];
      for (let node: Node | null = record.target; node !== null; node = node.parentNode) {
        if (node instanceof Element) extracted.delete(node);
        if (node instanceof Element && observed.has(node)) break;
      }
    }
  };

  return {
    elements() {
      applyPending();
      // Re-query when the feed is empty, changed, or was swapped out of the page.
      if (elements.length === 0 || elements[0]?.isConnected !== true) {
        elements = adapter.items(doc);
        for (const container of new Set(elements.map((el) => el.parentElement))) {
          if (container === null || observed.has(container)) continue;
          observed.add(container);
          observer.observe(container, { childList: true, subtree: true });
        }
      }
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

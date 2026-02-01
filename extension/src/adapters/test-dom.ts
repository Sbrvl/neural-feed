import * as fc from 'fast-check';
import { Window } from 'happy-dom';
import { expect } from 'vitest';
import type { PlatformAdapter } from './types';

/** Test helper: marks a fixture video as playing or paused. */
export function play(video: Element | null | undefined, playing = true): void {
  if (!video) throw new Error('Fixture has no video to play.');
  Object.defineProperty(video, 'paused', { value: !playing, configurable: true });
}

export function at(pathname: string): Location {
  return { pathname } as Location;
}

/** Test helper: a fresh document at `url` holding a fixture's HTML. */
export function pageAt(url: string, html: string): Document {
  const win = new Window({ url });
  win.document.write(html);
  // happy-dom's own Document type mirrors the DOM's; adapters read it through the standard one.
  return win.document as unknown as Document;
}

/**
 * Test helper: extracting any items again, in any order, or from a fresh copy of the element
 * gives the key it gave the first time, so a re-rendered item is still the same item.
 */
export async function expectStableKeys(adapter: PlatformAdapter, doc: Document): Promise<void> {
  const items = adapter.items(doc);
  const keys = new Map(items.map((el) => [el, adapter.extract(el)?.key]));
  await fc.assert(
    fc.property(fc.shuffledSubarray(items), (picked) => {
      for (const el of picked) {
        const copy = el.cloneNode(true) as Element;
        el.after(copy);
        const again = [adapter.extract(el)?.key, adapter.extract(copy)?.key];
        copy.remove();
        expect(again).toEqual([keys.get(el), keys.get(el)]);
      }
    }),
  );
}

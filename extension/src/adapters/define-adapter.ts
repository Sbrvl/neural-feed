import type { PlatformAdapter } from './types';

export const POLL_INTERVAL_MS = 500;

/**
 * All three platforms are single-page apps whose players swap clips without events an isolated
 * content script can hook, so every adapter polls its clipId and reports changes.
 */
export function defineAdapter(spec: Omit<PlatformAdapter, 'observe'>): PlatformAdapter {
  return {
    ...spec,
    observe(onClipChange) {
      let last = spec.clipId(document, location);
      const timer = setInterval(() => {
        const next = spec.clipId(document, location);
        if (next === null || next === last) return;
        last = next;
        onClipChange(next);
      }, POLL_INTERVAL_MS);
      return () => {
        clearInterval(timer);
      };
    },
  };
}

export function hostOf(url: string): string | undefined {
  return URL.parse(url)?.hostname;
}

/** The first video that is playing, which is the clip the user is watching. */
export function playingVideo(doc: Document): HTMLVideoElement | undefined {
  return Array.from(doc.querySelectorAll('video')).find((v) => !v.paused && !v.ended);
}

export function firstMatch(text: string | null | undefined, pattern: RegExp): string | null {
  return text?.match(pattern)?.[1] ?? null;
}

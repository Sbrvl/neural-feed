export type Platform = 'instagram' | 'tiktok' | 'youtube';

export interface PlatformAdapter {
  platform: Platform;
  /** The site the content script runs on. */
  hostname: string;
  /** True when the URL is a page where this platform plays short clips. */
  matches(url: string): boolean;
  /** Stable id of the clip on screen, or null while none is identifiable. */
  clipId(doc: Document, loc: Location): string | null;
  /** Calls onClipChange each time a different clip comes on screen. Returns a dispose function. */
  observe(onClipChange: (clipId: string) => void): () => void;
}

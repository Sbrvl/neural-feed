import { hashHandle, type Format, type Platform, type Source } from '@neuralfeed/core/domain';
import { feedAdapterFor } from './feed';
import { pageUrl } from './dom';

export interface SmokeSample {
  key: string;
  source: Source;
  format: Format;
  /** hashHandle of the author, as rollups keep it: the report never prints a handle. */
  authorHash?: string;
  mediaMs?: number;
  /** The length of the text only: the smoke report never prints post text. */
  textChars: number;
  expanded: boolean;
}

/** What the adapter for the open page reads from it, for checking adapters on live sites. */
export interface SmokeReport {
  platform: Platform;
  feedPage: boolean;
  surfaceSource: Source;
  items: number;
  /** Items the adapter could not identify yet (loading, virtualised, or a selector that broke). */
  unidentified: number;
  bySource: Partial<Record<Source, number>>;
  byFormat: Partial<Record<Format, number>>;
  withAuthor: number;
  withText: number;
  withMedia: number;
  samples: SmokeSample[];
}

const SAMPLES = 8;

function count<K extends string>(values: K[]): Partial<Record<K, number>> {
  const counts: Partial<Record<K, number>> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

/** Null when no adapter covers the page's site. */
export function smokeReport(doc: Document): SmokeReport | null {
  const url = pageUrl(doc.documentElement);
  const adapter = url && feedAdapterFor(url);
  if (!url || !adapter) return null;
  const elements = adapter.items(doc);
  const read = elements.flatMap((el) => {
    const item = adapter.extract(el);
    return item ? [{ el, item }] : [];
  });
  const items = read.map(({ item }) => item);
  return {
    platform: adapter.platform,
    feedPage: adapter.isFeedPage(url),
    surfaceSource: adapter.surfaceSource(url),
    items: elements.length,
    unidentified: elements.length - read.length,
    bySource: count(items.map((item) => item.source)),
    byFormat: count(items.map((item) => item.format)),
    withAuthor: items.filter((item) => item.author !== undefined).length,
    withText: items.filter((item) => item.text !== undefined).length,
    withMedia: items.filter((item) => item.mediaMs !== undefined).length,
    samples: read.slice(0, SAMPLES).map(({ el, item }) => ({
      key: item.key,
      source: item.source,
      format: item.format,
      authorHash: item.author === undefined ? undefined : hashHandle(adapter.platform, item.author),
      mediaMs: item.mediaMs,
      textChars: item.text?.length ?? 0,
      expanded: adapter.isExpanded(el),
    })),
  };
}

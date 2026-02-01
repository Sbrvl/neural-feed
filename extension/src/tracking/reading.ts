import { isProbablyReaderable, Readability } from '@mozilla/readability';
import type { Category } from '@neuralfeed/core/domain';
import { LONGFORM_MIN_WORDS, MAX_TEXT_CHARS } from '@neuralfeed/core/constants';
/** Pages with more elements than this are not measured: cloning them would stall the page. */
export const MAX_MEASURED_ELEMENTS = 15_000;
/** Scrolling slower than this, averaged over READING_WINDOW_MS, is consistent with reading. */
export const READING_MAX_PX_PER_S = 120;
export const READING_WINDOW_MS = 30_000;

export interface ReadingMeasure {
  /** Words in the main content; the text itself is dropped once counted (D38). */
  words: number;
  categoryHint?: Category;
  /** The start of a long-form page's main content, for the topic classifier only (D22). */
  textSample?: string;
}

const countWords = (text: string) => text.match(/\S+/g)?.length ?? 0;

/**
 * Measures the page's main content with Readability, on a copy so the page is never changed.
 * Pages Readability judges unreadable (apps, feeds), and very large pages, have no main content.
 */
export function measureReading(doc: Document): ReadingMeasure {
  if (doc.getElementsByTagName('*').length > MAX_MEASURED_ELEMENTS) return { words: 0 };
  const ogType = doc.querySelector('meta[property="og:type"]')?.getAttribute('content') ?? '';
  const text = isProbablyReaderable(doc)
    ? (new Readability(doc.cloneNode(true) as Document).parse()?.textContent ?? '')
    : '';
  const words = countWords(text);
  const longText = words >= LONGFORM_MIN_WORDS;
  const longform = longText && (ogType === 'article' || doc.querySelector('article') !== null);
  const categoryHint: Category | undefined = ogType.startsWith('video')
    ? 'video'
    : longform
      ? 'longform'
      : undefined;
  const textSample = longText ? text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_CHARS) : '';
  return {
    words,
    ...(categoryHint !== undefined && { categoryHint }),
    ...(textSample !== '' && { textSample }),
  };
}

/** Tracks scroll speed to tell reading apart from skimming. */
export function createScrollPace() {
  const samples: { at: number; y: number }[] = [];
  return {
    sample(at: number, y: number): void {
      samples.push({ at, y });
      while ((samples[0]?.at ?? at) < at - READING_WINDOW_MS) samples.shift();
    },
    /** True while the average scroll speed over the window is a reading pace. */
    reading(): boolean {
      let distance = 0;
      for (let i = 1; i < samples.length; i++)
        distance += Math.abs((samples[i]?.y ?? 0) - (samples[i - 1]?.y ?? 0));
      return distance <= (READING_MAX_PX_PER_S * READING_WINDOW_MS) / 1_000;
    },
    reset(): void {
      samples.length = 0;
    },
  };
}

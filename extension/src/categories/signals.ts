import type { Category } from '@neuralfeed/core/domain';

/** What the content script can see on a page, measured without keeping any text (D22, D38). */
export interface PageSignals {
  /** The page's `og:type` meta value, if any, as written. */
  ogType?: string;
  /** Whether the page has an `<article>` element. */
  hasArticleElement: boolean;
  /** Words in the main content, as Readability extracts it. */
  wordCount: number;
  /** Whether the page has a sizeable editable area: a rich-text or code editor, or a textarea. */
  hasEditor: boolean;
  /** `<video>` elements large enough to be the page's subject, not a thumbnail. */
  videoCount: number;
}

/** Main content this long is long-form reading; it matches the deep-read threshold (D33). */
export const LONGFORM_MIN_WORDS = 600;

/**
 * A category for a site the bundled lists do not know, from its page signals. The first rule
 * that matches wins: an editor means work, a main video means video, long main content means
 * long-form, a short article means news, and anything else is other.
 */
export function categoryFromSignals(signals: PageSignals): Category {
  const ogType = signals.ogType?.trim().toLowerCase() ?? '';
  const isArticle = ogType === 'article' || signals.hasArticleElement;
  if (signals.hasEditor) return 'work';
  if (
    ogType.startsWith('video') ||
    (signals.videoCount > 0 && signals.wordCount < LONGFORM_MIN_WORDS)
  ) {
    return 'video';
  }
  if (signals.wordCount >= LONGFORM_MIN_WORDS) return 'longform';
  if (isArticle) return 'news';
  return 'other';
}

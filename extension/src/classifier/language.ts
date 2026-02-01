/** What a language detector reports; `chrome.i18n.detectLanguage` returns this shape. */
export interface LanguageDetection {
  isReliable?: boolean;
  languages: readonly { language: string; percentage: number }[];
}

/** The browser's language detector (CLD), injected so the classifier runs and tests anywhere. */
export type DetectLanguage = (text: string) => Promise<LanguageDetection>;

/** A share at or above this counts as a confident answer even when CLD calls it unreliable. */
export const CONFIDENT_PERCENTAGE = 80;

/**
 * True only when the detector confidently names a language other than English. CLD often
 * returns nothing, `und` or an unreliable guess for tweet-length text; those still get
 * classified, since most of what the extension sees is English and the cost of a wrong guess is
 * one topic, while the cost of skipping is losing most short posts.
 */
export function isConfidentlyNotEnglish({ isReliable, languages }: LanguageDetection): boolean {
  let top: { language: string; percentage: number } | undefined;
  for (const candidate of languages) {
    if (!top || candidate.percentage > top.percentage) top = candidate;
  }
  if (!top || top.language === 'und' || top.language === 'en' || top.language.startsWith('en-')) {
    return false;
  }
  return isReliable === true || top.percentage >= CONFIDENT_PERCENTAGE;
}

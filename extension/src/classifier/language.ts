/** What a language detector reports; `chrome.i18n.detectLanguage` returns this shape. */
export interface LanguageDetection {
  languages: readonly { language: string; percentage: number }[];
}

/** The browser's language detector (CLD), injected so the classifier runs and tests anywhere. */
export type DetectLanguage = (text: string) => Promise<LanguageDetection>;

/**
 * True when English is the language with the largest share. `isReliable` is ignored on purpose:
 * CLD rarely marks a short post reliable, and short posts are most of what gets classified.
 */
export function isEnglish({ languages }: LanguageDetection): boolean {
  let top: { language: string; percentage: number } | undefined;
  for (const candidate of languages) {
    if (!top || candidate.percentage > top.percentage) top = candidate;
  }
  return top !== undefined && (top.language === 'en' || top.language.startsWith('en-'));
}

/**
 * Applies the cached theme before React renders, so a dark choice never flashes light. Each
 * entry imports this module first; it is a module rather than an inline script because MV3's
 * content security policy forbids inline scripts.
 */

/** "system" follows prefers-color-scheme; light and dark override it. */
export type ThemePreference = 'system' | 'light' | 'dark';

/** localStorage key of the last preference applied; the settings store stays the source of truth. */
export const THEME_CACHE_KEY = 'nf-theme';

/** Sets data-theme on the root element; tokens.css does the rest. */
export function applyTheme(preference: ThemePreference, root: HTMLElement): void {
  if (preference === 'system') root.removeAttribute('data-theme');
  else root.dataset.theme = preference;
}

// Not named "storage": the extension's build auto-imports WXT's storage under that name.
export function bootTheme(store: Storage, root: HTMLElement): void {
  let cached: string | null = null;
  try {
    cached = store.getItem(THEME_CACHE_KEY);
  } catch (error) {
    // Storage can be blocked; the page then follows the system scheme until settings load.
    console.warn('NeuralFeed could not read the cached theme', error);
  }
  if (cached === 'light' || cached === 'dark') applyTheme(cached, root);
}

bootTheme(window.localStorage, document.documentElement);

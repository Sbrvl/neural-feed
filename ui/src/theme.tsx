import { useEffect } from 'react';
import { useMediaQuery } from './media';

/** "system" follows prefers-color-scheme; light and dark override it. */
export type ThemePreference = 'system' | 'light' | 'dark';

/**
 * Sets the theme on the root element. Tokens use light-dark(), so this only sets data-theme
 * (and color-scheme follows from tokens.css).
 */
export function applyTheme(preference: ThemePreference, root: HTMLElement): void {
  if (preference === 'system') root.removeAttribute('data-theme');
  else root.dataset.theme = preference;
}

/** Applies the preference to <html> while mounted. */
export function useTheme(preference: ThemePreference): void {
  useEffect(() => {
    applyTheme(preference, document.documentElement);
  }, [preference]);
}

/** The scheme actually showing, for drawing outside CSS (such as the share card canvas). */
export function useResolvedTheme(preference: ThemePreference): 'light' | 'dark' {
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');
  if (preference !== 'system') return preference;
  return systemDark ? 'dark' : 'light';
}

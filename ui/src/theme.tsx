import { useEffect } from 'react';
import { useMediaQuery } from './media';
import { applyTheme, THEME_CACHE_KEY, type ThemePreference } from './theme-boot';

export { applyTheme, type ThemePreference };

/** Applies the preference to <html> while mounted, and caches it for the next page's boot. */
export function useTheme(preference: ThemePreference): void {
  useEffect(() => {
    applyTheme(preference, document.documentElement);
    try {
      window.localStorage.setItem(THEME_CACHE_KEY, preference);
    } catch (error) {
      console.warn('NeuralFeed could not cache the theme', error);
    }
  }, [preference]);
}

/** The scheme actually showing, for drawing outside CSS (such as the share card canvas). */
export function useResolvedTheme(preference: ThemePreference): 'light' | 'dark' {
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');
  if (preference !== 'system') return preference;
  return systemDark ? 'dark' : 'light';
}

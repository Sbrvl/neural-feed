import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, useResolvedTheme, useTheme } from './theme';
import { bootTheme, THEME_CACHE_KEY } from './theme-boot';

function mockScheme(dark: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: dark,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.spyOn(window, 'matchMedia').mockReturnValue(query as unknown as MediaQueryList);
  return {
    set(next: boolean) {
      query.matches = next;
      for (const fn of listeners) fn();
    },
  };
}

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.clear();
});

describe('theme', () => {
  it('sets an override and clears it for system', () => {
    const root = document.createElement('html');
    applyTheme('dark', root);
    expect(root.dataset.theme).toBe('dark');
    applyTheme('system', root);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('applies the preference to the document while mounted', () => {
    const { rerender } = renderHook(
      ({ p }) => {
        useTheme(p);
      },
      { initialProps: { p: 'light' as 'light' | 'system' } },
    );
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe('light');
    rerender({ p: 'system' });
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('follows the system scheme unless overridden', () => {
    const scheme = mockScheme(false);
    const { result, rerender } = renderHook(({ p }) => useResolvedTheme(p), {
      initialProps: { p: 'system' as 'system' | 'light' },
    });
    expect(result.current).toBe('light');
    act(() => {
      scheme.set(true);
    });
    expect(result.current).toBe('dark');
    rerender({ p: 'light' });
    expect(result.current).toBe('light');
  });
});

describe('theme boot', () => {
  it('applies a cached override before React renders', () => {
    const root = document.createElement('html');
    localStorage.setItem(THEME_CACHE_KEY, 'dark');
    bootTheme(localStorage, root);
    expect(root.dataset.theme).toBe('dark');
  });

  it('leaves system and unknown values to the media query', () => {
    const root = document.createElement('html');
    for (const value of ['system', 'sepia']) {
      localStorage.setItem(THEME_CACHE_KEY, value);
      bootTheme(localStorage, root);
      expect(root.hasAttribute('data-theme')).toBe(false);
    }
  });

  it('survives blocked storage', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const blocked = {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError');
      },
    } as unknown as Storage;
    const root = document.createElement('html');
    bootTheme(blocked, root);
    expect(root.hasAttribute('data-theme')).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });
});

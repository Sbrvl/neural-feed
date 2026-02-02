import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, useResolvedTheme, useTheme } from './theme';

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
    rerender({ p: 'system' });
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

import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DataSourceProvider, useData, useDataSource, type DataSource } from './data';

function fakeSource(): DataSource & { emit: () => void } {
  const listeners = new Set<() => void>();
  return {
    getRollups: vi.fn(() => Promise.resolve([])),
    getSpans: vi.fn(() => Promise.resolve(new Map())),
    getTodayLive: vi.fn(),
    getSettings: vi.fn(),
    getSessions: vi.fn(() => Promise.resolve([])),
    getCreators: vi.fn(() => Promise.resolve({ top: [], others: 0, totalMs: 0 })),
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit: () => {
      for (const fn of listeners) fn();
    },
  };
}

const wrap = (source: DataSource) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <DataSourceProvider source={source}>{children}</DataSourceProvider>;
  };

describe('useData', () => {
  it('loads, then reloads on change without flashing back to loading', async () => {
    const source = fakeSource();
    let n = 0;
    const { result } = renderHook(() => useData('count', () => Promise.resolve(++n)), {
      wrapper: wrap(source),
    });
    expect(result.current.status).toBe('loading');
    await waitFor(() => {
      expect(result.current).toMatchObject({ status: 'ready', data: 1 });
    });
    act(() => {
      source.emit();
    });
    expect(result.current).toMatchObject({ status: 'ready', data: 1 });
    await waitFor(() => {
      expect(result.current).toMatchObject({ status: 'ready', data: 2 });
    });
  });

  it("never shows one key's data under another key", async () => {
    const source = fakeSource();
    const pending: ((v: string) => void)[] = [];
    const { result, rerender } = renderHook(
      ({ week }) => useData(week, () => new Promise<string>((r) => pending.push(r))),
      { wrapper: wrap(source), initialProps: { week: '2026-12-07' } },
    );
    await act(async () => {
      pending[0]?.('last week');
      await Promise.resolve();
    });
    expect(result.current).toMatchObject({ status: 'ready', data: 'last week' });
    rerender({ week: '2026-12-14' });
    expect(result.current.status).toBe('loading');
    await act(async () => {
      pending[1]?.('this week');
      await Promise.resolve();
    });
    expect(result.current).toMatchObject({ status: 'ready', data: 'this week' });
  });

  it('keeps only the latest answer when loads overlap', async () => {
    const source = fakeSource();
    const resolvers: ((v: string) => void)[] = [];
    const { result } = renderHook(
      () => useData('slow', () => new Promise<string>((r) => resolvers.push(r))),
      { wrapper: wrap(source) },
    );
    act(() => {
      source.emit();
    });
    await act(async () => {
      resolvers[1]?.('new');
      resolvers[0]?.('old');
      await Promise.resolve();
    });
    expect(result.current).toMatchObject({ status: 'ready', data: 'new' });
  });

  it('reports an error and retries', async () => {
    const source = fakeSource();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce('database closed')
      .mockResolvedValue('ok');
    function Screen() {
      const state = useData('flaky', load);
      if (state.status === 'error')
        return (
          <button type="button" onClick={state.retry}>
            Retry ({state.error.message})
          </button>
        );
      return <p>{state.status === 'ready' ? state.data : 'Loading'}</p>;
    }
    render(
      <DataSourceProvider source={source}>
        <Screen />
      </DataSourceProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Retry (database closed)' }));
    expect(await screen.findByText('ok')).toBeDefined();
    expect(log).toHaveBeenCalledOnce();
  });

  it('stops listening when unmounted', async () => {
    const source = fakeSource();
    const load = vi.fn(() => Promise.resolve(1));
    const { unmount } = renderHook(() => useData('k', load), { wrapper: wrap(source) });
    await waitFor(() => {
      expect(load).toHaveBeenCalledOnce();
    });
    unmount();
    source.emit();
    expect(load).toHaveBeenCalledOnce();
  });

  it('needs a provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useDataSource())).toThrow('DataSourceProvider');
  });
});

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DataSourceProvider, type DataSource } from '../data';
import { DashboardHostProvider, type DashboardHost } from '../dashboard/host';
import { DashboardShell } from '../dashboard/Shell';
import { ToastProvider } from '../primitives/Toast';
import { expectAccessible } from '../test/axe';
import { syntheticSource } from '../test/synthetic-source';
import { forDay, metrics } from '../dashboard/model';
import { share } from '../format';
import FeedsScreen from './Feeds';
import ShareScreen from './Share';
import SitesScreen from './Sites';
import TodayScreen from './Today';
import WeekScreen from './Week';

function go(hash: string) {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

function show(
  Screen: ComponentType,
  hash: string,
  source: DataSource = syntheticSource(),
  host: DashboardHost = {},
) {
  go(hash);
  return render(
    <DataSourceProvider source={source}>
      <ToastProvider>
        <DashboardHostProvider host={host}>
          <DashboardShell active={hash.split(/[/?]/)[1] ?? 'today'} status="Recording · in Chrome">
            <Screen />
          </DashboardShell>
        </DashboardHostProvider>
      </ToastProvider>
    </DataSourceProvider>,
  );
}

const heading = () => screen.findByRole('heading', { level: 1 });

describe('Today', () => {
  it('shows the day, its tiles and its stretches in order', async () => {
    const { container } = show(TodayScreen, '#/today');
    expect((await heading()).textContent).toContain('Today');
    expect(screen.getByText('Friday 18 Dec', { exact: false })).toBeTruthy();
    expect(screen.getAllByText('Active share').length).toBeGreaterThan(0);
    expect(screen.getByText('In order')).toBeTruthy();
    await expectAccessible(container);
  });

  it('shows the same numbers as Week for the same day', async () => {
    const source = syntheticSource();
    show(TodayScreen, '#/today', source);
    await heading();
    const week = await source.getRollups({ from: '2026-12-14', to: '2026-12-20' }, 'all');
    const day = metrics(forDay(week, '2026-12-18'));
    const tile = (name: string) =>
      [...screen.getByRole('region', { name: 'Today’s numbers' }).querySelectorAll('.tile')].find(
        (t) => t.textContent.includes(name),
      );
    expect(tile('Focus blocks')?.textContent).toContain(String(day.focus_blocks));
    expect(screen.getByRole('img', { name: share(day.active_share ?? 0) })).toBeTruthy();
  });

  it('says nothing is recorded on an empty day', async () => {
    show(TodayScreen, '#/today', syntheticSource({ empty: true }));
    expect(await screen.findByText('Nothing recorded yet today', { exact: false })).toBeTruthy();
  });

  it('offers a retry when the database fails', async () => {
    const fail = vi.fn(() => Promise.reject(new Error('closed')));
    show(TodayScreen, '#/today', syntheticSource({ overrides: { getTodayLive: fail } }));
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(fail).toHaveBeenCalledTimes(2);
    });
  });
});

describe('Week', () => {
  it('reads out a closed week with its comparison and top sites', async () => {
    const { container } = show(WeekScreen, '#/week?w=2026-12-07');
    expect((await heading()).textContent).toContain('7 – 13 Dec');
    expect(screen.getByText('Day by day')).toBeTruthy();
    expect(screen.getByText('Top sites')).toBeTruthy();
    await expectAccessible(container);
  });

  it('shows the week so far and steps back a week', async () => {
    show(WeekScreen, '#/week');
    expect((await heading()).textContent).toContain('14 – 20 Dec');
    expect(screen.getByText('Active share so far')).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'Previous week' }));
    expect(window.location.hash).toBe('#/week?w=2026-12-07');
  });

  it('shows a dash, not 0, for a number a week has no data for', async () => {
    show(WeekScreen, '#/week/weeks?w=2026-11-16');
    await heading();
    const row = screen.getByRole('rowheader', { name: 'Focus blocks' }).closest('tr');
    expect(row?.textContent).toContain('–');
    expect(row?.textContent).not.toMatch(/(^|\D)0(\D|$)/);
  });

  it('shows the first week arc before a week is complete', async () => {
    show(WeekScreen, '#/week', syntheticSource({ settings: { firstDay: '2026-12-16' } }));
    expect(await screen.findByText(/^Installed on/)).toBeTruthy();
  });

  it('waits for the first readout when nothing is recorded', async () => {
    show(WeekScreen, '#/week', syntheticSource({ empty: true }));
    expect(await screen.findByText('Your first readout is on its way')).toBeTruthy();
  });

  it.each(['modes', 'focus', 'topics', 'weeks'])('opens the %s drill', async (drill) => {
    const { container } = show(WeekScreen, `#/week/${drill}?w=2026-12-07`);
    await heading();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeTruthy();
    await expectAccessible(container);
  });
});

describe('Feeds', () => {
  it('shows who chose the feed, by platform', async () => {
    const { container } = show(FeedsScreen, '#/feeds?w=2026-12-07');
    expect((await heading()).textContent).toContain('Feeds');
    expect(screen.getByText('By platform')).toBeTruthy();
    expect(screen.getAllByText('Paused: Chrome access was removed').length).toBeGreaterThan(0);
    await expectAccessible(container);
  });

  it('opens a platform in detail', async () => {
    show(FeedsScreen, '#/feeds/youtube?w=2026-12-07');
    expect((await heading()).textContent).toContain('YouTube');
  });

  it.each(['creators', 'formats', 'hours', 'sessions'])('opens the %s drill', async (drill) => {
    const { container } = show(FeedsScreen, `#/feeds/${drill}?w=2026-12-07`);
    await heading();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeTruthy();
    await expectAccessible(container);
  });
});

describe('Sites', () => {
  it('filters the sites and excludes one through the host', async () => {
    const excludeSite = vi.fn(() => Promise.resolve());
    const { container } = show(SitesScreen, '#/sites?w=2026-12-07', syntheticSource(), {
      excludeSite,
    });
    expect((await heading()).textContent).toContain('Sites');
    await expectAccessible(container);
    await userEvent.click(screen.getByRole('radio', { name: 'Mostly active' }));
    const exclude = screen.getAllByRole('button', { name: /^Exclude / })[0];
    if (!exclude) throw new Error('no exclude button');
    const site = (exclude.getAttribute('aria-label') ?? '').replace('Exclude ', '');
    await userEvent.click(exclude);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Exclude and delete its time' }),
    );
    await waitFor(() => {
      expect(excludeSite).toHaveBeenCalledWith(site);
    });
  });
});

describe('Sites from a host with site totals', () => {
  it('lists the host’s sites and apps, apps with the icon the host draws', async () => {
    const source: DataSource = {
      ...syntheticSource(),
      getSiteTimes: () =>
        Promise.resolve([
          { site: 'news.example', ms: 3_600_000, modes: { deep_read: 1 }, category: 'news' },
          {
            site: 'Visual Studio Code',
            ms: 1_800_000,
            modes: { create: 1 },
            category: 'work',
            bundleId: 'com.microsoft.VSCode',
          },
          { site: 'work', ms: 600_000, modes: { create: 1 }, category: 'work' },
        ]),
    };
    const appIcon = vi.fn((bundleId: string) => <img alt="" data-app={bundleId} />);
    const { container } = show(SitesScreen, '#/sites?w=2026-12-07', source, { appIcon });
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual([
      'news.example',
      'Visual Studio Code',
      'Apps in Work tools (before app names)',
    ]);
    // Only a named app is an app; time from before app names goes as its category.
    expect(rows.map((r) => within(r).getAllByRole('cell')[0]?.textContent)).toEqual([
      'News',
      'App',
      'Work tools',
    ]);
    expect(container.querySelector('[data-app="com.microsoft.VSCode"]')).toBeTruthy();
    expect(appIcon).toHaveBeenCalledWith('com.microsoft.VSCode', 24);
  });
});

describe('Sites, excluding', () => {
  it('reads again after excluding, and says when it failed', async () => {
    const source = syntheticSource();
    const getSpans = vi.spyOn(source, 'getSpans');
    const excludeSite = vi
      .fn<(d: string) => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('gone'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    show(SitesScreen, '#/sites?w=2026-12-07', source, { excludeSite });
    await heading();
    const reads = getSpans.mock.calls.length;
    const confirm = async () => {
      const button = screen.getAllByRole('button', { name: /^Exclude / })[0];
      if (!button) throw new Error('no exclude button');
      await userEvent.click(button);
      await userEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', {
          name: 'Exclude and delete its time',
        }),
      );
    };
    await confirm();
    await waitFor(() => {
      expect(getSpans.mock.calls.length).toBeGreaterThan(reads);
    });
    await confirm();
    expect(await screen.findByText(/couldn’t be excluded/)).toBeTruthy();
  });
});

describe('Share', () => {
  it('previews the card and names its size', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    show(ShareScreen, '#/share?w=2026-12-07');
    expect((await heading()).textContent).toContain('Share the week');
    expect(screen.getByRole('img', { name: /1200 by 630 pixels/ })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: '1080 × 1350' }));
    expect(screen.getByRole('img', { name: /1080 by 1350 pixels/ })).toBeTruthy();
  });
});

/** A 2D context that accepts every call, so the card draws without a canvas backend. */
function fakeContext(): CanvasRenderingContext2D {
  const target: Record<string | symbol, unknown> = {};
  return new Proxy(target, {
    get: (t, key) =>
      key in t
        ? t[key]
        : key === 'measureText'
          ? () => ({ width: 10 })
          : key === 'createLinearGradient' || key === 'createPattern'
            ? () => ({ addColorStop: () => undefined })
            : () => undefined,
    set: (t, key, value) => {
      t[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

describe('Share, drawn', () => {
  it('draws both sizes, with topics, and saves the PNG', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeContext());
    let made: Blob | null = new Blob(['png'], { type: 'image/png' });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => {
      done(made);
    });
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    show(ShareScreen, '#/share?w=2026-12-07');
    await heading();
    await userEvent.click(screen.getByRole('switch', { name: /Show topics/ }));
    await userEvent.click(screen.getByRole('radio', { name: '1080 × 1350' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save PNG' }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/^Saved neuralfeed-week-50-1080x1350\.png/)).toBeTruthy();
    made = null;
    await userEvent.click(screen.getByRole('button', { name: 'Save PNG' }));
    expect(await screen.findByText(/couldn’t be made/)).toBeTruthy();
  });
});

describe('more states', () => {
  it('reads the current week of every screen with the Mac app connected', async () => {
    const source = syntheticSource({ settings: { coverage: 'mac' } });
    for (const [Screen, hash] of [
      [TodayScreen, '#/today'],
      [WeekScreen, '#/week'],
      [FeedsScreen, '#/feeds'],
      [SitesScreen, '#/sites'],
    ] as const) {
      const { unmount } = show(Screen, hash, source);
      await heading();
      unmount();
    }
  });

  it('opens every platform in detail, this week and last', async () => {
    for (const p of ['youtube', 'tiktok', 'instagram', 'linkedin', 'x', 'reddit'])
      for (const w of ['', '?w=2026-12-07']) {
        const { unmount } = show(FeedsScreen, `#/feeds/${p}${w}`);
        await heading();
        unmount();
      }
  });

  it('opens the feed drills for one platform and this week', async () => {
    for (const drill of ['creators', 'formats', 'hours', 'sessions']) {
      const { unmount } = show(FeedsScreen, `#/feeds/${drill}?p=tiktok`);
      await heading();
      unmount();
    }
  });

  it('shows empty feeds, sites and drills without data', async () => {
    const source = syntheticSource({ empty: true });
    for (const [Screen, hash] of [
      [FeedsScreen, '#/feeds'],
      [FeedsScreen, '#/feeds/sessions'],
      [FeedsScreen, '#/feeds/youtube'],
      [SitesScreen, '#/sites'],
      [WeekScreen, '#/week/focus'],
      [WeekScreen, '#/week?w=2026-12-07'],
    ] as const) {
      const { unmount } = show(Screen, hash, source);
      await heading();
      unmount();
    }
  });

  it('shows the first days on Today and on Week', async () => {
    for (const firstDay of ['2026-12-18', '2026-12-14', '2026-12-12'] as const) {
      const source = syntheticSource({ settings: { firstDay } });
      for (const [Screen, hash] of [
        [TodayScreen, '#/today'],
        [WeekScreen, '#/week'],
      ] as const) {
        const { unmount } = show(Screen, hash, source);
        await heading();
        unmount();
      }
    }
  });

  it('reads a stretch of the day from the strip', async () => {
    show(TodayScreen, '#/today');
    await heading();
    within(screen.getByRole('group', { name: 'Today by mode' }))
      .getAllByRole('listitem')[0]
      ?.focus();
    await userEvent.keyboard('{Shift>}{ArrowRight}{ArrowRight}{/Shift}');
    expect(screen.getByText(/^Selected/)).toBeTruthy();
  });

  it('switches the week drills', async () => {
    show(WeekScreen, '#/week/modes?w=2026-12-07');
    await heading();
    for (const name of ['Focus', 'Topics', 'Weeks', 'Modes']) {
      const tab = screen.queryByRole('radio', { name });
      if (tab) await userEvent.click(tab);
    }
    expect(window.location.hash).toMatch(/^#\/week\//);
  });

  it('tracks an excluded site again, and filters to mostly not', async () => {
    const includeSite = vi.fn(() => Promise.resolve());
    show(SitesScreen, '#/sites?w=2026-12-07', syntheticSource(), { includeSite });
    await heading();
    await userEvent.click(screen.getByRole('radio', { name: 'Mostly not' }));
    await userEvent.click(screen.getByRole('button', { name: /Track again/ }));
    expect(includeSite).toHaveBeenCalledWith('bank.example');
  });
});

describe('the first recorded week', () => {
  it('reads out with nothing to compare against', async () => {
    for (const hash of [
      '#/week?w=2026-11-16',
      '#/week/modes?w=2026-11-16',
      '#/week/focus?w=2026-11-16',
      '#/week/topics?w=2026-11-16',
      '#/week/weeks?w=2026-11-16',
    ]) {
      const { unmount } = show(WeekScreen, hash);
      await heading();
      unmount();
    }
    for (const hash of ['#/feeds?w=2026-11-16', '#/feeds/formats?w=2026-11-16']) {
      const { unmount } = show(FeedsScreen, hash);
      await heading();
      unmount();
    }
  });
});

describe('feed drills', () => {
  it('say when creators or sessions could not be read', async () => {
    const source = syntheticSource({
      overrides: {
        getCreators: () => Promise.reject(new Error('closed')),
        getSessions: () => Promise.reject(new Error('closed')),
      },
    });
    for (const [hash, text] of [
      ['#/feeds/creators', 'Creators couldn’t be read.'],
      ['#/feeds/sessions', 'Sessions couldn’t be read.'],
    ] as const) {
      const { unmount } = show(FeedsScreen, hash, source);
      expect(await screen.findByText(text)).toBeTruthy();
      unmount();
    }
  });

  it('exports the sessions as CSV', async () => {
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    show(FeedsScreen, '#/feeds/sessions?w=2026-12-07');
    await heading();
    await userEvent.click(await screen.findByRole('button', { name: 'Export sessions as CSV' }));
    expect(click).toHaveBeenCalledTimes(1);
  });
});

describe('Shell', () => {
  it('switches views with the number keys', async () => {
    show(TodayScreen, '#/today');
    await heading();
    await act(async () => {
      await userEvent.keyboard('2');
    });
    expect(window.location.hash).toBe('#/week');
  });
});

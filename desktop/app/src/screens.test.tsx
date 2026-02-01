import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataSourceProvider } from '@neuralfeed/ui';
import { emptyRollup } from '@neuralfeed/core/rollup/merge';
import { dayKey } from '@neuralfeed/core/time';
import type { BrowserConfig, History, SettingsView, Status } from './api';
import { Panel } from './panel/Panel';
import { Settings } from './settings/Settings';
import { tauriSource } from './source';
import { expectAccessible } from './test/axe';
import { Welcome } from './welcome/Welcome';
import Limits from './window/Limits';
import { MacWindow } from './window/MacWindow';

const invoke = vi.hoisted(() => vi.fn());
const close = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => undefined) }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ setSize: () => Promise.resolve(), close }),
  LogicalSize: function LogicalSize() {
    return undefined;
  },
}));

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const NOW = Date.now();
const DAY = dayKey(NOW, zone);
const MIN = 60_000;

const settings = (over: Partial<SettingsView> = {}): SettingsView => ({
  recordApps: true,
  onboarded: true,
  menuBarRing: true,
  launchAtLogin: false,
  extensionId: null,
  extensionSeenAt: NOW - MIN,
  excludedApps: [],
  distractionApps: ['com.example.games'],
  firstRollupDay: DAY,
  firstEventAt: NOW - 60 * MIN,
  scopes: ['web', 'youtube'],
  ...over,
});
const status: Status = {
  pausedUntil: null,
  focusUntil: null,
  recording: true,
  notices: [],
  misplaced: false,
  extensionSeenAt: NOW - MIN,
};
const config = (over: Partial<BrowserConfig> = {}) => ({
  revision: 2,
  settings: { bedtimeMinute: 23 * 60, excludedDomains: ['work.example'], weeklyReadout: true },
  siteRules: [
    { id: 'r1', domain: 'news.example', kind: 'block' as const, enabled: true, createdAt: NOW },
  ],
  featureBlocks: { 'feature.youtube.shorts': true },
  ...over,
});
const rollup = (scope: 'web' | 'youtube', ms: number) => {
  const r = emptyRollup(DAY, scope);
  return {
    day: DAY,
    scope,
    closed: false,
    data: { ...r, attendedMs: ms, msByMode: { ...r.msByMode, deep_read: ms } },
  };
};
const history: History = {
  rollups: [rollup('web', 90 * MIN), rollup('youtube', 30 * MIN)],
  spans: [
    {
      type: 'app',
      id: 'desktop-1',
      appCategory: 'work',
      mode: 'create',
      startedAt: NOW - 50 * MIN,
      endedAt: NOW - 10 * MIN,
      acked: false,
      app: null,
    },
  ],
  open: null,
  activity: [],
  now: NOW,
};

let responses: Record<string, unknown>;
beforeEach(() => {
  responses = {
    history,
    status,
    get_settings: settings(),
    browser_config: config(),
    list_apps: [{ bundleId: 'com.example.games', name: 'Games', class: 'track' }],
    app_icon: null,
    set_browser_config: 3,
  };
  invoke.mockImplementation((command: string, args?: Record<string, unknown>) => {
    if (command === 'set_browser_config') {
      const next = args?.config as BrowserConfig;
      if (next.siteRules.some((r) => r.domain === 'bad'))
        return Promise.reject(new Error('invalid browser config: bad is not a domain'));
    }
    return command in responses ? Promise.resolve(responses[command]) : Promise.resolve(null);
  });
});

describe('menu bar panel', () => {
  it('shows Chrome with its feeds and the apps, and the menu', async () => {
    const { container } = render(
      <DataSourceProvider source={tauriSource()}>
        <Panel />
      </DataSourceProvider>,
    );
    const split = await screen.findByText(/^Chrome \d/);
    expect(split.textContent).toBe('Chrome 2 h (feeds 30 min)');
    expect(screen.getByText(/^Chrome connected/).textContent).toBe(
      'Chrome connectedSynced 1 min ago',
    );
    expect(screen.getByText(/^Apps/).textContent).toBe('Apps 40 min');
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Pause for 1 hour',
      'Open NeuralFeed⌘O',
      'Settings…⌘,',
      'Quit NeuralFeed⌘Q',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Start timer' }));
    expect(invoke).toHaveBeenCalledWith('start_focus', { minutes: 50 });
    await userEvent.keyboard('{Meta>},{/Meta}');
    expect(invoke).toHaveBeenCalledWith('open_settings', { pane: null });
    await expectAccessible(container);
  });
});

describe('Settings', () => {
  it('has five panes, each accessible', async () => {
    const { container } = render(<Settings />);
    const panes = within(screen.getByRole('navigation', { name: 'Settings panes' }));
    for (const name of ['General', 'Tracking', 'Notifications', 'Chrome', 'Data']) {
      await userEvent.click(panes.getByRole('button', { name }));
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(name);
      await expectAccessible(container);
    }
  });

  it('turns recording on and edits shared settings through the browser config', async () => {
    render(<Settings initial="tracking" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Track work.example again' }));
    const saved = invoke.mock.calls.find(([command]) => command === 'set_browser_config');
    expect((saved?.[1] as { config: BrowserConfig }).config.settings.excludedDomains).toEqual([]);
  });

  it('connects an extension id and lists the browsers it went into', async () => {
    responses.connect_chrome = [
      { browser: 'Chrome', error: null, backup: null },
      { browser: 'Brave', error: null, backup: null },
    ];
    const { container } = render(<Settings initial="chrome" />);
    const field = await screen.findByRole('textbox', { name: 'Extension ID' });
    await userEvent.type(field, ` ${'a'.repeat(32)} `);
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(invoke).toHaveBeenCalledWith('connect_chrome', { extensionId: 'a'.repeat(32) });
    expect((await screen.findByRole('status')).textContent).toMatch(
      /^Connected in Chrome, Brave\./,
    );
    expect((field as HTMLInputElement).value).toBe('');
    expect(screen.getByText(/^Chrome connected\. Synced 1 min ago/)).toBeTruthy();
    await expectAccessible(container);
  });

  it('refuses an id that is not one, without calling the app', async () => {
    render(<Settings initial="chrome" />);
    await userEvent.type(await screen.findByRole('textbox', { name: 'Extension ID' }), 'not-an-id');
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/32 letters from a to p/);
    expect(invoke).not.toHaveBeenCalledWith('connect_chrome', expect.anything());
    const field = screen.getByRole('textbox', { name: 'Extension ID' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe('extension-id-help extension-id-error');
    expect(screen.getByRole('alert').id).toBe('extension-id-error');
  });

  it('says which browsers failed when others connected', async () => {
    responses.connect_chrome = [
      { browser: 'Chrome', error: null, backup: null },
      { browser: 'Edge', error: 'could not read /x: denied', backup: null },
    ];
    render(<Settings initial="chrome" />);
    const field = await screen.findByRole('textbox', { name: 'Extension ID' });
    await userEvent.type(field, 'a'.repeat(32));
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    const done = (await screen.findByRole('status')).textContent;
    expect(done).toMatch(/^Connected in Chrome./);
    expect(done).toMatch(/Edge failed: could not read \/x: denied\.$/);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says where an unreadable link file was kept', async () => {
    responses.connect_chrome = [
      { browser: 'Chrome', error: null, backup: '/x/com.neuralfeed.desktop.json.bak' },
    ];
    render(<Settings initial="chrome" />);
    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Extension ID' }),
      'a'.repeat(32),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect((await screen.findByRole('status')).textContent).toMatch(
      /Chrome's old link file could not be read; it was kept as \/x\/com\.neuralfeed\.desktop\.json\.bak\./,
    );
  });

  it('shows an error when no browser connected', async () => {
    responses.connect_chrome = [
      { browser: 'Chrome', error: 'could not read /x: denied', backup: null },
    ];
    render(<Settings initial="chrome" />);
    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Extension ID' }),
      'a'.repeat(32),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Chrome failed: could not read /x: denied.',
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows why connecting failed', async () => {
    invoke.mockImplementation((command: string) =>
      command === 'connect_chrome'
        ? Promise.reject(new Error('Move NeuralFeed to Applications first'))
        : Promise.resolve(command in responses ? responses[command] : null),
    );
    render(<Settings initial="chrome" />);
    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Extension ID' }),
      'p'.repeat(32),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Move NeuralFeed to Applications first',
    );
    expect(screen.queryByRole('status')).toBeNull();
    const field = screen.getByRole('textbox', { name: 'Extension ID' });
    // The id was fine; the failure is the app's, so the field is not marked invalid.
    expect(field.getAttribute('aria-invalid')).toBe('false');
    expect(field.getAttribute('aria-describedby')).toBe('extension-id-help extension-id-error');
  });

  it('removes the saved id from the browsers', async () => {
    responses.get_settings = settings({ extensionId: 'c'.repeat(32) });
    responses.disconnect_chrome = [
      { browser: 'Chrome', error: null, backup: null },
      { browser: 'Edge', error: 'could not read /x: denied', backup: null },
    ];
    const { container } = render(<Settings initial="chrome" />);
    await userEvent.click(await screen.findByRole('button', { name: `Remove ${'c'.repeat(32)}` }));
    expect(invoke).toHaveBeenCalledWith('disconnect_chrome', { extensionId: 'c'.repeat(32) });
    expect((await screen.findByRole('status')).textContent).toBe('Removed from Chrome.');
    expect(screen.getByRole('alert').textContent).toBe('Edge failed: could not read /x: denied.');
    await expectAccessible(container);
  });

  it('shows the saved id as text, not as a placeholder', async () => {
    responses.get_settings = settings({ extensionId: 'c'.repeat(32) });
    render(<Settings initial="chrome" />);
    const field = await screen.findByRole('textbox', { name: 'Extension ID' });
    expect(field.getAttribute('placeholder')).toBe('32 letters, a to p');
    expect((field as HTMLInputElement).value).toBe('');
    expect(screen.getByText('c'.repeat(32)).tagName).toBe('CODE');
  });

  it('asks before deleting everything', async () => {
    render(<Settings initial="data" />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete…' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete everything?' });
    expect(invoke).not.toHaveBeenCalledWith('delete_everything');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete everything' }));
    expect(invoke).toHaveBeenCalledWith('delete_everything');
  });
});

describe('first run', () => {
  it('keeps Continue disabled until recording is on', async () => {
    responses.get_settings = settings({ recordApps: false, onboarded: false });
    const { container } = render(<Welcome />);
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByText('What should it record?');
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveProperty('disabled', true);
    await expectAccessible(container);
    await userEvent.click(screen.getByRole('switch', { name: 'Which app is in front' }));
    expect(invoke).toHaveBeenCalledWith('update_preferences', {
      preferences: { recordApps: true },
    });
  });

  it('connects Chrome from the first step with the same field', async () => {
    responses.get_settings = settings({ onboarded: false, extensionSeenAt: null });
    responses.connect_chrome = [{ browser: 'Chrome', error: null, backup: null }];
    const { container } = render(<Welcome />);
    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Extension ID' }),
      'b'.repeat(32),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(invoke).toHaveBeenCalledWith('connect_chrome', { extensionId: 'b'.repeat(32) });
    await screen.findByText(/^Connected in Chrome\./);
    await expectAccessible(container);
  });

  it('starts with only the Sunday readout on, and finishes on Today', async () => {
    responses.browser_config = config({ settings: {} });
    const { container } = render(<Welcome />);
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(
      screen.getByRole('switch', { name: 'Sunday readout' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen.getByRole('switch', { name: 'Evening wrap-up at 21:00' }).getAttribute('aria-checked'),
    ).toBe('false');
    await expectAccessible(container);
    await userEvent.click(screen.getByRole('button', { name: 'Open Today' }));
    await waitFor(() => {
      expect(close).toHaveBeenCalled();
    });
    expect(invoke).toHaveBeenCalledWith('update_preferences', { preferences: { onboarded: true } });
    expect(invoke).toHaveBeenCalledWith('open_window', { route: 'today' });
  });
});

describe('Limits', () => {
  it('lists the focus apps, the site rules and the feature switches', async () => {
    const { container } = render(<Limits />);
    await screen.findByText('Games');
    await screen.findByText('news.example');
    expect(
      screen.getByRole('switch', { name: 'YouTube: Shorts' }).getAttribute('aria-checked'),
    ).toBe('true');
    await expectAccessible(container);
  });

  it('shows why Chrome would refuse a rule', async () => {
    render(<Limits />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a rule' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Site' }), 'bad');
    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    expect(await screen.findByText(/bad is not a domain/)).toBeTruthy();
  });

  it('asks for Chrome before site rules exist', async () => {
    responses.browser_config = null;
    render(<Limits />);
    await screen.findByText(/Connect it from Settings/);
  });
});

describe('app window', () => {
  it('shows Today for the whole Mac, with the Mac navigation', async () => {
    window.location.hash = '#/today';
    const { container } = render(<MacWindow source={tauriSource()} />);
    const nav = within(screen.getByRole('navigation', { name: 'NeuralFeed' }));
    expect(nav.getAllByRole('link').map((l) => l.textContent)).toEqual([
      'Today',
      'Week',
      'Sites and apps',
      'Feeds',
      'Limits',
    ]);
    expect(nav.getByRole('link', { name: 'Today' }).getAttribute('aria-current')).toBe('page');
    await screen.findByText('Recording');
    expect((await screen.findByText(/^Chrome connected/)).textContent).toBe(
      'Chrome connectedSynced 1 min ago',
    );
    await screen.findByRole('heading', { level: 1 }, { timeout: 3000 });
    await expectAccessible(container);
  });

  it('says when Chrome is not connected, and opens Settings on Chrome to fix it', async () => {
    responses.status = { ...status, extensionSeenAt: NOW - 3 * 60 * MIN };
    window.location.hash = '#/today';
    render(<MacWindow source={tauriSource()} />);
    await screen.findByText(/^Chrome not connected/);
    expect(screen.getByText('Last synced 3 h ago. Open Chrome to sync.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Fix' }));
    expect(invoke).toHaveBeenCalledWith('open_settings', { pane: 'chrome' });
  });

  it('lists apps in Sites and apps with their own icons', async () => {
    responses.history = {
      ...history,
      spans: [
        {
          ...history.spans[0],
          app: { bundleId: 'com.microsoft.VSCode', name: 'Visual Studio Code' },
        },
      ],
      activity: [
        {
          day: DAY,
          sites: [{ domain: 'news.example', category: 'news', msByMode: { deep_read: 90 * MIN } }],
          sessions: [],
        },
      ],
    };
    responses.app_icon = 'data:image/png;base64,iVBORw0KGgo=';
    window.location.hash = '#/sites';
    const { container } = render(<MacWindow source={tauriSource()} />);
    const table = await screen.findByRole('table', {}, { timeout: 3000 });
    const names = within(table)
      .getAllByRole('rowheader')
      .map((r) => r.textContent);
    expect(names).toEqual(['news.example', 'Visual Studio Code']);
    await waitFor(() => {
      expect(container.querySelector('img.appicon')).toBeTruthy();
    });
    expect(invoke).toHaveBeenCalledWith('app_icon', { bundleId: 'com.microsoft.VSCode' });
  });
});

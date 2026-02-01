import { invoke } from '@tauri-apps/api/core';
import type { Category, DailyRollup, DesktopAppEvent, Mode } from '@neuralfeed/core/domain';
import type { DayKey } from '@neuralfeed/core/time';
import type { FeedSession } from '@neuralfeed/ui';

/** The app in front during a span. */
export interface FrontApp {
  bundleId: string;
  name: string;
}

/**
 * A recorded app span; one not acknowledged is in none of the extension's rollups yet. Spans
 * recorded before the app was kept have none.
 */
export type RecordedSpan = DesktopAppEvent & { acked: boolean; app: FrontApp | null };

/** One day's browser time per registrable domain and its feed sessions, as Chrome sent them. */
export interface DayActivity {
  day: DayKey;
  sites: { domain: string; category: Category; msByMode: Partial<Record<Mode, number>> }[];
  sessions: Omit<FeedSession, 'day'>[];
}

/** One day's rollup for one scope, as the extension sent it. */
export interface StoredRollup {
  day: DayKey;
  scope: string;
  /** A closed day never changes again. */
  closed: boolean;
  data: DailyRollup;
}

export interface History {
  rollups: StoredRollup[];
  spans: RecordedSpan[];
  /** The span still open, up to the last sample. */
  open: RecordedSpan | null;
  activity: DayActivity[];
  now: number;
}

export interface Status {
  pausedUntil: number | null;
  focusUntil: number | null;
  /** Recording which app is in front is switched on. */
  recording: boolean;
  /** Problems to show, such as a settings file that could not be used. */
  notices: string[];
  /** Running from the disk image or a translocated copy. */
  misplaced: boolean;
  /** When the Chrome extension last synced, since the last delete. */
  extensionSeenAt: number | null;
}

export interface SettingsView {
  recordApps: boolean;
  onboarded: boolean;
  menuBarRing: boolean;
  launchAtLogin: boolean;
  extensionId: string | null;
  /** When the extension last connected, since the last delete. */
  extensionSeenAt: number | null;
  excludedApps: string[];
  distractionApps: string[];
  firstRollupDay: DayKey | null;
  firstEventAt: number | null;
  /** Every scope the extension has sent rollups for. */
  scopes: string[];
}

export interface Preferences {
  recordApps?: boolean;
  onboarded?: boolean;
  menuBarRing?: boolean;
}

export interface AppInfo {
  bundleId: string;
  name: string;
  class: 'track' | 'ignore';
  category?: string;
  mode?: Mode;
}

export interface Schedule {
  days: number[];
  start: string;
  end: string;
}

/** How connecting went in one browser (BrowserLink in commands.rs). */
export interface BrowserLink {
  browser: string;
  /** Why this browser could not be connected. */
  error: string | null;
  /** Where an unreadable link file that was there was moved before writing a fresh one. */
  backup: string | null;
}

/** A site rule as the extension stores it (SiteRuleSchema in extension/src/focus/rules.ts). */
export interface SiteRule {
  id: string;
  domain: string;
  kind: 'block' | 'limit' | 'schedule';
  dailyMinutes?: number;
  schedule?: Schedule;
  enabled: boolean;
  createdAt: number;
}

/** The settings the app and the extension share (SharedSettingsSchema in the extension). */
export interface SharedSettings {
  bedtimeMinute?: number;
  excludedDomains?: string[];
  excludedSensitive?: string[];
  pausedUntil?: number | null;
  focusList?: string[];
  weeklyReadout?: boolean;
  wrapUpAt?: string | null;
}

/** What the extension enforces; edited in the app or the extension, last writer wins by revision. */
export interface BrowserConfig {
  settings: SharedSettings;
  siteRules: SiteRule[];
  /** Feature blocks and hide switches by switch id, such as `feature.youtube.shorts`. */
  featureBlocks: Record<string, boolean>;
}

/** A stored config without its revision, to edit and save as the next one. */
export const configOf = ({ settings, siteRules, featureBlocks }: BrowserConfig): BrowserConfig => ({
  settings,
  siteRules,
  featureBlocks,
});

/** The Rust commands in src-tauri/src/commands.rs. */
export const api = {
  history: (from: DayKey, to: DayKey, fromMs: number, toMs: number) =>
    invoke<History>('history', { from, to, fromMs, toMs }),
  status: () => invoke<Status>('status'),
  pause: (minutes: number) => invoke<number>('pause', { minutes }),
  resume: () => invoke<null>('resume'),
  getSettings: () => invoke<SettingsView>('get_settings'),
  updatePreferences: (preferences: Preferences) =>
    invoke<null>('update_preferences', { preferences }),
  setLaunchAtLogin: (enabled: boolean) => invoke<null>('set_launch_at_login', { enabled }),
  setDistractionApps: (apps: string[]) => invoke<null>('set_distraction_apps', { apps }),
  listApps: () => invoke<AppInfo[]>('list_apps'),
  appIcon: (bundleId: string) => invoke<string | null>('app_icon', { bundleId }),
  openExtensionHelp: () => invoke<null>('open_extension_help'),
  /** Writes the browser link for this extension id in each browser; returns how each went. */
  connectChrome: (extensionId: string) => invoke<BrowserLink[]>('connect_chrome', { extensionId }),
  /** Takes this extension id out of every browser's link; returns the browsers it was in. */
  disconnectChrome: (extensionId: string) =>
    invoke<BrowserLink[]>('disconnect_chrome', { extensionId }),
  startFocus: (minutes: number) => invoke<number>('start_focus', { minutes }),
  stopFocus: () => invoke<null>('stop_focus'),
  browserConfig: () => invoke<(BrowserConfig & { revision: number }) | null>('browser_config'),
  setBrowserConfig: (config: BrowserConfig) => invoke<number>('set_browser_config', { config }),
  exportData: () => invoke<string>('export_data'),
  deleteEverything: () => invoke<null>('delete_everything'),
  openWindow: (route: string) => invoke<null>('open_window', { route }),
  /** Opens Settings, on a pane when given (`chrome`). */
  openSettings: (pane?: string) => invoke<null>('open_settings', { pane: pane ?? null }),
  quit: () => invoke<null>('quit'),
};

/** Commands reject with the Rust error's message. */
export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

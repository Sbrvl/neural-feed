import { invoke } from '@tauri-apps/api/core';

/** Activity modes, in the extension's fixed order (MODES in extension/src/core/domain.ts). */
export const MODES = [
  'create',
  'deep_read',
  'learn',
  'scroll',
  'watch',
  'communicate',
  'other',
] as const;
export type Mode = (typeof MODES)[number];

/** Modes counted in the active share (ACTIVE_MODES in the extension). */
export const ACTIVE_MODES: readonly Mode[] = ['create', 'deep_read', 'learn'];

export interface Today {
  byMode: Partial<Record<Mode, number>>;
  current: Mode | null;
  pausedUntil: number | null;
}

export interface SettingsView {
  extensionId: string | null;
  excludedApps: string[];
  launchAtLogin: boolean;
}

export interface AppInfo {
  bundleId: string;
  name: string;
  class: 'track' | 'ignore';
  category?: string;
  mode?: Mode;
}

/** The Rust commands in app/src-tauri/src/commands.rs. */
export const api = {
  today: (since: number) => invoke<Today>('today', { since }),
  pause: (minutes: number) => invoke<number>('pause', { minutes }),
  resume: () => invoke<null>('resume'),
  getSettings: () => invoke<SettingsView>('get_settings'),
  setLaunchAtLogin: (enabled: boolean) => invoke<null>('set_launch_at_login', { enabled }),
  setExcludedApps: (apps: string[]) => invoke<null>('set_excluded_apps', { apps }),
  listApps: () => invoke<AppInfo[]>('list_apps'),
  connectChrome: (extensionId: string) => invoke<string>('connect_chrome', { extensionId }),
  openDashboard: () => invoke<null>('open_dashboard'),
  quit: () => invoke<null>('quit'),
};

/** Commands reject with the Rust error's message. */
export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

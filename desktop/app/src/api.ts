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
  focusUntil: number | null;
  /** Problems to show, such as a settings file that could not be used. */
  notices: string[];
  /** Running from the disk image or a translocated copy. */
  misplaced: boolean;
}

export interface SettingsView {
  extensionId: string | null;
  excludedApps: string[];
  distractionApps: string[];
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
  connectChrome: (extensionId: string) => invoke<string[]>('connect_chrome', { extensionId }),
  openWindow: (route: string) => invoke<null>('open_window', { route }),
  startFocus: (minutes: number) => invoke<number>('start_focus', { minutes }),
  stopFocus: () => invoke<null>('stop_focus'),
  setDistractionApps: (apps: string[]) => invoke<null>('set_distraction_apps', { apps }),
  quit: () => invoke<null>('quit'),
};

/** Commands reject with the Rust error's message. */
export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

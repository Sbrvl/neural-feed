import { storage } from '@wxt-dev/storage';
import type { Goal } from '@neuralfeed/core/goals';
import type { NudgeSettings, Reminder } from './schema';

/**
 * Nudge values as stored, without zod, so pages that only show them stay light. Writes go
 * through store.ts, which checks each value against its schema first.
 */

export const DEFAULT_NUDGE_SETTINGS: NudgeSettings = {
  wrapUpAt: null,
  weeklyReadout: true,
  goalNudges: false,
  quietHours: null,
  notificationPrivacy: 'details',
};

export const remindersItem = storage.defineItem<Reminder[]>('local:nudgeReminders', {
  fallback: [],
});
export const goalsItem = storage.defineItem<Goal[]>('local:goals', { fallback: [] });
export const nudgeSettingsItem = storage.defineItem<NudgeSettings>('local:nudgeSettings', {
  fallback: DEFAULT_NUDGE_SETTINGS,
});
/** Set by the Mac app bridge while the app is connected; notifications then go to the app. */
export const desktopConnectedItem = storage.defineItem<boolean>('local:desktopConnected', {
  fallback: false,
});

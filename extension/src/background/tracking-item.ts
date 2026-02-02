import { storage } from '@wxt-dev/storage';
import {
  DEFAULT_BEDTIME_MINUTE,
  PLATFORMS,
  SENSITIVE_CATEGORIES,
  type Platform,
} from '@neuralfeed/core/constants';
import type { TrackingSettings } from './scopes';

/*
 * The stored tracking settings without their schema, so extension pages that only read them
 * don't load zod. Writers validate through scopes.ts.
 */

export const DEFAULT_TRACKING_SETTINGS: TrackingSettings = {
  scope: 'feeds',
  platforms: Object.fromEntries(PLATFORMS.map((platform) => [platform, true])) as Record<
    Platform,
    boolean
  >,
  excludedDomains: [],
  excludedSensitive: [...SENSITIVE_CATEGORIES],
  pausedUntil: null,
  bedtimeMinute: DEFAULT_BEDTIME_MINUTE,
};

export const trackingSettings = storage.defineItem<TrackingSettings>('local:trackingSettings', {
  fallback: DEFAULT_TRACKING_SETTINGS,
});

/** The stored settings over the defaults, unchecked: for pages that only show them. */
export async function readTrackingSettings(): Promise<TrackingSettings> {
  return { ...DEFAULT_TRACKING_SETTINGS, ...(await trackingSettings.getValue()) };
}

/** The optional host permission behind the Whole browser scope (D35); tracking covers https pages only. */
export const WHOLE_BROWSER_ORIGIN = 'https://*/*';

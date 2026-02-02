import { storage } from '@wxt-dev/storage';
import { z } from 'zod';
import {
  DomainSchema,
  PLATFORMS,
  PlatformSchema,
  SENSITIVE_CATEGORIES,
  type Category,
  type Platform,
} from '../core/domain';
import { BedtimeMinuteSchema, DEFAULT_BEDTIME_MINUTE } from '../core/rollup/clock';

/**
 * What the user lets NeuralFeed track (D34, D35). "Feeds only" tracks the granted platforms;
 * "Whole browser" also tracks every https site once `https://*\/*` is granted.
 */
export const TrackingSettingsSchema = z.object({
  scope: z.enum(['feeds', 'browser']),
  /** Per-platform switches; a platform is tracked only when switched on and granted. */
  platforms: z.record(PlatformSchema, z.boolean()),
  excludedDomains: z.array(DomainSchema).max(1_000),
  /** Sensitive categories never tracked; all of them by default (D34). */
  excludedSensitive: z.array(z.enum(SENSITIVE_CATEGORIES)),
  /** Nothing is recorded before this time, in epoch milliseconds. */
  pausedUntil: z.number().int().nonnegative().nullable(),
  /** Local minute the user's bedtime starts (18:00 to 03:59); a bad or missing value is 23:00. */
  bedtimeMinute: BedtimeMinuteSchema.catch(DEFAULT_BEDTIME_MINUTE),
});
export type TrackingSettings = z.infer<typeof TrackingSettingsSchema>;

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

/** The stored settings, or the defaults when what is stored doesn't parse. */
export async function loadTrackingSettings(): Promise<TrackingSettings> {
  const parsed = TrackingSettingsSchema.safeParse(await trackingSettings.getValue());
  if (parsed.success) return parsed.data;
  console.warn('NeuralFeed ignored unreadable tracking settings', parsed.error.issues);
  return DEFAULT_TRACKING_SETTINGS;
}

export function isPaused(settings: TrackingSettings, now: number): boolean {
  return settings.pausedUntil !== null && now < settings.pausedUntil;
}

/** True for a domain the user excluded, or a site in an excluded sensitive category. */
export function isExcluded(
  settings: TrackingSettings,
  domain: string,
  category: Category,
): boolean {
  return (
    settings.excludedDomains.includes(domain) ||
    (settings.excludedSensitive as readonly Category[]).includes(category)
  );
}

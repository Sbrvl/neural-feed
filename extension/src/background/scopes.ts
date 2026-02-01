import { storage } from '@wxt-dev/storage';
import { z } from 'zod';
import {
  DomainSchema,
  PLATFORMS,
  PlatformSchema,
  SENSITIVE_CATEGORIES,
  type Category,
  type Platform,
} from '@neuralfeed/core/domain';
import { BedtimeMinuteSchema, DEFAULT_BEDTIME_MINUTE } from '@neuralfeed/core/rollup/clock';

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
  /**
   * The IANA zone feed days (04:00 to 04:00) and rollups are computed in. Recorded at first run
   * and updated by syncTimeZone when the system zone changes; days stored before a change keep
   * the keys of the zone they were stored in, and only days touched afterwards use the new one.
   */
  timeZone: z.string().min(1).optional(),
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

/**
 * Records the system zone in the settings at first run, and adopts a changed one (the user
 * travelled or changed the clock), so ingest and rollup rebuilds read one zone. Returns it.
 */
export async function syncTimeZone(system: string): Promise<string> {
  const settings = await loadTrackingSettings();
  if (settings.timeZone === system) return system;
  if (settings.timeZone !== undefined)
    console.warn(
      `NeuralFeed's time zone changed from ${settings.timeZone} to ${system}; new feed days use it`,
    );
  await trackingSettings.setValue({ ...settings, timeZone: system });
  return system;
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

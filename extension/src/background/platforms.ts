import { PLATFORMS, type BatchScope, type Platform } from '@neuralfeed/core/domain';
import { PLATFORM_ORIGINS, platformForHost } from '@neuralfeed/core/hosts';
import { sendMessage } from '../protocol';
import { loadTrackingSettings, trackingSettings, type TrackingSettings } from './scopes';

/** The optional host permission behind the Whole browser scope (D35); tracking covers https pages only. */
export const WHOLE_BROWSER_ORIGIN = 'https://*/*';

/** The one runtime content script; one registration avoids injecting twice on a page. */
export const TRACKER_SCRIPT_ID = 'neuralfeed-tracker';
/** WXT's output path for src/entrypoints/tracker.content.ts. */
const TRACKER_SCRIPT_FILE = 'content-scripts/tracker.js';

type Registration = Browser.scripting.RegisteredContentScript;

/** True when the Whole browser scope is chosen and its host permission granted. */
function wholeBrowser(settings: TrackingSettings, have: ReadonlySet<string>): boolean {
  return settings.scope === 'browser' && have.has(WHOLE_BROWSER_ORIGIN);
}

/** The origins of a switched-on platform the extension may read (all of them under Whole browser). */
function trackedOrigins(
  platform: Platform,
  settings: TrackingSettings,
  have: ReadonlySet<string>,
): readonly string[] {
  if (!settings.platforms[platform]) return [];
  const origins = PLATFORM_ORIGINS[platform];
  return wholeBrowser(settings, have) ? origins : origins.filter((origin) => have.has(origin));
}

/** The content script registration the settings and granted origins call for, or null for none. */
export function plannedRegistration(
  settings: TrackingSettings,
  have: ReadonlySet<string>,
): Registration | null {
  const whole = wholeBrowser(settings, have);
  const matches = whole
    ? [WHOLE_BROWSER_ORIGIN]
    : PLATFORMS.flatMap((platform) => trackedOrigins(platform, settings, have));
  if (matches.length === 0) return null;
  const excludeMatches = whole
    ? PLATFORMS.filter((platform) => !settings.platforms[platform]).flatMap(
        (platform) => PLATFORM_ORIGINS[platform],
      )
    : [];
  return {
    id: TRACKER_SCRIPT_ID,
    js: [TRACKER_SCRIPT_FILE],
    matches,
    // Always set, even empty: updateContentScripts keeps any field it is not given.
    excludeMatches,
    runAt: 'document_idle',
    allFrames: false,
    persistAcrossSessions: true,
  };
}

async function grantedOrigins(): Promise<Set<string>> {
  return new Set((await browser.permissions.getAll()).origins ?? []);
}

/** True when a batch for `scope` from `hostname` is one the user allows right now. */
export async function scopeAllowed(scope: BatchScope, hostname: string): Promise<boolean> {
  const [settings, have] = await Promise.all([loadTrackingSettings(), grantedOrigins()]);
  const platform = platformForHost(hostname);
  if (scope === 'web')
    return wholeBrowser(settings, have) && (platform === null || settings.platforms[platform]);
  return (
    platform === scope &&
    trackedOrigins(scope, settings, have).some((origin) => origin === `https://${hostname}/*`)
  );
}

/**
 * Makes the registered content script match the settings and granted permissions: registers,
 * updates or unregisters it. Nothing runs on a site that hasn't been granted (D23).
 */
export function syncContentScripts(): Promise<void> {
  const run = syncQueue.then(syncOnce);
  // Callers get run's outcome; the queue only needs to know it settled.
  syncQueue = run.catch(() => undefined);
  return run;
}

/** Syncs run one at a time, so two can't both register the script. */
let syncQueue: Promise<unknown> = Promise.resolve();

async function syncOnce(): Promise<void> {
  const [settings, have, existing] = await Promise.all([
    loadTrackingSettings(),
    grantedOrigins(),
    browser.scripting.getRegisteredContentScripts({ ids: [TRACKER_SCRIPT_ID] }),
  ]);
  const plan = plannedRegistration(settings, have);
  if (existing.length > 0)
    await (plan === null
      ? browser.scripting.unregisterContentScripts({ ids: [TRACKER_SCRIPT_ID] })
      : browser.scripting.updateContentScripts([plan]));
  else if (plan !== null)
    await browser.scripting.registerContentScripts([plan]).catch(async (error: unknown) => {
      // Registered meanwhile (another context of the extension): update it instead.
      if (!String(error).includes('Duplicate script ID')) throw error;
      await browser.scripting.updateContentScripts([plan]);
    });
}

/**
 * Tells open tabs that host access was removed, so trackers already running there stop:
 * unregistering only affects pages loaded later. A new grant applies from the next page load.
 */
export async function stopRevokedTrackers(origins: string[]): Promise<void> {
  const tabs = await browser.tabs.query({});
  await Promise.all(
    tabs.map(async ({ id }) => {
      if (id === undefined) return;
      try {
        await sendMessage('trackingRevoked', { origins }, id);
      } catch {
        // Most tabs run no tracker, so nothing receives the message there.
      }
    }),
  );
}

/** Re-syncs on startup, on permission grants and removals, and when the settings change. */
export function watchPlatforms(): void {
  const sync = () => {
    syncContentScripts().catch((error: unknown) => {
      console.error('NeuralFeed could not update its content scripts', error);
    });
  };
  browser.permissions.onAdded.addListener(sync);
  browser.permissions.onRemoved.addListener(({ origins }) => {
    sync();
    if (origins !== undefined && origins.length > 0) void stopRevokedTrackers(origins);
  });
  browser.runtime.onStartup.addListener(sync);
  trackingSettings.watch(sync);
  sync();
}

import { PLATFORM_ORIGINS } from '@neuralfeed/core/constants';
import type { Platform } from '@neuralfeed/core/domain';
import { loadTrackingSettings, trackingSettings } from '../../background/scopes';
import { sendMessage } from '../../protocol';

/**
 * Turns a platform on: asks Chrome for its sites first (only from a click), then switches it on.
 * Returns false when the user declined, and nothing changes.
 */
export async function turnPlatformOn(platform: Platform): Promise<boolean> {
  const granted = await browser.permissions.request({ origins: [...PLATFORM_ORIGINS[platform]] });
  if (!granted) return false;
  const settings = await loadTrackingSettings();
  await trackingSettings.setValue({
    ...settings,
    platforms: { ...settings.platforms, [platform]: true },
  });
  return true;
}

/** Stops reading a platform; Chrome access stays, so turning it back on asks nothing. */
export async function turnPlatformOff(platform: Platform): Promise<void> {
  const settings = await loadTrackingSettings();
  await trackingSettings.setValue({
    ...settings,
    platforms: { ...settings.platforms, [platform]: false },
  });
}

/**
 * Deletes the time already recorded on a site, then excludes it. A failed delete leaves the
 * site tracked, so the screen never says a site is excluded while its time is still kept.
 */
export async function excludeSite(domain: string): Promise<void> {
  await sendMessage('forgetDomain', domain);
  const settings = await loadTrackingSettings();
  if (!settings.excludedDomains.includes(domain))
    await trackingSettings.setValue({
      ...settings,
      excludedDomains: [...settings.excludedDomains, domain],
    });
}

/** Tracks an excluded site again, from now on. */
export async function includeSite(domain: string): Promise<void> {
  const settings = await loadTrackingSettings();
  await trackingSettings.setValue({
    ...settings,
    excludedDomains: settings.excludedDomains.filter((d) => d !== domain),
  });
}

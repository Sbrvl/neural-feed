import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  DEFAULT_TRACKING_SETTINGS,
  isExcluded,
  isPaused,
  loadTrackingSettings,
  saveTrackingSettings,
  syncTimeZone,
  trackingSettings,
  type TrackingSettings,
} from './scopes';

beforeEach(() => {
  fakeBrowser.reset();
});

describe('tracking settings', () => {
  it('defaults to Feeds only, every platform on and sensitive sites excluded', async () => {
    const settings = await loadTrackingSettings();
    expect(settings.scope).toBe('feeds');
    expect(Object.values(settings.platforms).every(Boolean)).toBe(true);
    expect(settings.excludedSensitive).toEqual(['banking', 'health', 'adult']);
  });

  it('falls back to the defaults when the stored value is unreadable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await trackingSettings.setValue({ scope: 'everything' } as unknown as TrackingSettings);
    await expect(loadTrackingSettings()).resolves.toEqual(DEFAULT_TRACKING_SETTINGS);
    expect(warn).toHaveBeenCalled();
  });

  it('saves a valid change and refuses an invalid one without writing', async () => {
    await saveTrackingSettings({ excludedDomains: ['news.example'] });
    expect((await trackingSettings.getValue()).excludedDomains).toEqual(['news.example']);
    await expect(saveTrackingSettings({ excludedDomains: ['not a domain'] })).rejects.toThrow();
    await expect(
      saveTrackingSettings({ scope: 'everything' as TrackingSettings['scope'] }),
    ).rejects.toThrow();
    expect((await trackingSettings.getValue()).excludedDomains).toEqual(['news.example']);
    expect((await trackingSettings.getValue()).scope).toBe('feeds');
  });

  it('pauses until the given time', () => {
    expect(isPaused(DEFAULT_TRACKING_SETTINGS, 5)).toBe(false);
    const paused = { ...DEFAULT_TRACKING_SETTINGS, pausedUntil: 10 };
    expect(isPaused(paused, 9)).toBe(true);
    expect(isPaused(paused, 10)).toBe(false);
  });

  it('keeps a valid bedtime and replaces a bad one with 23:00, keeping the other settings', async () => {
    await trackingSettings.setValue({
      ...DEFAULT_TRACKING_SETTINGS,
      bedtimeMinute: 90,
      pausedUntil: 5,
    });
    expect(await loadTrackingSettings()).toMatchObject({ bedtimeMinute: 90, pausedUntil: 5 });
    await trackingSettings.setValue({
      ...DEFAULT_TRACKING_SETTINGS,
      bedtimeMinute: 12 * 60,
      pausedUntil: 5,
    });
    expect(await loadTrackingSettings()).toMatchObject({ bedtimeMinute: 23 * 60, pausedUntil: 5 });
  });

  it('records the zone at first run and adopts a changed one with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(syncTimeZone('Europe/Paris')).resolves.toBe('Europe/Paris');
    expect((await loadTrackingSettings()).timeZone).toBe('Europe/Paris');
    await syncTimeZone('Europe/Paris');
    expect(warn).not.toHaveBeenCalled();
    await syncTimeZone('America/New_York');
    expect((await loadTrackingSettings()).timeZone).toBe('America/New_York');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('excludes listed domains and sensitive categories', () => {
    const settings = { ...DEFAULT_TRACKING_SETTINGS, excludedDomains: ['example.com'] };
    expect(isExcluded(settings, 'example.com', 'news')).toBe(true);
    expect(isExcluded(settings, 'bank.com', 'banking')).toBe(true);
    expect(isExcluded({ ...settings, excludedSensitive: [] }, 'bank.com', 'banking')).toBe(false);
    expect(isExcluded(settings, 'other.com', 'news')).toBe(false);
  });
});

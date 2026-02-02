import { describe, expect, it } from 'vitest';
import { DEFAULT_TRACKING_SETTINGS } from '../../background/tracking-item';
import { recordingStatus } from './status';

const NOW = Date.parse('2026-12-18T12:00:00Z');

describe('recordingStatus', () => {
  it('says nothing before the settings are read', () => {
    expect(recordingStatus(null, false, NOW)).toBe('');
  });

  it('says what is recorded, with the Mac app when connected', () => {
    expect(recordingStatus(DEFAULT_TRACKING_SETTINGS, false, NOW)).toBe('Recording · in Chrome');
    expect(recordingStatus(DEFAULT_TRACKING_SETTINGS, true, NOW)).toBe(
      'Recording · in Chrome and on this Mac',
    );
  });

  it('says when it is paused, and when every feed is off', () => {
    const paused = { ...DEFAULT_TRACKING_SETTINGS, pausedUntil: NOW + 3_600_000 };
    expect(recordingStatus(paused, false, NOW)).toMatch(/^Paused until \d\d:\d\d$/);
    expect(recordingStatus({ ...paused, pausedUntil: NOW - 1 }, false, NOW)).toBe(
      'Recording · in Chrome',
    );
    const off = Object.fromEntries(
      Object.keys(DEFAULT_TRACKING_SETTINGS.platforms).map((p) => [p, false]),
    ) as typeof DEFAULT_TRACKING_SETTINGS.platforms;
    expect(recordingStatus({ ...DEFAULT_TRACKING_SETTINGS, platforms: off }, false, NOW)).toBe(
      'Not recording: every feed is off',
    );
  });
});

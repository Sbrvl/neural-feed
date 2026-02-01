import type { TrackingSettings } from '../../background/scopes';

const clock = (at: number) =>
  new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** What the shell says about recording, from the stored settings and the Mac app link. */
export function recordingStatus(
  settings: TrackingSettings | null,
  connected: boolean,
  now: number,
): string {
  if (!settings) return '';
  if (settings.pausedUntil !== null && settings.pausedUntil > now)
    return `Paused until ${clock(settings.pausedUntil)}`;
  if (settings.scope === 'feeds' && !Object.values(settings.platforms).some(Boolean))
    return 'Not recording: every feed is off';
  return connected ? 'Recording · in Chrome and on this Mac' : 'Recording · in Chrome';
}

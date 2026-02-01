import type { Relative } from '../baseline';

/** "+18%", "−7%" or "±0%". */
export function formatSigned(ratio: number): string {
  const percent = Math.round(ratio * 100);
  const sign = percent > 0 ? '+' : percent < 0 ? '−' : '±';
  return `${sign}${Math.abs(percent)}%`;
}

export function formatRelative(relative: Relative): string {
  switch (relative.state) {
    case 'calibrating':
      return `Calibrating · ${relative.clips} of ${relative.needed}`;
    case 'empty':
      return 'No clips yet';
    case 'ready':
      return `${formatSigned(relative.relative)} vs your usual`;
  }
}

/** Values only, for a column headed "vs usual". */
export function formatRelativeShort(relative: Relative): string {
  switch (relative.state) {
    case 'calibrating':
      return `${String(relative.clips)}/${String(relative.needed)}`;
    case 'empty':
      return '—';
    case 'ready':
      return formatSigned(relative.relative);
  }
}

export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function formatPercent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

export const PROFILE_LABEL = {
  sensory_led: 'Sensory-led',
  control_led: 'Control-led',
  default_mode_led: 'Default-mode-led',
  balanced: 'Balanced',
} as const;

export const PLATFORM_LABEL = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube Shorts',
} as const;

const dateTime = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

export function formatWhen(timestamp: number): string {
  return dateTime.format(timestamp);
}

const day = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** "Fri 18 Dec", without the commas some locales add. */
export function formatDay(timestamp: number): string {
  return day.format(timestamp).replaceAll(',', '');
}

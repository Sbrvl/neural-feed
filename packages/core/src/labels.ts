import type { Format, Mode, Platform } from './domain';

/** How readouts and cards name each mode, as an activity. */
export const MODE_LABELS: Readonly<Record<Mode, string>> = {
  create: 'writing',
  deep_read: 'deep reading',
  learn: 'learning',
  scroll: 'scrolling',
  watch: 'watching',
  communicate: 'messaging',
  other: 'other things',
};

export const PLATFORM_LABELS: Readonly<Record<Platform, string>> = {
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  x: 'X',
  reddit: 'Reddit',
};

export const FORMAT_LABELS: Readonly<Record<Format, string>> = {
  short_video: 'short video',
  long_video: 'long video',
  text: 'text posts',
  image: 'images',
  carousel: 'carousels',
  document: 'documents',
  link: 'links',
  live: 'live streams',
};

/** "3 h", "1 h 20 min", "45 min", "under 1 min". Rounded to the minute. */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'under 1 min';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** A share from 0 to 1 as a whole percentage, such as "32%". */
export function formatShare(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** "a", "a and b", "a, b and c". */
export function listPhrase(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.slice(-1).join('')}`;
}

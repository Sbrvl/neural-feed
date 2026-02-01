/**
 * Plain values and helpers the content script needs, with no zod: importing `./domain` would
 * pull its schemas into every page (spec section 18, a 60 kB content-script budget).
 * `./domain` re-exports all of them.
 */

/** Content scripts flush a batch every this many milliseconds, on hide and on pagehide. */
export const BATCH_FLUSH_MS = 5_000;
/** ...or as soon as this many events are waiting. */
export const BATCH_MAX_EVENTS = 50;
/** Main content at least this long is long-form: it can be deep read and may send a text sample. */
export const LONGFORM_MIN_WORDS = 600;
/** An activity event carries at most this many mode segments. */
export const MAX_EVENT_SEGMENTS = 100;
/** Text longer than this is cut by the adapter before it leaves the page. */
export const MAX_TEXT_CHARS = 500;

export const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'linkedin', 'x', 'reddit'] as const;

/**
 * A lowercase domain name such as `example.co.uk`, punycode for non-ASCII, at least two labels and
 * a top-level label that isn't numeric: never an IP, URL, path or port (D34). At most 253 chars.
 */
export const DOMAIN_PATTERN =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/** True for a string that matches DOMAIN_PATTERN within the 253-char limit. */
export const isDomainName = (value: string): boolean =>
  value.length <= 253 && DOMAIN_PATTERN.test(value);

/**
 * A short key for a creator, so rollups kept for good hold no handles (D22). Handles compare
 * case-insensitively. Pseudonymous, not anonymous: a known handle can be hashed and matched.
 * cyrb53, a 53-bit non-cryptographic hash, as 14 hex digits.
 */
export function hashHandle(platform: (typeof PLATFORMS)[number], handle: string): string {
  const input = `${platform}:${handle.trim().toLowerCase()}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return hash.toString(16).padStart(14, '0');
}

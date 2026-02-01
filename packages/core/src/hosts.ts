import { isDomainName, PLATFORMS } from './constants';
import type { Platform } from './domain';
import { PUBLIC_SUFFIX_RULES } from './public-suffixes';

/** Where each platform's feeds live: its optional host permissions and content-script matches. */
export const PLATFORM_ORIGINS: Readonly<Record<Platform, readonly string[]>> = {
  youtube: ['https://www.youtube.com/*', 'https://m.youtube.com/*'],
  tiktok: ['https://www.tiktok.com/*'],
  instagram: ['https://www.instagram.com/*'],
  linkedin: ['https://www.linkedin.com/*'],
  x: ['https://x.com/*'],
  reddit: ['https://www.reddit.com/*', 'https://old.reddit.com/*'],
};

const hostOfPattern = (pattern: string) => pattern.replace(/^https:\/\//, '').replace(/\/\*$/, '');

/** The platform whose feeds a page host serves, or null for any other site. */
export function platformForHost(hostname: string): Platform | null {
  const host = hostname.toLowerCase();
  return (
    PLATFORMS.find((platform) =>
      PLATFORM_ORIGINS[platform].some((pattern) => hostOfPattern(pattern) === host),
    ) ?? null
  );
}

interface SuffixRules {
  exact: Set<string>;
  /** `*.ck` is stored as `ck`: any one label under it is a suffix. */
  wildcard: Set<string>;
  /** `!www.ck` is stored as `www.ck`: a registrable domain despite a wildcard. */
  exception: Set<string>;
}

let rules: SuffixRules | undefined;
/** Parsed on first use and kept: about 10,000 rules. */
function suffixRules(): SuffixRules {
  if (!rules) {
    rules = { exact: new Set(), wildcard: new Set(), exception: new Set() };
    for (const rule of PUBLIC_SUFFIX_RULES.split(' ')) {
      if (rule.startsWith('!')) rules.exception.add(rule.slice(1));
      else if (rule.startsWith('*.')) rules.wildcard.add(rule.slice(2));
      else rules.exact.add(rule);
    }
  }
  return rules;
}

/** How many trailing labels form the public suffix, by the PSL algorithm (default rule `*`). */
function suffixLength(labels: readonly string[]): number {
  const { exact, wildcard, exception } = suffixRules();
  const from = (i: number) => labels.slice(i).join('.');
  for (let i = 0; i < labels.length; i++) {
    if (exception.has(from(i))) return labels.length - i - 1;
  }
  // Scanning from the left finds the rule with the most labels first.
  for (let i = 0; i < labels.length; i++) {
    if (exact.has(from(i)) || wildcard.has(from(i + 1))) return labels.length - i;
  }
  return 1;
}

/**
 * The registrable domain of a host by the full Public Suffix List, private section included:
 * `news.bbc.co.uk` → `bbc.co.uk`, `docs.someone.github.io` → `someone.github.io`. Null for IPs,
 * single labels, bare public suffixes and anything else that isn't a domain name. Non-ASCII
 * hosts must already be punycode, as `location.hostname` gives them. Ingest reduces the page
 * host a content script sends to this before storing it (D34).
 */
export function registrableDomain(hostname: string): string | null {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!isDomainName(host)) return null;
  const labels = host.split('.');
  const suffix = suffixLength(labels);
  return labels.length > suffix ? labels.slice(-(suffix + 1)).join('.') : null;
}

/** True when a domain is already registrable, not a subdomain that could reveal more (D34). */
export function isRegistrableDomain(domain: string): boolean {
  return registrableDomain(domain) === domain;
}

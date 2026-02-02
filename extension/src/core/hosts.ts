import { DomainSchema, PLATFORMS, type Platform } from './domain';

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

/**
 * Second-level public suffixes under which the registrable domain has three labels.
 * shortcut: a short list instead of the Public Suffix List, so hosts under other multi-label
 * suffixes are cut to two labels (coarser, never finer); switch to the PSL data when the
 * categories module bundles it.
 */
const MULTI_LABEL_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'me.uk',
  'ltd.uk',
  'plc.uk',
  'com.au',
  'net.au',
  'org.au',
  'edu.au',
  'gov.au',
  'co.nz',
  'org.nz',
  'co.jp',
  'ne.jp',
  'or.jp',
  'ac.jp',
  'co.kr',
  'or.kr',
  'co.in',
  'net.in',
  'org.in',
  'co.za',
  'org.za',
  'co.il',
  'org.il',
  'com.br',
  'net.br',
  'org.br',
  'com.mx',
  'com.ar',
  'com.cn',
  'net.cn',
  'org.cn',
  'com.hk',
  'com.sg',
  'com.tw',
  'com.tr',
  'com.my',
  'com.ph',
  'com.vn',
  'com.ua',
  'com.pl',
  'gouv.fr',
  'co.id',
  'or.id',
  'co.th',
  'in.th',
]);

/**
 * The registrable domain of a host (`news.bbc.co.uk` → `bbc.co.uk`), or null for IPs, single
 * labels and anything else that isn't a domain name. Content scripts send only this (D34).
 */
export function registrableDomain(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!DomainSchema.safeParse(host).success) return null;
  const labels = host.split('.');
  const size = MULTI_LABEL_SUFFIXES.has(labels.slice(-2).join('.')) ? 3 : 2;
  return labels.length >= size ? labels.slice(-size).join('.') : null;
}

/** True when a domain is already registrable, not a subdomain that could reveal more (D34). */
export function isRegistrableDomain(domain: string): boolean {
  return registrableDomain(domain) === domain;
}

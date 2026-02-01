import { z } from 'zod';
import {
  CategorySchema,
  DomainSchema,
  SENSITIVE_CATEGORIES,
  type Category,
} from '@neuralfeed/core/domain';
import { registrableDomain } from '@neuralfeed/core/hosts';
import { CURATED_CATEGORIES } from './curated';
import domainsJson from './lists/domains.json';
import sensitiveJson from './lists/sensitive.json';
import { categoryFromSignals, type PageSignals } from './signals';

export interface SiteCategory {
  /** The registrable domain, the only part of the address that is stored (D34). */
  domain: string;
  /** Banking, health and adult are in SENSITIVE_CATEGORIES and excluded by default. */
  category: Category;
  /** Where the category came from; `default` means an unknown site and no page signals. */
  source: 'curated' | 'list' | 'signals' | 'default';
}

const DomainListsSchema = z.object({
  categories: z.partialRecord(CategorySchema, z.array(DomainSchema)),
});
const SensitiveListsSchema = z.object({
  sensitive: z.partialRecord(z.enum(SENSITIVE_CATEGORIES), z.array(DomainSchema)),
});

function invert(lists: Partial<Record<Category, string[]>>): Map<string, Category> {
  const map = new Map<string, Category>();
  for (const [category, domains] of Object.entries(lists) as [Category, string[]][]) {
    for (const domain of domains) map.set(domain, category);
  }
  return map;
}

let index: { curated: Map<string, Category>; listed: Map<string, Category> } | undefined;
/** Built on first use and kept: about 9,000 entries, parsed once per worker. */
function getIndex() {
  index ??= {
    curated: new Map(Object.entries(CURATED_CATEGORIES)),
    // Sensitive entries go last so they win: a bank never counts as shopping.
    listed: new Map([
      ...invert(DomainListsSchema.parse(domainsJson).categories),
      ...invert(SensitiveListsSchema.parse(sensitiveJson).sensitive),
    ]),
  };
  return index;
}

/**
 * The host itself, then each parent that still has two labels. Going past the registrable domain
 * lets one curated entry cover a private suffix's sites (`blogspot.com` for `x.blogspot.com`).
 */
function candidates(host: string): string[] {
  const labels = host.split('.');
  return labels.slice(0, -1).map((_, i) => labels.slice(i).join('.'));
}

function firstMatch<V>(map: Map<string, V>, keys: readonly string[]): V | undefined {
  for (const key of keys) {
    const value = map.get(key);
    if (value !== undefined) return value;
  }
  return undefined;
}

/**
 * The category of the site at `hostname` (as `location.hostname` gives it): the most specific
 * curated entry, else the bundled lists, else the page signals, else `other`. Null for
 * addresses without a registrable domain (IP addresses, localhost), which are not tracked.
 */
export function categorizeSite(hostname: string, signals?: PageSignals): SiteCategory | null {
  const domain = registrableDomain(hostname);
  if (!domain) return null;
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  const keys = candidates(host.endsWith(`.${domain}`) ? host : domain);
  const { curated, listed } = getIndex();
  const curatedCategory = firstMatch(curated, keys);
  if (curatedCategory) return { domain, category: curatedCategory, source: 'curated' };
  const listedCategory = firstMatch(listed, keys);
  if (listedCategory) return { domain, category: listedCategory, source: 'list' };
  if (signals) return { domain, category: categoryFromSignals(signals), source: 'signals' };
  return { domain, category: 'other', source: 'default' };
}

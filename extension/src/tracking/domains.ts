import type { Category } from '../core/domain';

/**
 * Site categories by registrable domain. The categories module implements it with the bundled
 * domain list (spec section 14); `unlistedCategories` stands in where that list isn't wired.
 */
export interface CategoryLookup {
  /** The domain's category from the list, or null when the domain is not listed. */
  category(domain: string): Category | null;
}

/** No list: every domain falls back to its page signals, then `other`. */
export const unlistedCategories: CategoryLookup = { category: () => null };

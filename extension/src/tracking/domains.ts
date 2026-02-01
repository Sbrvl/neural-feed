import type { Category } from '@neuralfeed/core/domain';

/**
 * Site categories by registrable domain. The categories module implements it with the bundled
 * domain list (spec section 14); `unlistedCategories` stands in where that list isn't wired.
 */
export interface CategoryLookup {
  /** The category of a hostname or registrable domain from the list, or null when not listed. */
  category(host: string): Category | null;
}

/** No list: every domain falls back to its page signals, then `other`. */
export const unlistedCategories: CategoryLookup = { category: () => null };

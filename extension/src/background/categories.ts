import { categorizeSite } from '../categories';
import type { CategoryLookup } from '../tracking/domains';

/** The bundled lists (#24) as a lookup: only curated and listed domains have a category. */
export const bundledCategories: CategoryLookup = {
  category(domain) {
    const site = categorizeSite(domain);
    return site !== null && (site.source === 'curated' || site.source === 'list')
      ? site.category
      : null;
  },
};

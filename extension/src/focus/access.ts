import { PLATFORM_ORIGINS } from '@neuralfeed/core/constants';
import { findSwitchPlatform } from './hide';
import { originsFor } from './origins';
import { focusListItem, loadFocusState } from './store';

export { originsFor, requestAccess } from './origins';

/**
 * What the rules, focus list and switches need but the user hasn't granted: site domains and
 * platforms. The settings UI shows these as "needs access" with a button that calls
 * requestAccess() from the click.
 */
export async function accessNeeded(): Promise<{ domains: string[]; platforms: string[] }> {
  const [state, focusList] = await Promise.all([loadFocusState(), focusListItem.getValue()]);
  const domains = [
    ...new Set([...state.rules.filter((r) => r.enabled).map((r) => r.domain), ...focusList]),
  ];
  const platforms = [...new Set(state.switches.map(findSwitchPlatform))];
  const [missingDomains, missingPlatforms] = await Promise.all([
    Promise.all(
      domains.map(async (d) =>
        (await browser.permissions.contains({ origins: originsFor(d) })) ? [] : [d],
      ),
    ),
    Promise.all(
      platforms.map(async (p) =>
        (await browser.permissions.contains({ origins: [...PLATFORM_ORIGINS[p]] })) ? [] : [p],
      ),
    ),
  ]);
  return { domains: missingDomains.flat().sort(), platforms: missingPlatforms.flat().sort() };
}

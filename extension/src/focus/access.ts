import { PLATFORM_ORIGINS } from '@neuralfeed/core/constants';
import { findSwitchPlatform } from './hide';
import { focusListItem, loadFocusState } from './store';

/**
 * Host patterns a rule on `domain` needs: with declarativeNetRequestWithHostAccess, redirects
 * only act on hosts the user has granted.
 */
export function originsFor(domain: string): string[] {
  return [
    `https://${domain}/*`,
    `https://*.${domain}/*`,
    `http://${domain}/*`,
    `http://*.${domain}/*`,
  ];
}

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

/** Asks for host access to `domains`; Chrome only shows the prompt from a user gesture. */
export function requestAccess(domains: readonly string[]): Promise<boolean> {
  return browser.permissions.request({ origins: domains.flatMap(originsFor) });
}

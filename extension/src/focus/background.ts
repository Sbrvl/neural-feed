import { PLATFORM_ORIGINS } from '@neuralfeed/core/constants';
import {
  applyDynamicRules,
  blockedSites,
  desiredRules,
  domainsNeedingUsage,
  nextCheckAt,
  redirectFor,
} from './dnr';
import { SWITCHES, hideScripts, syncHideScripts } from './hide';
import { loadFocusState, overridesItem, rulesItem, sessionItem, switchesItem } from './store';
import { coversDomain } from './rules';
import type { UsageProvider } from './usage';

const ALARM = 'focus-sync';
/** Chrome fires alarms no sooner than 30 s after they are set. */
const MIN_ALARM_DELAY_MS = 30_000;

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

async function grantedSwitches(enabled: readonly string[]) {
  const granted = await Promise.all(
    SWITCHES.filter((s) => enabled.includes(s.id)).map(async (s) =>
      (await browser.permissions.contains({ origins: [...PLATFORM_ORIGINS[s.platform]] }))
        ? [s.id]
        : [],
    ),
  );
  return granted.flat();
}

/**
 * Sends tabs already open on a blocked site to the block page: rules only catch new
 * navigations, and a limit usually runs out while the site is open. Only tabs on hosts the
 * user granted show their URL, so only those are seen.
 */
export async function redirectOpenTabs(blocked: readonly { domain: string; path: string }[]) {
  if (blocked.length === 0) return;
  const tabs = await browser.tabs.query({
    url: blocked.flatMap(({ domain }) => [`*://${domain}/*`, `*://*.${domain}/*`]),
  });
  await Promise.all(
    tabs.map(async (tab) => {
      const host = tab.url === undefined ? null : URL.parse(tab.url)?.hostname;
      const target = host ? blocked.find(({ domain }) => coversDomain(domain, host)) : undefined;
      if (tab.id !== undefined && target)
        await browser.tabs.update(tab.id, {
          url: browser.runtime.getURL(target.path),
        });
    }),
  );
}

/** Sends a tab whose address changed in-page to where the rules send a page load. */
export async function blockInPage(tabId: number, url: string): Promise<void> {
  const target = redirectFor(await browser.declarativeNetRequest.getDynamicRules(), url);
  if (target === null) return;
  const next = target.startsWith('/') ? browser.runtime.getURL(target) : target;
  await browser.tabs.update(tabId, { url: next }).catch((error: unknown) => {
    console.error('Could not block an in-page navigation', error);
  });
}

/** Computes the focus rules and applies them: DNR rules, hide CSS and the next check alarm. */
async function syncFocus(usage: UsageProvider): Promise<void> {
  const now = Date.now();
  const zone = timeZone();
  const state = await loadFocusState();
  const minutes = new Map(
    await Promise.all(
      domainsNeedingUsage(state).map(
        async (domain) => [domain, await usage.attendedMinutesToday(domain, now, zone)] as const,
      ),
    ),
  );
  await applyDynamicRules(browser.declarativeNetRequest, desiredRules(state, now, zone, minutes));
  await redirectOpenTabs(blockedSites(state, now, zone, minutes));
  await syncHideScripts(browser.scripting, hideScripts(await grantedSwitches(state.switches)));
  const next = nextCheckAt(state, now, zone, minutes);
  if (next === null) await browser.alarms.clear(ALARM);
  else await browser.alarms.create(ALARM, { when: Math.max(next, now + MIN_ALARM_DELAY_MS) });
}

/**
 * Keeps site rules, feature blocks and hidden recommendations applied: on service worker start,
 * on any change to them or to host permissions, and on an alarm at the next boundary.
 */
export function registerFocusTools(deps: { usage: UsageProvider }): () => Promise<void> {
  let queue = Promise.resolve();
  // Syncs run one at a time, so two never diff against the same rules.
  const sync = () => {
    queue = queue
      .then(() => syncFocus(deps.usage))
      .catch((error: unknown) => {
        console.error('Could not apply focus rules', error);
      });
  };
  // Registration runs on every service worker start; startup and install sync again in case
  // the worker was already running or the rules were cleared by an update.
  browser.runtime.onStartup.addListener(sync);
  browser.runtime.onInstalled.addListener(sync);
  browser.permissions.onAdded.addListener(sync);
  browser.permissions.onRemoved.addListener(sync);
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) sync();
  });
  for (const item of [rulesItem, switchesItem, sessionItem, overridesItem]) item.watch(sync);
  // In-page navigation changes the address without a request; Chrome only shows it for granted
  // hosts. Chrome keeps the dynamic rules across worker restarts, so they are read from there.
  browser.tabs.onUpdated.addListener((tabId, { url }) => {
    if (url !== undefined) void blockInPage(tabId, url);
  });
  sync();
  // Resolves once every sync queued so far has finished; for tests and callers that must wait.
  return () => queue;
}

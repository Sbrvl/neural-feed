import { PLATFORM_ORIGINS } from '../core/hosts';
import { applyDynamicRules, desiredRules, domainsNeedingUsage, nextCheckAt } from './dnr';
import { SWITCHES, hideScripts, syncHideScripts } from './hide';
import { loadFocusState, overridesItem, rulesItem, sessionItem, switchesItem } from './store';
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
  sync();
  // Resolves once every sync queued so far has finished; for tests and callers that must wait.
  return () => queue;
}

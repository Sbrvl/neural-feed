import type { BlockTarget } from '../../focus/block-page';
import type { BlockedActions } from './Blocked';

const ALLOW_WAIT_MS = 3_000;
const POLL_MS = 100;

/** Resolves once the background has applied the override, so the page isn't redirected again. */
async function waitForAllowRule(target: BlockTarget): Promise<void> {
  const allows = (condition: chrome.declarativeNetRequest.RuleCondition) =>
    target.type === 'feature'
      ? condition.regexFilter === target.feature.urlRegex
      : (condition.requestDomains?.includes(target.domain) ?? false);
  const deadline = Date.now() + ALLOW_WAIT_MS;
  while (Date.now() < deadline) {
    const rules = await browser.declarativeNetRequest.getDynamicRules();
    if (rules.some((rule) => rule.action.type === 'allow' && allows(rule.condition))) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error('The override was not applied in time.');
}

export const browserActions: BlockedActions = {
  async openForFiveMinutes(target: BlockTarget) {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // Its checks need zod, loaded only when the user asks for the 5 minutes.
    const { recordOverride } = await import('../../focus/store');
    await recordOverride(
      target.type === 'feature' ? { feature: target.feature } : { domain: target.domain },
      Date.now(),
      timeZone,
    );
    await waitForAllowRule(target);
    // The blocked URL is never kept, so the site's home page (or the feature's page) opens.
    location.assign(target.type === 'feature' ? target.feature.home : `https://${target.domain}/`);
  },
  async closeTab() {
    const tab = await browser.tabs.getCurrent();
    if (tab?.id === undefined) window.close();
    else await browser.tabs.remove(tab.id);
  },
};

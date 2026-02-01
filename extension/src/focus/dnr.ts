import { addDays, dayKey, dayStart } from '@neuralfeed/core/time';
import { blockPagePath } from './block-page';
import { SWITCHES, findFeature, type SwitchId } from './hide';
import { isBlocked, nextScheduleBoundary } from './rules';
import type { FocusSession, Override, SiteRule } from './rules';

export interface FocusState {
  rules: readonly SiteRule[];
  switches: readonly SwitchId[];
  overrides: readonly Override[];
  session: FocusSession | null;
  /** Added to block page paths; see blockPagePath(). */
  nonce?: string;
}

type Rule = chrome.declarativeNetRequest.Rule;
export type RuleSpec = Omit<Rule, 'id'>;
export type DnrApi = Pick<
  typeof chrome.declarativeNetRequest,
  'getDynamicRules' | 'updateDynamicRules'
>;

/** Dynamic rule ids this module owns; rules outside the range are left alone. */
export const FIRST_RULE_ID = 10_000;
export const LAST_RULE_ID = 19_999;

/**
 * Higher wins: a site block, then a feature override, a feature block and a hide redirect. A site
 * override drops its domain's block redirect instead of outranking it, so the domain's feature
 * blocks still apply; its allow rule sits below everything and only marks the override applied.
 */
const PRIORITY = { siteAllow: 1, hide: 2, feature: 3, featureAllow: 4, site: 5 } as const;
const MAIN_FRAME = (): ['main_frame'] => ['main_frame'];
/** A limit this close to its budget is checked every minute. */
const NEAR_LIMIT_MINUTES = 5;

const unique = (values: readonly string[]) => [...new Set(values)].sort();

const limitDomains = (rules: readonly SiteRule[]) =>
  unique(rules.filter((r) => r.enabled && r.kind === 'limit').map((r) => r.domain));

/** Domains whose attended minutes the next sync needs. */
export function domainsNeedingUsage(state: FocusState): string[] {
  return limitDomains(state.rules);
}

/** The sites blocked right now, each with the block page path naming its rule. */
export function blockedSites(
  state: FocusState,
  now: number,
  timeZone: string,
  usage: ReadonlyMap<string, number>,
): { domain: string; path: string }[] {
  const active = state.session && now < state.session.endsAt ? state.session : null;
  const domains = unique([
    ...state.rules.filter((r) => r.enabled).map((r) => r.domain),
    ...(active?.domains ?? []),
  ]);
  return domains.flatMap((domain) => {
    const decision = isBlocked(
      domain,
      now,
      state.rules,
      usage.get(domain) ?? 0,
      state.overrides,
      active,
      timeZone,
    );
    return decision.blocked
      ? [
          {
            domain,
            path: blockPagePath({ type: 'site', domain, reason: decision.reason }, state.nonce),
          },
        ]
      : [];
  });
}

/**
 * The dynamic rules for the current state: redirects for blocked domains (with the reason in
 * the query, never the URL), hide and feature redirects, and allow rules for active overrides.
 */
export function desiredRules(
  state: FocusState,
  now: number,
  timeZone: string,
  usage: ReadonlyMap<string, number>,
): RuleSpec[] {
  const site = blockedSites(state, now, timeZone, usage).map(({ domain, path }): RuleSpec => ({
    priority: PRIORITY.site,
    action: { type: 'redirect', redirect: { extensionPath: path } },
    condition: { requestDomains: [domain], resourceTypes: MAIN_FRAME() },
  }));
  const switches = SWITCHES.flatMap((s): RuleSpec[] => {
    if (!state.switches.includes(s.id)) return [];
    if (s.type === 'hide' && s.redirect)
      return [
        {
          priority: PRIORITY.hide,
          action: { type: 'redirect', redirect: { url: s.redirect.url } },
          condition: { regexFilter: s.redirect.regex, resourceTypes: MAIN_FRAME() },
        },
      ];
    if (s.type === 'feature' && s.urlRegex !== undefined)
      return [
        {
          priority: PRIORITY.feature,
          action: {
            type: 'redirect',
            redirect: {
              extensionPath: blockPagePath({ type: 'feature', feature: s }, state.nonce),
            },
          },
          condition: { regexFilter: s.urlRegex, resourceTypes: MAIN_FRAME() },
        },
      ];
    return [];
  });
  const allows = state.overrides.flatMap((o): RuleSpec[] => {
    if (!(o.at <= now && now < o.until)) return [];
    const regex = o.feature === undefined ? undefined : findFeature(o.feature)?.urlRegex;
    if (o.feature !== undefined && regex === undefined) return [];
    return [
      {
        priority: regex === undefined ? PRIORITY.siteAllow : PRIORITY.featureAllow,
        action: { type: 'allow' },
        condition:
          regex === undefined
            ? { requestDomains: [o.domain], resourceTypes: MAIN_FRAME() }
            : { regexFilter: regex, resourceTypes: MAIN_FRAME() },
      },
    ];
  });
  return [...site, ...switches, ...allows];
}

/** True when `host` is `domain` or one of its subdomains, as DNR's requestDomains match. */
const inDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/**
 * Where the rules send a main-frame visit to `url`, or null when they let it through: the
 * matching rule with the highest priority wins, as in DNR. Sites that change pages without
 * loading one (LinkedIn, YouTube, Instagram) never reach DNR, so the background runs their
 * address changes through this.
 */
export function redirectFor(rules: readonly RuleSpec[], url: string): string | null {
  const host = URL.parse(url)?.hostname;
  if (!host) return null;
  let best: RuleSpec | undefined;
  for (const rule of rules) {
    const { regexFilter, requestDomains, isUrlFilterCaseSensitive } = rule.condition;
    // DNR matches without case unless told otherwise.
    const flags = isUrlFilterCaseSensitive === true ? '' : 'i';
    if (regexFilter !== undefined && !new RegExp(regexFilter, flags).test(url)) continue;
    if (requestDomains !== undefined && !requestDomains.some((d) => inDomain(host, d))) continue;
    const [p, q] = [rule.priority ?? 1, best?.priority ?? 1];
    // At equal priority DNR prefers allow over redirect.
    if (best === undefined || p > q || (p === q && rule.action.type === 'allow')) best = rule;
  }
  const redirect = best?.action.redirect;
  if (best?.action.type !== 'redirect' || redirect === undefined) return null;
  return redirect.url ?? (redirect.extensionPath === undefined ? null : redirect.extensionPath);
}

/** JSON with sorted keys, leaving out values the browser may add or drop (false, undefined). */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined && v !== false)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

const ruleKey = ({ priority, action, condition }: RuleSpec) =>
  canonical({ priority, action, condition });

/**
 * Brings the browser's dynamic rules in our id range to `wanted` with one update that removes
 * only stale rules and adds only missing ones. Returns how many it removed and added.
 */
export async function applyDynamicRules(
  api: DnrApi,
  wanted: readonly RuleSpec[],
): Promise<{ removed: number; added: number }> {
  const current = (await api.getDynamicRules()).filter(
    (rule) => rule.id >= FIRST_RULE_ID && rule.id <= LAST_RULE_ID,
  );
  const unmatched = new Map(current.map((rule) => [rule.id, ruleKey(rule)]));
  const missing = wanted.filter((spec) => {
    const key = ruleKey(spec);
    const match = [...unmatched].find(([, k]) => k === key);
    if (match) unmatched.delete(match[0]);
    return !match;
  });
  const removeRuleIds = [...unmatched.keys()];
  if (missing.length === 0 && removeRuleIds.length === 0) return { removed: 0, added: 0 };
  const taken = new Set(current.map((rule) => rule.id).filter((id) => !unmatched.has(id)));
  let next = FIRST_RULE_ID;
  const addRules = missing.map((spec) => {
    while (taken.has(next)) next++;
    if (next > LAST_RULE_ID) throw new RangeError('Too many focus rules');
    taken.add(next);
    return { ...spec, id: next };
  });
  await api.updateDynamicRules({ removeRuleIds, addRules });
  return { removed: removeRuleIds.length, added: addRules.length };
}

/**
 * When the rules must be computed again: the next schedule boundary, session end, override
 * expiry, next feed day (limits reset), or a limit check. Usage grows at most a minute per
 * minute, so a limit is rechecked when it could first come near, then every minute.
 */
export function nextCheckAt(
  state: FocusState,
  now: number,
  timeZone: string,
  usage: ReadonlyMap<string, number>,
): number | null {
  const candidates: number[] = [];
  const boundary = nextScheduleBoundary(state.rules, now, timeZone);
  if (boundary !== null) candidates.push(boundary);
  if (state.session && state.session.endsAt > now) candidates.push(state.session.endsAt);
  for (const o of state.overrides) if (o.until > now) candidates.push(o.until);
  const limits = state.rules.filter((r) => r.enabled && r.dailyMinutes !== undefined);
  if (limits.length > 0) candidates.push(dayStart(addDays(dayKey(now, timeZone), 1), timeZone));
  for (const rule of limits) {
    const remaining = (rule.dailyMinutes ?? 0) - (usage.get(rule.domain) ?? 0);
    if (remaining <= 0) continue;
    candidates.push(now + Math.max(1, remaining - NEAR_LIMIT_MINUTES) * 60_000);
  }
  return candidates.length === 0 ? null : Math.min(...candidates);
}

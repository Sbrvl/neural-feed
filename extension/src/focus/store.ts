import { storage } from '@wxt-dev/storage';
import { z } from 'zod';
import { DayKeySchema } from '@neuralfeed/core/domain';
import { addDays, dayKey, type DayKey } from '@neuralfeed/core/time';
import type { FocusState } from './dnr';
import { isSwitchId, type FeatureBlock, type SwitchId } from './hide';
import {
  FocusSessionSchema,
  OverrideSchema,
  RuleDomainSchema,
  SiteRuleSchema,
  SiteRulesSchema,
  type FocusSession,
  type Override,
  type SiteRule,
} from './rules';

/** How long "Open for 5 minutes" lasts. */
export const OVERRIDE_MS = 5 * 60_000;
export const FOCUS_SESSION_MINUTES = [25, 50, 90] as const;
export type FocusSessionMinutes = (typeof FOCUS_SESSION_MINUTES)[number];
/** Override counts are kept this many days, enough for a week view and its comparison. */
const OVERRIDE_COUNT_DAYS = 60;
const MAX_CHANGES = 1_000;

/**
 * When a rule or switch was turned on or off, so the readout can compare the two weeks before
 * with the two weeks after. Subjects are `site:<domain>:<kind>` or a switch id.
 */
export const FocusChangeSchema = z.object({
  subject: z.string().min(1).max(300),
  enabled: z.boolean(),
  at: z.number().int().nonnegative(),
});
export type FocusChange = z.infer<typeof FocusChangeSchema>;

export const rulesItem = storage.defineItem<SiteRule[]>('local:focusRules', { fallback: [] });
export const switchesItem = storage.defineItem<SwitchId[]>('local:focusSwitches', { fallback: [] });
/** The domains a focus session blocks. */
export const focusListItem = storage.defineItem<string[]>('local:focusList', { fallback: [] });
export const sessionItem = storage.defineItem<FocusSession | null>('local:focusSession', {
  fallback: null,
});
export const overridesItem = storage.defineItem<Override[]>('local:focusOverrides', {
  fallback: [],
});
export const overrideCountsItem = storage.defineItem<Record<DayKey, number>>(
  'local:focusOverrideCounts',
  { fallback: {} },
);
export const changesItem = storage.defineItem<FocusChange[]>('local:focusChanges', {
  fallback: [],
});
/** Marks block pages the extension opened; new each browser session. See blockPagePath(). */
export const nonceItem = storage.defineItem<string>('session:focusNonce', { fallback: '' });

async function ensureNonce(): Promise<string> {
  const nonce = await nonceItem.getValue();
  if (nonce !== '') return nonce;
  const fresh = crypto.randomUUID();
  await nonceItem.setValue(fresh);
  return fresh;
}

/** Keeps the entries that pass `schema`; reports the rest, which are never used. */
function valid<T>(schema: z.ZodType<T>, values: readonly unknown[], what: string): T[] {
  return values.flatMap((value) => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) console.warn(`Ignoring an invalid ${what}`, parsed.error.issues);
    return parsed.success ? [parsed.data] : [];
  });
}

export async function loadFocusState(): Promise<FocusState> {
  const [rules, switches, overrides, session, nonce] = await Promise.all([
    rulesItem.getValue(),
    switchesItem.getValue(),
    overridesItem.getValue(),
    sessionItem.getValue(),
    ensureNonce(),
  ]);
  const parsedSession = session === null ? null : FocusSessionSchema.safeParse(session);
  if (parsedSession && !parsedSession.success)
    console.warn('Ignoring an invalid focus session', parsedSession.error.issues);
  return {
    rules: valid(SiteRuleSchema, rules, 'site rule'),
    switches: switches.filter(isSwitchId),
    overrides: valid(OverrideSchema, overrides, 'override'),
    session: parsedSession?.success ? parsedSession.data : null,
    nonce,
  };
}

async function recordChange(subject: string, enabled: boolean, at: number): Promise<void> {
  const changes = await changesItem.getValue();
  await changesItem.setValue([...changes, { subject, enabled, at }].slice(-MAX_CHANGES));
}

const ruleSubject = (rule: SiteRule) => `site:${rule.domain}:${rule.kind}`;

/** Adds or replaces a rule (by id); throws a ZodError for an invalid one. */
export async function saveRule(input: SiteRule, now = Date.now()): Promise<void> {
  const rule = SiteRuleSchema.parse(input);
  const rules = await rulesItem.getValue();
  const previous = rules.find((r) => r.id === rule.id);
  await rulesItem.setValue(SiteRulesSchema.parse([...rules.filter((r) => r.id !== rule.id), rule]));
  const before = previous?.enabled ? ruleSubject(previous) : null;
  const after = rule.enabled ? ruleSubject(rule) : null;
  if (before === after) return;
  if (before !== null) await recordChange(before, false, now);
  if (after !== null) await recordChange(after, true, now);
}

export async function removeRule(id: string, now = Date.now()): Promise<void> {
  const rules = await rulesItem.getValue();
  const rule = rules.find((r) => r.id === id);
  if (!rule) return;
  await rulesItem.setValue(rules.filter((r) => r.id !== id));
  if (rule.enabled) await recordChange(ruleSubject(rule), false, now);
}

/** Turns a hide switch or feature block on or off. */
export async function setSwitch(id: SwitchId, on: boolean, now = Date.now()): Promise<void> {
  const switches = await switchesItem.getValue();
  if (switches.includes(id) === on) return;
  await switchesItem.setValue(on ? [...switches, id] : switches.filter((s) => s !== id));
  await recordChange(id, on, now);
}

/**
 * Replaces the rules, switches and focus list at once, as a config from the Mac app does: one
 * write per store, and the turned on and off records the single edits would have made.
 */
export async function replaceFocusConfig(
  target: {
    rules: readonly SiteRule[];
    switches: readonly SwitchId[];
    focusList: readonly string[];
  },
  now = Date.now(),
): Promise<void> {
  const rules = SiteRulesSchema.parse(target.rules);
  const focusList = [...new Set(z.array(RuleDomainSchema).parse(target.focusList))];
  const [oldRules, oldSwitches, changes] = await Promise.all([
    rulesItem.getValue(),
    switchesItem.getValue(),
    changesItem.getValue(),
  ]);
  const on = (list: readonly SiteRule[]) =>
    new Set(list.filter((rule) => rule.enabled).map(ruleSubject));
  const diff = (before: Set<string>, after: Set<string>) => [
    ...[...before]
      .filter((s) => !after.has(s))
      .map((subject) => ({ subject, enabled: false, at: now })),
    ...[...after]
      .filter((s) => !before.has(s))
      .map((subject) => ({ subject, enabled: true, at: now })),
  ];
  const recorded = [
    ...diff(on(oldRules), on(rules)),
    ...diff(new Set(oldSwitches), new Set(target.switches)),
  ];
  await Promise.all([
    rulesItem.setValue(rules),
    switchesItem.setValue([...target.switches]),
    focusListItem.setValue(focusList),
    ...(recorded.length > 0
      ? [changesItem.setValue([...changes, ...recorded].slice(-MAX_CHANGES))]
      : []),
  ]);
}

export async function setFocusList(domains: readonly string[]): Promise<void> {
  await focusListItem.setValue([...new Set(z.array(RuleDomainSchema).parse(domains))]);
}

/** Starts a focus session on the user's focus list, replacing any running one. */
export async function startFocusSession(
  minutes: FocusSessionMinutes,
  now = Date.now(),
): Promise<FocusSession> {
  const session = FocusSessionSchema.parse({
    startedAt: now,
    endsAt: now + minutes * 60_000,
    domains: await focusListItem.getValue(),
  });
  await sessionItem.setValue(session);
  return session;
}

export async function stopFocusSession(): Promise<void> {
  await sessionItem.setValue(null);
}

/**
 * Records "Open for 5 minutes" for a domain or a feature block and counts it for today. Only
 * the domain or feature id is kept, never the URL.
 */
export async function recordOverride(
  target: { domain: string } | { feature: FeatureBlock },
  now: number,
  timeZone: string,
): Promise<Override> {
  const override = OverrideSchema.parse(
    'feature' in target
      ? {
          domain: target.feature.domain,
          feature: target.feature.id,
          until: now + OVERRIDE_MS,
          at: now,
        }
      : { domain: target.domain, until: now + OVERRIDE_MS, at: now },
  );
  const today = dayKey(now, timeZone);
  const oldest = addDays(today, -OVERRIDE_COUNT_DAYS);
  const [overrides, counts] = await Promise.all([
    overridesItem.getValue(),
    overrideCountsItem.getValue(),
  ]);
  const kept = Object.entries(counts).filter(
    ([day]) => DayKeySchema.safeParse(day).success && day > oldest,
  );
  await Promise.all([
    overridesItem.setValue([...overrides.filter((o) => o.until > now), override]),
    overrideCountsItem.setValue({ ...Object.fromEntries(kept), [today]: (counts[today] ?? 0) + 1 }),
  ]);
  return override;
}

export async function overridesToday(now: number, timeZone: string): Promise<number> {
  return (await overrideCountsItem.getValue())[dayKey(now, timeZone)] ?? 0;
}

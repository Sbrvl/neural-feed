import { storage } from '@wxt-dev/storage';
import { z } from 'zod';
import {
  loadTrackingSettings,
  saveTrackingSettings,
  trackingSettings,
  TrackingSettingsSchema,
} from '../background/scopes';
import { SWITCHES, type SwitchId } from '../focus/hide';
import { MAX_SITE_RULES, RuleDomainSchema, SiteRuleSchema, type SiteRule } from '../focus/rules';
import { focusListItem, replaceFocusConfig, rulesItem, switchesItem } from '../focus/store';
import { NudgeSettingsSchema } from '../nudges/schema';
import { loadNudgeSettings, nudgeSettingsItem, setReports } from '../nudges/store';
import type { Connection } from './connection';
import type { ConfigMessage, WireConfig } from './messages';

/**
 * The settings the Mac app and the extension share. The tracking scope and platforms stay per
 * browser, because they follow that browser's permissions.
 */
export const SharedSettingsSchema = TrackingSettingsSchema.pick({
  bedtimeMinute: true,
  excludedDomains: true,
  excludedSensitive: true,
  pausedUntil: true,
}).extend({
  focusList: z.array(RuleDomainSchema).max(500),
  // The Sunday readout and the evening wrap-up, so the Mac app's Notifications pane edits them.
  weeklyReadout: NudgeSettingsSchema.shape.weeklyReadout,
  wrapUpAt: NudgeSettingsSchema.shape.wrapUpAt,
});
export type SharedSettings = z.infer<typeof SharedSettingsSchema>;

/** What the Mac app and the extension keep in step: site rules, switches and shared settings. */
export interface BrowserConfig {
  settings: SharedSettings;
  /** Sorted by id. */
  siteRules: SiteRule[];
  /** Every hide switch and feature block, on or off. */
  featureBlocks: Record<SwitchId, boolean>;
}

/**
 * The last revision both sides agreed on, the config at it (canonical JSON), and the app store
 * that revision belongs to.
 */
export const configSyncItem = storage.defineItem<{
  revision: number;
  synced: string;
  storeId: string;
}>('local:desktopConfigSync', { fallback: { revision: 0, synced: '', storeId: '' } });

/**
 * What a sync could not keep, for a "Changed on your Mac" notice: the rules (by id), switches
 * and settings edited on both sides, where the app's copy was kept.
 */
export const configConflictItem = storage.defineItem<{ at: number; subjects: string[] } | null>(
  'local:desktopConfigConflict',
  { fallback: null },
);

/** The stored items a config is made of; a change to any of them is sent to the app. */
export const CONFIG_ITEMS = [
  rulesItem,
  switchesItem,
  focusListItem,
  trackingSettings,
  nudgeSettingsItem,
] as const;

/** JSON with object keys sorted, so equal configs give equal text whatever their key order. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : inner,
  );
}

const byId = (a: SiteRule, b: SiteRule) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function validRules(values: readonly unknown[], from: string): SiteRule[] {
  const rules = values.flatMap((value) => {
    const parsed = SiteRuleSchema.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
  if (rules.length < values.length)
    console.warn(`NeuralFeed ignored ${values.length - rules.length} invalid site rules ${from}`);
  return rules.sort(byId);
}

export async function readLocalConfig(): Promise<BrowserConfig> {
  const [tracking, rules, switches, focusList, nudges] = await Promise.all([
    loadTrackingSettings(),
    rulesItem.getValue(),
    switchesItem.getValue(),
    focusListItem.getValue(),
    loadNudgeSettings(),
  ]);
  return {
    settings: {
      bedtimeMinute: tracking.bedtimeMinute,
      excludedDomains: tracking.excludedDomains,
      excludedSensitive: tracking.excludedSensitive,
      pausedUntil: tracking.pausedUntil,
      focusList,
      weeklyReadout: nudges.weeklyReadout,
      wrapUpAt: nudges.wrapUpAt,
    },
    siteRules: validRules(rules, 'in storage').slice(0, MAX_SITE_RULES),
    featureBlocks: Object.fromEntries(
      SWITCHES.map(({ id }) => [id, switches.includes(id)]),
    ) as Record<SwitchId, boolean>,
  };
}

/**
 * The config the app sent, as the extension can apply it: invalid rules are dropped, unknown
 * switches ignored, and settings the app left out or got wrong keep their local values.
 */
export function fromWire(wire: WireConfig, local: BrowserConfig): BrowserConfig {
  const settings = SharedSettingsSchema.partial().safeParse(wire.settings);
  if (!settings.success)
    console.warn(
      'NeuralFeed kept its settings: the Mac app sent invalid ones',
      settings.error.issues,
    );
  return {
    settings: { ...local.settings, ...(settings.success ? settings.data : {}) },
    siteRules: validRules(wire.siteRules, 'from the Mac app'),
    featureBlocks: Object.fromEntries(
      SWITCHES.map(({ id }) => [id, wire.featureBlocks[id] === true]),
    ) as Record<SwitchId, boolean>,
  };
}

/**
 * Three-way merge of one part of a config. With `keepLocal`, a key changed only here keeps the
 * local value; every other key takes the app's. Local edits that lost are listed in `lost`.
 */
function mergePart<T>(
  base: Readonly<Record<string, T>>,
  local: Readonly<Record<string, T>>,
  remote: Readonly<Record<string, T>>,
  keepLocal: boolean,
  lost: string[],
): Record<string, T> {
  const merged: Record<string, T> = {};
  for (const key of new Set([
    ...Object.keys(base),
    ...Object.keys(local),
    ...Object.keys(remote),
  ])) {
    const [b, l, r] = [base[key], local[key], remote[key]].map((value) => canonical(value));
    const value = keepLocal && l !== b && r === b ? local[key] : remote[key];
    if (l !== b && canonical(value) !== l) lost.push(key);
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

const rulesById = (rules: readonly SiteRule[]) =>
  Object.fromEntries(rules.map((rule) => [rule.id, rule]));

/**
 * Merges local edits into the app's config, both made on `base`. With `keepLocal` (a tie), each
 * rule (by id), switch and setting changed only locally keeps the local value; otherwise the
 * app's copy wins whole. Local edits that did not survive are listed in `conflicts`.
 */
export function mergeConfigs(
  base: BrowserConfig,
  local: BrowserConfig,
  remote: BrowserConfig,
  keepLocal: boolean,
): { merged: BrowserConfig; conflicts: string[] } {
  const conflicts: string[] = [];
  const merged: BrowserConfig = {
    // Every setting is in all three, so the merge has them all.
    settings: mergePart(
      base.settings,
      local.settings,
      remote.settings,
      keepLocal,
      conflicts,
    ) as SharedSettings,
    siteRules: Object.values(
      mergePart(
        rulesById(base.siteRules),
        rulesById(local.siteRules),
        rulesById(remote.siteRules),
        keepLocal,
        conflicts,
      ),
    ).sort(byId),
    featureBlocks: mergePart(
      base.featureBlocks,
      local.featureBlocks,
      remote.featureBlocks,
      keepLocal,
      conflicts,
    ),
  };
  return { merged, conflicts };
}

/**
 * Writes a config with one write per store, through the focus store so effect reporting records
 * rule and switch changes as if the user made them here.
 */
export async function applyConfig(target: BrowserConfig, now: number): Promise<void> {
  const { focusList, weeklyReadout, wrapUpAt, ...shared } = target.settings;
  await replaceFocusConfig(
    {
      rules: target.siteRules,
      switches: SWITCHES.filter(({ id }) => target.featureBlocks[id]).map(({ id }) => id),
      focusList,
    },
    now,
  );
  await saveTrackingSettings(shared);
  await setReports({ weeklyReadout, wrapUpAt });
}

/**
 * Keeps the extension's config and the app's in step, last writer wins by revision. The app
 * holds the revision: a local edit goes out as the agreed revision plus one, and the app keeps
 * it only if that is higher than its own. A tie (both sides edited the agreed revision) keeps
 * both: the app's copy is applied with the local edits that touch other rules, switches and
 * settings on top, and sent back as the next revision; edits to the same rule take the app's
 * and are noted in configConflictItem. An app copy two or more revisions ahead wins outright.
 */
export function createConfigSync(now: () => number) {
  let queue: Promise<unknown> = Promise.resolve();
  /** The app's revision on this connection, once it has said; until then nothing is sent. */
  let appRevision: number | null = null;
  /** The last edit sent, so its own answer is not mistaken for a change made in the app. */
  let sent: { revision: number; config: string } | null = null;
  /** Bumped by a wipe; answers to config requests from before it are stale and dropped. */
  let epoch = 0;
  let askedIn = -1;
  /** The app takes the report settings (its hello lists `reports`); an older one refuses them. */
  let reports = false;

  const serial = (run: () => Promise<void>): Promise<void> => {
    const next = queue.then(run);
    queue = next.catch((error: unknown) => {
      console.error('NeuralFeed could not sync its rules with the Mac app', error);
    });
    return next;
  };

  async function pushIfChanged(connection: Connection): Promise<void> {
    if (appRevision === null || !connection.open) return;
    const state = await configSyncItem.getValue();
    const local = await readLocalConfig();
    const text = canonical(local);
    if (text === state.synced && appRevision >= state.revision) return;
    const revision = Math.max(state.revision, appRevision) + 1;
    sent = { revision, config: text };
    const { weeklyReadout, wrapUpAt, ...older } = local.settings;
    const settings = reports ? { ...older, weeklyReadout, wrapUpAt } : older;
    // The answer comes back through received(), like a push.
    await connection.request({ type: 'putConfig', revision, ...local, settings });
  }

  return {
    /**
     * A new connection, with the features its hello listed: the app's revision is unknown until
     * it answers `config`.
     */
    connected(features: readonly string[]): void {
      reports = features.includes('reports');
      appRevision = null;
      sent = null;
      askedIn = -1;
    },

    /** Asks for the app's config once per connection; after that, sends local edits. */
    async check(connection: Connection): Promise<void> {
      if (appRevision !== null) return serial(() => pushIfChanged(connection));
      const { revision, storeId } = await configSyncItem.getValue();
      askedIn = epoch;
      await connection.request({
        type: 'config',
        ...(revision > 0 && { sinceRevision: revision, storeId }),
      });
    },

    /**
     * Asks the app to delete what this browser sent and the shared config, after any sync in
     * flight. Both sides start again from revision 0, the app in a new store; nothing goes out until the next check().
     */
    wipe(connection: Connection): Promise<void> {
      return serial(async () => {
        await connection.request({ type: 'wipe' });
        epoch++;
        appRevision = null;
        sent = null;
        await configSyncItem.setValue({ revision: 0, synced: '', storeId: '' });
      });
    },

    /** Settles once the configs received so far are applied and answered. */
    idle(): Promise<void> {
      return queue.then(() => undefined);
    },

    /** Whether the local config differs from the one last agreed with the app. */
    async dirty(): Promise<boolean> {
      const { synced } = await configSyncItem.getValue();
      return canonical(await readLocalConfig()) !== synced;
    },

    /** A config or unchanged message from the app, answer or push. */
    received(message: ConfigMessage, connection: Connection): Promise<void> {
      return serial(async () => {
        if (askedIn !== epoch) return;
        // Nothing goes out until this config is in place: a half-applied one is no local edit.
        appRevision = null;
        let state = await configSyncItem.getValue();
        if (state.storeId !== message.storeId) {
          // Another app store (reset or reinstalled): its revisions start again, and the app
          // wins. Its config is adopted below; an empty one gets this extension's.
          state = { revision: 0, synced: '', storeId: message.storeId };
          await configSyncItem.setValue(state);
        }
        if (message.type === 'config' && message.revision >= state.revision) {
          const local = await readLocalConfig();
          const remote = fromWire(message, local);
          const text = canonical(remote);
          const ours = sent?.revision === message.revision && sent.config === text;
          const localText = canonical(local);
          // The agreed config again is no news: local edits on it are still to send.
          const known = message.revision === state.revision && text === state.synced;
          // Our own edit coming back is already here, and a later one may be too.
          if (!ours && !known && text !== localText) {
            const edited = state.synced !== '' && localText !== state.synced;
            const base = edited ? (JSON.parse(state.synced) as BrowserConfig) : remote;
            const tie = message.revision === state.revision + 1;
            const { merged, conflicts } = mergeConfigs(base, local, remote, edited && tie);
            await applyConfig(merged, now());
            if (edited && conflicts.length > 0)
              await configConflictItem.setValue({ at: now(), subjects: conflicts });
          }
          // Recorded only once applied, so a worker stopped halfway applies it again next time.
          await configSyncItem.setValue({
            revision: message.revision,
            synced: text,
            storeId: message.storeId,
          });
        }
        appRevision = message.revision;
        await pushIfChanged(connection);
      });
    },
  };
}

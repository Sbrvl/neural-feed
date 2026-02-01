import { storage } from '@wxt-dev/storage';
import { z } from 'zod';
import {
  loadTrackingSettings,
  trackingSettings,
  TrackingSettingsSchema,
} from '../background/scopes';
import { SWITCHES, type SwitchId } from '../focus/hide';
import { MAX_SITE_RULES, RuleDomainSchema, SiteRuleSchema, type SiteRule } from '../focus/rules';
import { focusListItem, replaceFocusConfig, rulesItem, switchesItem } from '../focus/store';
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
}).extend({ focusList: z.array(RuleDomainSchema).max(500) });
export type SharedSettings = z.infer<typeof SharedSettingsSchema>;

/** What the Mac app and the extension keep in step: site rules, switches and shared settings. */
export interface BrowserConfig {
  settings: SharedSettings;
  /** Sorted by id. */
  siteRules: SiteRule[];
  /** Every hide switch and feature block, on or off. */
  featureBlocks: Record<SwitchId, boolean>;
}

/** The last revision both sides agreed on, and the config at it (canonical JSON). */
export const configSyncItem = storage.defineItem<{ revision: number; synced: string }>(
  'local:desktopConfigSync',
  { fallback: { revision: 0, synced: '' } },
);

/** The stored items a config is made of; a change to any of them is sent to the app. */
export const CONFIG_ITEMS = [rulesItem, switchesItem, focusListItem, trackingSettings] as const;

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
  const [tracking, rules, switches, focusList] = await Promise.all([
    loadTrackingSettings(),
    rulesItem.getValue(),
    switchesItem.getValue(),
    focusListItem.getValue(),
  ]);
  return {
    settings: {
      bedtimeMinute: tracking.bedtimeMinute,
      excludedDomains: tracking.excludedDomains,
      excludedSensitive: tracking.excludedSensitive,
      pausedUntil: tracking.pausedUntil,
      focusList,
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
 * Writes a config with one write per store, through the focus store so effect reporting records
 * rule and switch changes as if the user made them here.
 */
export async function applyConfig(target: BrowserConfig, now: number): Promise<void> {
  const { focusList, ...shared } = target.settings;
  await replaceFocusConfig(
    {
      rules: target.siteRules,
      switches: SWITCHES.filter(({ id }) => target.featureBlocks[id]).map(({ id }) => id),
      focusList,
    },
    now,
  );
  await trackingSettings.setValue({ ...(await loadTrackingSettings()), ...shared });
}

/**
 * Keeps the extension's config and the app's in step, last writer wins by revision. The app
 * holds the revision: a local edit goes out as the agreed revision plus one, and the app keeps
 * it only if that is higher than its own, so an app edit made meanwhile wins a tie. Whatever
 * the app answers or pushes with a revision at least the agreed one is applied here.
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
    // The answer comes back through received(), like a push.
    await connection.request({ type: 'putConfig', revision, ...local });
  }

  return {
    /** A new connection: the app's revision is unknown until it answers `config`. */
    connected(): void {
      appRevision = null;
      sent = null;
      askedIn = -1;
    },

    /** Asks for the app's config once per connection; after that, sends local edits. */
    async check(connection: Connection): Promise<void> {
      if (appRevision !== null) return serial(() => pushIfChanged(connection));
      const { revision } = await configSyncItem.getValue();
      askedIn = epoch;
      await connection.request({
        type: 'config',
        ...(revision > 0 && { sinceRevision: revision }),
      });
    },

    /**
     * Asks the app to delete what this browser sent and the shared config, after any sync in
     * flight. Both sides start again from revision 0; nothing goes out until the next check().
     */
    wipe(connection: Connection): Promise<void> {
      return serial(async () => {
        await connection.request({ type: 'wipe' });
        epoch++;
        appRevision = null;
        sent = null;
        await configSyncItem.setValue({ revision: 0, synced: '' });
      });
    },

    /** Sends local edits, if any; called when a config item changes. */
    changed(connection: Connection): Promise<void> {
      return serial(() => pushIfChanged(connection));
    },

    /** A config or unchanged message from the app, answer or push. */
    received(message: ConfigMessage, connection: Connection): Promise<void> {
      return serial(async () => {
        if (askedIn !== epoch) return;
        // Nothing goes out until this config is in place: a half-applied one is no local edit.
        appRevision = null;
        const state = await configSyncItem.getValue();
        if (message.type === 'config' && message.revision >= state.revision) {
          const local = await readLocalConfig();
          const remote = fromWire(message, local);
          const text = canonical(remote);
          const ours = sent?.revision === message.revision && sent.config === text;
          // Our own edit coming back is already here, and a later one may be too.
          if (!ours && text !== canonical(local)) await applyConfig(remote, now());
          // Recorded only once applied, so a worker stopped halfway applies it again next time.
          await configSyncItem.setValue({ revision: message.revision, synced: text });
        }
        appRevision = message.revision;
        await pushIfChanged(connection);
      });
    },
  };
}

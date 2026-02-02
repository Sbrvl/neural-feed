import { storage } from '@wxt-dev/storage';
import type { DayKey } from '@neuralfeed/core/time';
import type { SwitchId } from './hide';
import type { FocusSession, Override, SiteRule } from './rules';

/**
 * The focus tools' stored values, without zod, so pages that only show them stay light. Writes
 * go through store.ts, which checks each value against its schema first.
 */

/**
 * When a rule or switch was turned on or off, so the readout can compare the two weeks before
 * with the two weeks after. Subjects are `site:<domain>:<kind>` or a switch id.
 */
export interface FocusChange {
  subject: string;
  enabled: boolean;
  at: number;
}

export const FOCUS_SESSION_MINUTES = [25, 50, 90] as const;
export type FocusSessionMinutes = (typeof FOCUS_SESSION_MINUTES)[number];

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

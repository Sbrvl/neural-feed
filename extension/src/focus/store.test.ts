import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { openDatabase } from '../storage/db';
import { BLOCK_PAGE, blockPagePath, pageNonce, parseBlockPage } from './block-page';
import { desiredRules } from './dnr';
import { findFeature } from './hide';
import type { SiteRule } from './rules';
import {
  OVERRIDE_MS,
  changesItem,
  focusListItem,
  loadFocusState,
  overrideCountsItem,
  overridesItem,
  overridesToday,
  recordOverride,
  removeRule,
  replaceFocusConfig,
  rulesItem,
  saveRule,
  setFocusList,
  setSwitch,
  startFocusSession,
} from './store';
import { visitsUsage } from './usage';

const PARIS = 'Europe/Paris';
const NOW = Date.parse('2026-12-21T10:00:00+01:00');
const reels = findFeature('feature.instagram.reels');
if (!reels) throw new Error('The Reels feature block is missing');

const block: SiteRule = {
  id: 'r1',
  domain: 'reddit.com',
  kind: 'block',
  enabled: true,
  createdAt: NOW,
};

beforeEach(() => {
  fakeBrowser.reset();
});

describe('effect reporting', () => {
  it('records when rules and switches are turned on and off', async () => {
    await saveRule(block, NOW);
    await saveRule({ ...block, createdAt: NOW }, NOW + 1); // unchanged: nothing recorded
    await saveRule({ ...block, enabled: false }, NOW + 2);
    await saveRule({ ...block, kind: 'limit', dailyMinutes: 20 }, NOW + 3);
    await removeRule('r1', NOW + 4);
    await setSwitch('hide.youtube', true, NOW + 5);
    await setSwitch('hide.youtube', true, NOW + 6);
    await setSwitch('feature.instagram.reels', true, NOW + 7);
    expect(await changesItem.getValue()).toEqual([
      { subject: 'site:reddit.com:block', enabled: true, at: NOW },
      { subject: 'site:reddit.com:block', enabled: false, at: NOW + 2 },
      { subject: 'site:reddit.com:limit', enabled: true, at: NOW + 3 },
      { subject: 'site:reddit.com:limit', enabled: false, at: NOW + 4 },
      { subject: 'hide.youtube', enabled: true, at: NOW + 5 },
      { subject: 'feature.instagram.reels', enabled: true, at: NOW + 7 },
    ]);
  });

  it('refuses an invalid rule without storing it', async () => {
    await expect(saveRule({ ...block, domain: 'old.reddit.com' }, NOW)).rejects.toThrow();
    expect(await rulesItem.getValue()).toEqual([]);
  });
});

describe('replaceFocusConfig', () => {
  it('writes each store once and records what turned on and off', async () => {
    await saveRule(
      { id: 'a', domain: 'reddit.com', kind: 'block', enabled: true, createdAt: 0 },
      1,
    );
    await setSwitch('hide.youtube', true, 1);
    const writes = vi.spyOn(rulesItem, 'setValue');
    await replaceFocusConfig(
      {
        rules: [{ id: 'b', domain: 'x.com', kind: 'block', enabled: true, createdAt: 0 }],
        switches: ['feature.youtube.shorts'],
        focusList: ['x.com', 'x.com'],
      },
      5,
    );
    expect(writes).toHaveBeenCalledTimes(1);
    expect(await focusListItem.getValue()).toEqual(['x.com']);
    expect((await changesItem.getValue()).filter((c) => c.at === 5)).toEqual([
      { subject: 'site:reddit.com:block', enabled: false, at: 5 },
      { subject: 'site:x.com:block', enabled: true, at: 5 },
      { subject: 'hide.youtube', enabled: false, at: 5 },
      { subject: 'feature.youtube.shorts', enabled: true, at: 5 },
    ]);
  });
});

describe('limits', () => {
  it('keeps at most 500 site rules', async () => {
    const rule = (i: number): SiteRule => ({
      id: `r${i}`,
      domain: 'example.com',
      kind: 'block',
      enabled: false,
      createdAt: 0,
    });
    await rulesItem.setValue(Array.from({ length: 500 }, (_, i) => rule(i)));
    await expect(saveRule(rule(500))).rejects.toThrow();
    await saveRule({ ...rule(0), enabled: true });
    expect(await rulesItem.getValue()).toHaveLength(500);
  });
});

describe('overrides', () => {
  it('lasts five minutes, counts per day and drops expired overrides', async () => {
    await recordOverride({ domain: 'reddit.com' }, NOW, PARIS);
    await recordOverride({ feature: reels }, NOW + OVERRIDE_MS, PARIS);
    expect(await overridesItem.getValue()).toEqual([
      {
        domain: 'instagram.com',
        feature: reels.id,
        at: NOW + OVERRIDE_MS,
        until: NOW + 2 * OVERRIDE_MS,
      },
    ]);
    expect(await overridesToday(NOW, PARIS)).toBe(2);
    expect(await overridesToday(NOW + 86_400_000, PARIS)).toBe(0);
  });

  it('forgets counts older than sixty days', async () => {
    await overrideCountsItem.setValue({ '2026-09-01': 3, '2026-12-01': 1 });
    await recordOverride({ domain: 'reddit.com' }, NOW, PARIS);
    expect(await overrideCountsItem.getValue()).toEqual({ '2026-12-01': 1, '2026-12-21': 1 });
  });
});

describe('focus sessions', () => {
  it('blocks the focus list for the chosen length', async () => {
    await setFocusList(['reddit.com', 'youtube.com', 'reddit.com']);
    const session = await startFocusSession(25, NOW);
    expect(session).toEqual({
      startedAt: NOW,
      endsAt: NOW + 25 * 60_000,
      domains: ['reddit.com', 'youtube.com'],
    });
    expect((await loadFocusState()).session).toEqual(session);
    await expect(setFocusList(['https://reddit.com/r/all'])).rejects.toThrow();
  });
});

describe('loadFocusState', () => {
  it('ignores invalid stored entries and reports them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await rulesItem.setValue([block, { ...block, id: 'bad', kind: 'limit' }]);
    await fakeBrowser.storage.local.set({ focusSwitches: ['hide.youtube', 'hide.myspace'] });
    const state = await loadFocusState();
    expect(state.rules).toEqual([block]);
    expect(state.switches).toEqual(['hide.youtube']);
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('block page query', () => {
  it('carries the redirect nonce beside the target', () => {
    const path = blockPagePath(
      { type: 'site', domain: 'reddit.com', reason: { kind: 'block' } },
      'abc',
    );
    const search = path.slice(BLOCK_PAGE.length);
    expect(pageNonce(search)).toBe('abc');
    expect(parseBlockPage(search)).toEqual({
      type: 'site',
      domain: 'reddit.com',
      reason: { kind: 'block' },
    });
    expect(pageNonce('?d=reddit.com&r=block')).toBeNull();
  });

  it.each([
    { type: 'site', domain: 'reddit.com', reason: { kind: 'block' } },
    { type: 'site', domain: 'reddit.com', reason: { kind: 'schedule', until: '12:00' } },
    { type: 'site', domain: 'youtube.com', reason: { kind: 'limit', dailyMinutes: 20 } },
    { type: 'site', domain: 'x.com', reason: { kind: 'focus', until: NOW } },
    { type: 'feature', feature: reels },
  ] as const)('round-trips $type $reason.kind', (target) => {
    const path = blockPagePath(target);
    expect(path.startsWith(`${BLOCK_PAGE}?`)).toBe(true);
    expect(parseBlockPage(path.slice(BLOCK_PAGE.length))).toEqual(target);
  });

  it.each([
    '',
    '?d=reddit.com',
    '?d=https://reddit.com/r/all&r=block',
    '?d=reddit.com&r=limit&m=0',
    '?d=reddit.com&r=limit&m=1441',
    '?d=reddit.com&r=limit&m=2.5',
    '?d=reddit.com&r=focus&u=0',
    '?d=reddit.com&r=focus&u=soon',
    '?d=reddit.com&r=schedule&u=9am',
    '?d=reddit.com&r=other',
    '?d=Reddit.com&r=block',
    '?f=feature.myspace.top',
  ])('names nothing for %s', (search) => {
    expect(parseBlockPage(search)).toBeNull();
  });
});

describe('privacy', () => {
  it('stores and redirects with domains and rule ids only, never a URL or path', async () => {
    await saveRule(block, NOW);
    await saveRule(
      {
        id: 'r2',
        domain: 'youtube.com',
        kind: 'limit',
        dailyMinutes: 20,
        enabled: true,
        createdAt: NOW,
      },
      NOW,
    );
    await setSwitch('feature.instagram.reels', true, NOW);
    await setFocusList(['x.com']);
    await startFocusSession(50, NOW);
    await recordOverride({ domain: 'reddit.com' }, NOW, PARIS);
    await recordOverride({ feature: reels }, NOW, PARIS);
    const stored = JSON.stringify(await fakeBrowser.storage.local.get(null));
    expect(stored).not.toMatch(/:\/\/|\/(?:r|reels|watch|shorts)\b/);
    const rules = desiredRules(await loadFocusState(), NOW, PARIS, new Map([['youtube.com', 25]]));
    const paths = rules.flatMap((r) => r.action.redirect?.extensionPath ?? []);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) expect(path).toMatch(/^\/blocked\.html\?[\w=&.%-]+$/);
    expect(paths.join()).not.toMatch(/http|%2F/);
  });
});

describe('visitsUsage', () => {
  it("sums today's attended minutes on a domain from stored visits", async () => {
    const db = await openDatabase('focus-usage');
    const minute = 60_000;
    const visit = (id: string, domain: string, day: string, start: number, minutes: number) => ({
      id,
      domain,
      category: 'social' as const,
      day: day as `${number}-${number}-${number}`,
      startedAt: start,
      endedAt: start + minutes * minute,
      segments: [{ mode: 'scroll' as const, startedAt: start, endedAt: start + minutes * minute }],
      source: 'browser' as const,
    });
    await db.put('visits', visit('a', 'youtube.com', '2026-12-21', NOW - 30 * minute, 12));
    await db.put('visits', visit('b', 'youtube.com', '2026-12-21', NOW - 10 * minute, 8.5));
    await db.put('visits', visit('c', 'youtube.com', '2026-12-20', NOW - 86_400_000, 30));
    await db.put('visits', visit('d', 'reddit.com', '2026-12-21', NOW - 5 * minute, 5));
    expect(
      await visitsUsage(Promise.resolve(db)).attendedMinutesToday('youtube.com', NOW, PARIS),
    ).toBe(20);
    db.close();
  });
});

import { describe, expect, it, vi } from 'vitest';
import {
  FIRST_RULE_ID,
  applyDynamicRules,
  desiredRules,
  nextCheckAt,
  redirectFor,
  type DnrApi,
  type FocusState,
  type RuleSpec,
} from './dnr';
import type { SwitchId } from './hide';
import { SiteRuleSchema, type SiteRule } from './rules';

type Rule = chrome.declarativeNetRequest.Rule;

const PARIS = 'Europe/Paris';
const NOW = Date.parse('2026-12-21T10:00:00+01:00'); // a Monday

function fakeDnr(initial: Rule[] = []) {
  let rules = [...initial];
  const update = vi.fn((options: chrome.declarativeNetRequest.UpdateRuleOptions) => {
    const remove = new Set(options.removeRuleIds ?? []);
    const added = options.addRules ?? [];
    if (added.some((a) => rules.some((r) => r.id === a.id && !remove.has(r.id))))
      return Promise.reject(new Error('Duplicate rule id'));
    rules = [...rules.filter((r) => !remove.has(r.id)), ...added];
    return Promise.resolve();
  });
  const api = {
    getDynamicRules: () => Promise.resolve(rules.map((r) => structuredClone(r))),
    updateDynamicRules: update,
  } as unknown as DnrApi;
  return { api, update, rules: () => rules };
}

const site = (partial: Partial<SiteRule> & Pick<SiteRule, 'kind' | 'domain'>): SiteRule =>
  SiteRuleSchema.parse({ id: partial.domain, enabled: true, createdAt: 0, ...partial });

const state = (partial: Partial<FocusState> = {}): FocusState => ({
  rules: [],
  switches: [],
  overrides: [],
  session: null,
  ...partial,
});

describe('desiredRules', () => {
  it('redirects blocked domains to the block page with the reason, never a URL', () => {
    const rules = desiredRules(
      state({
        rules: [
          site({ kind: 'block', domain: 'reddit.com' }),
          site({
            kind: 'schedule',
            domain: 'x.com',
            schedule: { days: [1], start: '09:00', end: '12:00' },
          }),
          site({ kind: 'limit', domain: 'youtube.com', dailyMinutes: 20 }),
          site({ kind: 'limit', domain: 'tiktok.com', dailyMinutes: 20 }),
        ],
      }),
      NOW,
      PARIS,
      new Map([
        ['youtube.com', 20],
        ['tiktok.com', 3],
      ]),
    );
    expect(
      rules.map((r) => [r.condition.requestDomains, r.action.redirect?.extensionPath]),
    ).toEqual([
      [['reddit.com'], '/blocked.html?d=reddit.com&r=block'],
      [['x.com'], '/blocked.html?d=x.com&r=schedule&u=12%3A00'],
      [['youtube.com'], '/blocked.html?d=youtube.com&r=limit&m=20'],
    ]);
    expect(rules.every((r) => r.condition.resourceTypes?.join() === 'main_frame')).toBe(true);
  });

  it('adds feature and hide redirects, and an allow rule while an override lasts', () => {
    const rules = desiredRules(
      state({
        switches: ['feature.instagram.reels', 'hide.tiktok', 'feature.youtube.comments'],
        overrides: [
          {
            domain: 'instagram.com',
            feature: 'feature.instagram.reels',
            at: NOW - 1,
            until: NOW + 1,
          },
        ],
      }),
      NOW,
      PARIS,
      new Map(),
    );
    expect(rules).toEqual([
      expect.objectContaining({
        priority: 2,
        action: { type: 'redirect', redirect: { url: 'https://www.tiktok.com/following' } },
      }),
      expect.objectContaining({
        priority: 3,
        action: {
          type: 'redirect',
          redirect: { extensionPath: '/blocked.html?f=feature.instagram.reels' },
        },
      }),
      expect.objectContaining({ priority: 4, action: { type: 'allow' } }),
    ]);
    expect(rules[2]?.condition.regexFilter).toBe(rules[1]?.condition.regexFilter);
  });

  it('drops expired overrides and finished focus sessions', () => {
    const after = desiredRules(
      state({
        session: { startedAt: NOW - 10, endsAt: NOW, domains: ['reddit.com'] },
        overrides: [{ domain: 'reddit.com', at: NOW - 10, until: NOW }],
      }),
      NOW,
      PARIS,
      new Map(),
    );
    expect(after).toEqual([]);
  });
});

/** Which rule wins for a top-level navigation, as Chrome decides it: priority, then allow first. */
function outcome(rules: RuleSpec[], url: string): string {
  const host = new URL(url).hostname;
  const matching = rules.filter(({ condition }) =>
    condition.regexFilter !== undefined
      ? new RegExp(condition.regexFilter).test(url)
      : (condition.requestDomains ?? []).some((d) => host === d || host.endsWith(`.${d}`)),
  );
  const top = matching.sort(
    (a, b) =>
      (b.priority ?? 1) - (a.priority ?? 1) ||
      Number(b.action.type === 'allow') - Number(a.action.type === 'allow'),
  )[0];
  if (!top || top.action.type === 'allow') return 'open';
  return top.action.redirect?.extensionPath ?? top.action.redirect?.url ?? 'unknown';
}

describe('rule precedence', () => {
  const blockYoutube = site({ kind: 'block', domain: 'youtube.com' });
  const blockReddit = site({ kind: 'block', domain: 'reddit.com' });
  const resolve = (partial: Partial<FocusState>, url: string) =>
    outcome(desiredRules(state(partial), NOW, PARIS, new Map()), url);

  it('a site block beats the feature blocks on its domain', () => {
    expect(
      resolve(
        { rules: [blockYoutube], switches: ['feature.youtube.home'] },
        'https://www.youtube.com/',
      ),
    ).toBe('/blocked.html?d=youtube.com&r=block');
  });

  it('a feature override does not lift a site block', () => {
    const overrides = [
      { domain: 'youtube.com', feature: 'feature.youtube.shorts', at: NOW - 1, until: NOW + 1 },
    ];
    expect(
      resolve(
        { rules: [blockYoutube], switches: ['feature.youtube.shorts'], overrides },
        'https://www.youtube.com/shorts/a',
      ),
    ).toBe('/blocked.html?d=youtube.com&r=block');
    expect(
      resolve(
        { switches: ['feature.youtube.shorts'], overrides },
        'https://www.youtube.com/shorts/a',
      ),
    ).toBe('open');
  });

  it('a site override opens the site but keeps its feature blocks', () => {
    const partial = {
      rules: [blockReddit],
      switches: ['feature.reddit.all'] as SwitchId[],
      overrides: [{ domain: 'reddit.com', at: NOW - 1, until: NOW + 1 }],
    };
    expect(resolve(partial, 'https://www.reddit.com/r/programming/')).toBe('open');
    expect(resolve(partial, 'https://www.reddit.com/r/all/')).toBe(
      '/blocked.html?f=feature.reddit.all',
    );
    expect(resolve({ ...partial, overrides: [] }, 'https://www.reddit.com/r/programming/')).toBe(
      '/blocked.html?d=reddit.com&r=block',
    );
  });

  it('a feature block beats a hide redirect on the same page', () => {
    expect(
      resolve({ switches: ['hide.tiktok', 'feature.tiktok.foryou'] }, 'https://www.tiktok.com/'),
    ).toBe('/blocked.html?f=feature.tiktok.foryou');
    expect(resolve({ switches: ['hide.tiktok'] }, 'https://www.tiktok.com/foryou')).toBe(
      'https://www.tiktok.com/following',
    );
  });
});

describe('applyDynamicRules', () => {
  const wanted: RuleSpec[] = [
    {
      priority: 1,
      action: { type: 'allow' },
      condition: { requestDomains: ['a.com'], resourceTypes: ['main_frame'] },
    },
    {
      priority: 1,
      action: { type: 'allow' },
      condition: { requestDomains: ['b.com'], resourceTypes: ['main_frame'] },
    },
  ];
  const foreign: Rule = {
    id: 5,
    priority: 1,
    action: { type: 'allow' },
    condition: { requestDomains: ['z.com'] },
  };

  it('adds what is missing, then does nothing when applied again', async () => {
    const dnr = fakeDnr([foreign]);
    expect(await applyDynamicRules(dnr.api, wanted)).toEqual({ removed: 0, added: 2 });
    expect(await applyDynamicRules(dnr.api, wanted)).toEqual({ removed: 0, added: 0 });
    expect(dnr.update).toHaveBeenCalledTimes(1);
    expect(dnr.rules().map((r) => r.id)).toEqual([5, FIRST_RULE_ID, FIRST_RULE_ID + 1]);
  });

  it('replaces only the rule that changed and reuses free ids', async () => {
    const dnr = fakeDnr([foreign]);
    await applyDynamicRules(dnr.api, wanted);
    const changed = [wanted[0] as RuleSpec, { ...(wanted[1] as RuleSpec), priority: 2 }];
    expect(await applyDynamicRules(dnr.api, changed)).toEqual({ removed: 1, added: 1 });
    expect(dnr.update).toHaveBeenLastCalledWith({
      removeRuleIds: [FIRST_RULE_ID + 1],
      addRules: [{ ...changed[1], id: FIRST_RULE_ID + 1 }],
    });
    expect(await applyDynamicRules(dnr.api, [])).toEqual({ removed: 2, added: 0 });
    expect(dnr.rules()).toEqual([foreign]);
  });

  it('matches rules the browser returns with other key order and default fields', async () => {
    const dnr = fakeDnr([
      {
        id: FIRST_RULE_ID,
        condition: {
          resourceTypes: ['main_frame'],
          isUrlFilterCaseSensitive: false,
          requestDomains: ['a.com'],
        },
        action: { type: 'allow' },
        priority: 1,
      },
    ]);
    expect(await applyDynamicRules(dnr.api, [wanted[0] as RuleSpec])).toEqual({
      removed: 0,
      added: 0,
    });
  });
});

describe('nextCheckAt', () => {
  const limit = site({ kind: 'limit', domain: 'youtube.com', dailyMinutes: 20 });

  it('checks every minute when a limit is near its budget', () => {
    expect(nextCheckAt(state({ rules: [limit] }), NOW, PARIS, new Map([['youtube.com', 17]]))).toBe(
      NOW + 60_000,
    );
  });

  it('waits until a far limit could first come near', () => {
    expect(nextCheckAt(state({ rules: [limit] }), NOW, PARIS, new Map([['youtube.com', 5]]))).toBe(
      NOW + 10 * 60_000,
    );
  });

  it('wakes at the next feed day when a limit is spent, so it resets', () => {
    expect(nextCheckAt(state({ rules: [limit] }), NOW, PARIS, new Map([['youtube.com', 20]]))).toBe(
      Date.parse('2026-12-22T04:00:00+01:00'),
    );
  });

  it('wakes when an override expires or a session ends, and not at all with nothing to watch', () => {
    const overrides = [{ domain: 'reddit.com', at: NOW, until: NOW + 300_000 }];
    const session = { startedAt: NOW, endsAt: NOW + 25 * 60_000, domains: [] };
    expect(nextCheckAt(state({ overrides, session }), NOW, PARIS, new Map())).toBe(NOW + 300_000);
    expect(nextCheckAt(state(), NOW, PARIS, new Map())).toBeNull();
  });
});

describe('redirectFor', () => {
  const rules = (s: Partial<FocusState>) => desiredRules(state(s), NOW, PARIS, new Map());

  it('sends an in-page visit to a blocked feature to the block page', () => {
    const target = redirectFor(
      rules({ switches: ['feature.linkedin.feed'] }),
      'https://www.linkedin.com/',
    );
    expect(target).toMatch(/^\/blocked\.html\?/);
  });

  it('lets other pages of the site through', () => {
    expect(
      redirectFor(
        rules({ switches: ['feature.linkedin.feed'] }),
        'https://www.linkedin.com/messaging/',
      ),
    ).toBeNull();
  });

  it('blocks a whole site and its subdomains', () => {
    const blocked = rules({ rules: [site({ kind: 'block', domain: 'reddit.com' })] });
    expect(redirectFor(blocked, 'https://old.reddit.com/r/rust/')).toMatch(/^\/blocked\.html\?/);
    expect(redirectFor(blocked, 'https://notreddit.com/')).toBeNull();
  });

  it('honours an active override above the feature block', () => {
    const open = rules({
      switches: ['feature.linkedin.feed'],
      overrides: [
        {
          domain: 'linkedin.com',
          feature: 'feature.linkedin.feed',
          at: NOW - 1,
          until: NOW + 60_000,
        },
      ],
    });
    expect(redirectFor(open, 'https://www.linkedin.com/feed/')).toBeNull();
  });

  it('follows a hide redirect to its fixed page', () => {
    expect(redirectFor(rules({ switches: ['hide.tiktok'] }), 'https://www.tiktok.com/foryou')).toBe(
      'https://www.tiktok.com/following',
    );
  });

  it('matches without case, as DNR does', () => {
    expect(
      redirectFor(
        rules({ switches: ['feature.youtube.shorts'] }),
        'https://www.youtube.com/Shorts/x',
      ),
    ).not.toBeNull();
  });

  it('prefers allow over redirect at equal priority', () => {
    const spec = (type: 'allow' | 'redirect'): RuleSpec => ({
      priority: 3,
      action: type === 'allow' ? { type } : { type, redirect: { url: 'https://example.com/' } },
      condition: { regexFilter: '^https://a\\.test/', resourceTypes: ['main_frame'] },
    });
    expect(redirectFor([spec('redirect'), spec('allow')], 'https://a.test/x')).toBeNull();
  });

  it('ignores addresses it cannot parse', () => {
    expect(redirectFor(rules({ switches: ['feature.linkedin.feed'] }), 'not a url')).toBeNull();
  });
});

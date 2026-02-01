import type { Platform } from '@neuralfeed/core/domain';
import { PLATFORM_ORIGINS } from '@neuralfeed/core/constants';
import xHomeScript from './scripts/x-home.js?url&no-inline';

// URL patterns are RE2 for declarativeNetRequest: main-frame URLs without the fragment.
interface SwitchBase {
  platform: Platform;
  label: string;
  /** The registrable domain an override for this switch allows. */
  domain: string;
}

/** Hides one platform's algorithmic surfaces with CSS (spec section 15). LinkedIn has none (D25). */
export interface HideSwitch extends SwitchBase {
  id: `hide.${Exclude<Platform, 'linkedin'>}`;
  type: 'hide';
  /** Sends matching pages to another page on the same site. */
  redirect?: { regex: string; url: string };
}

/** Turns one platform feature off without blocking the site (D41). */
export interface FeatureBlock extends SwitchBase {
  id: `feature.${Platform}.${string}`;
  type: 'feature';
  /** Shown on the block page. */
  message: string;
  /** Opened after "Open for 5 minutes"; a fixed page, never the URL that was blocked. */
  home: string;
  /** Parts of the site the block leaves open, linked from the block page. */
  stillOpen: readonly { label: string; url: string }[];
  /** Pages sent to the block page; features that live inside other pages are hidden only. */
  urlRegex?: string;
}

export type FocusSwitch = HideSwitch | FeatureBlock;
export type SwitchId = FocusSwitch['id'];

// DNR sees the URL without its fragment; RE2 has no lookahead.
const QUERY = '(?:\\?.*)?$';

export const HIDE_SWITCHES: readonly HideSwitch[] = [
  {
    id: 'hide.youtube',
    type: 'hide',
    platform: 'youtube',
    domain: 'youtube.com',
    label: 'Home feed, Shorts, related videos and end screens',
  },
  {
    id: 'hide.instagram',
    type: 'hide',
    platform: 'instagram',
    domain: 'instagram.com',
    label: 'Reels and Explore links, suggested accounts',
  },
  {
    id: 'hide.tiktok',
    type: 'hide',
    platform: 'tiktok',
    domain: 'tiktok.com',
    label: 'For You (opens Following instead)',
    redirect: {
      regex: `^https://www\\.tiktok\\.com/(?:foryou)?${QUERY}`,
      url: 'https://www.tiktok.com/following',
    },
  },
  // X keeps no URL for the Following tab; with For you hidden, X reopens the tab last chosen.
  {
    id: 'hide.x',
    type: 'hide',
    platform: 'x',
    domain: 'x.com',
    label: 'For you tab, trends and who to follow',
  },
  {
    id: 'hide.reddit',
    type: 'hide',
    platform: 'reddit',
    domain: 'reddit.com',
    label: 'Popular and recommended posts',
  },
];

export const FEATURE_BLOCKS: readonly FeatureBlock[] = [
  {
    id: 'feature.instagram.reels',
    type: 'feature',
    platform: 'instagram',
    domain: 'instagram.com',
    label: 'Reels',
    message: 'Reels are off. Your messages and posts still work.',
    home: 'https://www.instagram.com/reels/',
    stillOpen: [
      { label: 'Messages', url: 'https://www.instagram.com/direct/inbox/' },
      { label: 'Home', url: 'https://www.instagram.com/' },
    ],
    urlRegex: `^https://www\\.instagram\\.com/reels/${QUERY}`,
  },
  {
    id: 'feature.instagram.explore',
    type: 'feature',
    platform: 'instagram',
    domain: 'instagram.com',
    label: 'Explore',
    message: 'Explore is off. Your messages and posts still work.',
    home: 'https://www.instagram.com/explore/',
    stillOpen: [
      { label: 'Messages', url: 'https://www.instagram.com/direct/inbox/' },
      { label: 'Home', url: 'https://www.instagram.com/' },
    ],
    urlRegex: `^https://www\\.instagram\\.com/explore/${QUERY}`,
  },
  {
    id: 'feature.youtube.shorts',
    type: 'feature',
    platform: 'youtube',
    domain: 'youtube.com',
    label: 'Shorts',
    message: 'Shorts are off. Search, subscriptions and videos still work.',
    home: 'https://www.youtube.com/shorts/',
    stillOpen: [
      { label: 'Subscriptions', url: 'https://www.youtube.com/feed/subscriptions' },
      { label: 'Watch later', url: 'https://www.youtube.com/playlist?list=WL' },
      { label: 'History', url: 'https://www.youtube.com/feed/history' },
    ],
    urlRegex: '^https://(?:www|m)\\.youtube\\.com/shorts(?:/.*)?$',
  },
  {
    id: 'feature.youtube.home',
    type: 'feature',
    platform: 'youtube',
    domain: 'youtube.com',
    label: 'Home feed',
    message: 'The YouTube home feed is off. Search and subscriptions still work.',
    home: 'https://www.youtube.com/',
    stillOpen: [
      { label: 'Subscriptions', url: 'https://www.youtube.com/feed/subscriptions' },
      { label: 'Watch later', url: 'https://www.youtube.com/playlist?list=WL' },
      { label: 'History', url: 'https://www.youtube.com/feed/history' },
    ],
    urlRegex: `^https://(?:www|m)\\.youtube\\.com/${QUERY}`,
  },
  {
    // Comments sit on the watch page, so they are hidden only, never redirected.
    id: 'feature.youtube.comments',
    type: 'feature',
    platform: 'youtube',
    domain: 'youtube.com',
    label: 'Comments',
    message: 'Comments are off. Videos still work.',
    home: 'https://www.youtube.com/',
    stillOpen: [],
  },
  {
    id: 'feature.tiktok.foryou',
    type: 'feature',
    platform: 'tiktok',
    domain: 'tiktok.com',
    label: 'For You',
    message: 'For You is off. Following and messages still work.',
    home: 'https://www.tiktok.com/foryou',
    stillOpen: [
      { label: 'Following', url: 'https://www.tiktok.com/following' },
      { label: 'Messages', url: 'https://www.tiktok.com/messages' },
    ],
    urlRegex: `^https://www\\.tiktok\\.com/(?:foryou)?${QUERY}`,
  },
  {
    // For you and Following share /home, so this one is hidden only.
    id: 'feature.x.foryou',
    type: 'feature',
    platform: 'x',
    domain: 'x.com',
    label: 'For you',
    message: 'For you is off. Following still works.',
    home: 'https://x.com/home',
    stillOpen: [
      { label: 'Messages', url: 'https://x.com/messages' },
      { label: 'Notifications', url: 'https://x.com/notifications' },
    ],
  },
  {
    id: 'feature.x.explore',
    type: 'feature',
    platform: 'x',
    domain: 'x.com',
    label: 'Explore',
    message: 'Explore is off. Your timeline and messages still work.',
    home: 'https://x.com/explore',
    stillOpen: [
      { label: 'Home', url: 'https://x.com/home' },
      { label: 'Messages', url: 'https://x.com/messages' },
      { label: 'Notifications', url: 'https://x.com/notifications' },
    ],
    urlRegex: '^https://x\\.com/explore(?:[/?].*)?$',
  },
  {
    id: 'feature.reddit.popular',
    type: 'feature',
    platform: 'reddit',
    domain: 'reddit.com',
    label: 'Popular',
    message: 'Popular is off. Your communities still work.',
    home: 'https://www.reddit.com/r/popular/',
    stillOpen: [
      { label: 'Home', url: 'https://www.reddit.com/' },
      { label: 'Inbox', url: 'https://www.reddit.com/message/inbox/' },
    ],
    urlRegex: '^https://(?:www|old)\\.reddit\\.com/r/popular(?:[/?].*)?$',
  },
  {
    id: 'feature.reddit.all',
    type: 'feature',
    platform: 'reddit',
    domain: 'reddit.com',
    label: 'r/all',
    message: 'r/all is off. Your communities still work.',
    home: 'https://www.reddit.com/r/all/',
    stillOpen: [
      { label: 'Home', url: 'https://www.reddit.com/' },
      { label: 'Inbox', url: 'https://www.reddit.com/message/inbox/' },
    ],
    urlRegex: '^https://(?:www|old)\\.reddit\\.com/r/all(?:[/?].*)?$',
  },
  {
    // URL-level only: no in-page changes on LinkedIn (D25).
    id: 'feature.linkedin.feed',
    type: 'feature',
    platform: 'linkedin',
    domain: 'linkedin.com',
    label: 'Feed',
    message: 'The LinkedIn feed is off. Messages, jobs and profiles still work.',
    home: 'https://www.linkedin.com/feed/',
    stillOpen: [
      { label: 'Messages', url: 'https://www.linkedin.com/messaging/' },
      { label: 'Notifications', url: 'https://www.linkedin.com/notifications/' },
      { label: 'My network', url: 'https://www.linkedin.com/mynetwork/' },
      { label: 'Jobs', url: 'https://www.linkedin.com/jobs/' },
    ],
    // Signed in, the feed is served at the root and under /feed/ with its For you and Following tabs.
    urlRegex: `^https://www\\.linkedin\\.com/(?:feed(?:/(?:foryou|following))?/?)?${QUERY}`,
  },
];

export const SWITCHES: readonly FocusSwitch[] = [...HIDE_SWITCHES, ...FEATURE_BLOCKS];

export function findFeature(id: string): FeatureBlock | undefined {
  return FEATURE_BLOCKS.find((f) => f.id === id);
}

export function findSwitchPlatform(id: SwitchId): Platform {
  const found = SWITCHES.find((s) => s.id === id);
  if (!found) throw new RangeError(`Unknown switch: ${id}`);
  return found.platform;
}

export function isSwitchId(id: string): id is SwitchId {
  return SWITCHES.some((s) => s.id === id);
}

/** Built CSS file paths, keyed by switch id: css/<id>.css. */
const CSS_FILES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('./css/*.css', { query: '?url', import: 'default', eager: true }),
  ).map(([path, url]) => [path.replace(/^\.\/css\/|\.css$/g, ''), url.replace(/^\//, '')]),
);

export function cssFileFor(id: SwitchId): string | undefined {
  return CSS_FILES[id];
}

type ContentScript = chrome.scripting.RegisteredContentScript;
export type ScriptingApi = Pick<
  typeof chrome.scripting,
  'getRegisteredContentScripts' | 'registerContentScripts' | 'unregisterContentScripts'
>;

const SCRIPT_PREFIX = 'focus-';

/** Switches whose CSS needs the X home marker. */
const X_HOME_SWITCHES: readonly SwitchId[] = ['hide.x', 'feature.x.foryou'];

/**
 * The content scripts for the enabled switches: CSS only, plus on X a tiny isolated-world script
 * that marks the home timeline, since the For you tab is hidden there and nowhere else.
 */
export function hideScripts(enabled: readonly SwitchId[]): ContentScript[] {
  const css = SWITCHES.flatMap((s): ContentScript[] => {
    const file = cssFileFor(s.id);
    if (!enabled.includes(s.id) || file === undefined || s.platform === 'linkedin') return [];
    return [
      {
        id: `${SCRIPT_PREFIX}${s.id}`,
        matches: [...PLATFORM_ORIGINS[s.platform]],
        css: [file],
        runAt: 'document_start',
        persistAcrossSessions: true,
      },
    ];
  });
  if (!X_HOME_SWITCHES.some((id) => enabled.includes(id))) return css;
  return [
    ...css,
    {
      id: `${SCRIPT_PREFIX}x-home`,
      matches: [...PLATFORM_ORIGINS.x],
      js: [xHomeScript.replace(/^\//, '')],
      runAt: 'document_start',
      persistAcrossSessions: true,
    },
  ];
}

const sameScript = (a: ContentScript, b: ContentScript) =>
  JSON.stringify([a.matches, a.css, a.js]) === JSON.stringify([b.matches, b.css, b.js]);

/** Registers the wanted scripts and removes stale ones, touching only what changed. */
export async function syncHideScripts(api: ScriptingApi, wanted: ContentScript[]): Promise<void> {
  const current = (await api.getRegisteredContentScripts()).filter((s) =>
    s.id.startsWith(SCRIPT_PREFIX),
  );
  const stale = current.filter((s) => !wanted.some((w) => w.id === s.id && sameScript(w, s)));
  const missing = wanted.filter((w) => !current.some((s) => s.id === w.id && sameScript(w, s)));
  if (stale.length > 0) await api.unregisterContentScripts({ ids: stale.map((s) => s.id) });
  if (missing.length > 0) await api.registerContentScripts(missing);
}

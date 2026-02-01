// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLATFORM_ORIGINS } from '@neuralfeed/core/hosts';
import {
  FEATURE_BLOCKS,
  SWITCHES,
  cssFileFor,
  hideScripts,
  syncHideScripts,
  type ScriptingApi,
  type SwitchId,
} from './hide';

// Vitest stubs every CSS import, ?raw included, so the stylesheets are read from disk.
declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: URL, encoding: 'utf8'): string };
};
const { readFileSync } = process.getBuiltinModule('node:fs');
const CSS: Record<string, string> = Object.fromEntries(
  Object.keys(import.meta.glob('./css/*.css')).map((path) => [
    path.replace(/^\.\/css\/|\.css$/g, ''),
    readFileSync(new URL(path, import.meta.url), 'utf8'),
  ]),
);

/** The selectors of a switch's stylesheet, which hides each one with display: none. */
function selectors(id: SwitchId): string[] {
  const css = CSS[id] ?? '';
  expect(css).toMatch(/\{\s*display: none !important;\s*\}/);
  const [list = ''] = css.replace(/\/\*[\s\S]*?\*\//g, '').split('{');
  return list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Which ids in `html` the switch's selectors hide. */
function hiddenIds(id: SwitchId, html: string): string[] {
  document.body.innerHTML = html;
  const hidden = new Set(selectors(id).flatMap((s) => [...document.querySelectorAll(s)]));
  return [...document.querySelectorAll('[id]')]
    .filter((el) => [...hidden].some((h) => h === el || h.contains(el)))
    .map((el) => el.id)
    .sort();
}

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-nf-x-home');
});

const FIXTURES: { id: SwitchId; html: string; hidden: string[]; home?: boolean }[] = [
  {
    id: 'hide.youtube',
    html: `
      <ytd-browse page-subtype="home"><ytd-rich-grid-renderer id="home-feed"></ytd-rich-grid-renderer></ytd-browse>
      <ytd-browse page-subtype="subscriptions"><ytd-rich-grid-renderer id="subscriptions"></ytd-rich-grid-renderer></ytd-browse>
      <ytd-rich-shelf-renderer is-shorts id="shorts-shelf"></ytd-rich-shelf-renderer>
      <ytd-guide-entry-renderer id="shorts-tab"><a title="Shorts" href="/shorts/"></a></ytd-guide-entry-renderer>
      <ytd-guide-entry-renderer id="history-tab"><a title="History" href="/feed/history"></a></ytd-guide-entry-renderer>
      <div id="movie_player"><div class="ytp-ce-element" id="end-card"></div><video id="video"></video></div>
      <ytd-watch-next-secondary-results-renderer id="related"></ytd-watch-next-secondary-results-renderer>
      <ytd-comments id="comments"></ytd-comments>`,
    hidden: ['end-card', 'home-feed', 'related', 'shorts-shelf', 'shorts-tab'],
  },
  {
    id: 'hide.instagram',
    html: `
      <nav><a id="home" href="/"></a><a id="reels" href="/reels/"></a><a id="explore" href="/explore/"></a><a id="inbox" href="/direct/inbox/"></a></nav>
      <div id="sidebar">
        <div id="suggested"><div id="heading"><span>Suggested for you</span><a href="/explore/people/">See all</a></div>
          <div id="account"><a href="/stranger/">stranger</a><button>Follow</button></div></div>
        <div id="footer"></div>
      </div>
      <main><article id="post"><a href="/someone/">someone</a></article></main>`,
    hidden: ['account', 'explore', 'heading', 'reels'],
  },
  {
    id: 'hide.instagram',
    html: `
      <section aria-label="Suggestions pour vous" id="labelled"><div id="account"></div></section>
      <div id="feed"><div id="row"><a href="/explore/people/">Voir tout</a></div><div id="posts"><article id="post"></article></div></div>`,
    hidden: ['account', 'labelled', 'row'],
  },
  {
    id: 'hide.tiktok',
    html: `<a id="foryou" data-e2e="nav-foryou" href="/foryou"></a><a id="following" data-e2e="nav-following" href="/following"></a>`,
    hidden: ['foryou'],
  },
  {
    id: 'hide.x',
    home: true,
    html: `
      <div data-testid="primaryColumn"><div role="tablist"><div role="presentation" id="for-you"></div><div role="presentation" id="following"></div></div>
        <div id="timeline"></div></div>
      <div data-testid="sidebarColumn"><div aria-label="Timeline: Trending now" id="trends"></div><aside aria-label="Who to follow" id="who"></aside></div>`,
    hidden: ['for-you', 'trends', 'who'],
  },
  {
    id: 'hide.reddit',
    html: `
      <a id="popular" href="/r/popular/"></a><a id="sub" href="/r/programming/"></a>
      <shreddit-post id="recommended" recommendation-source="similar"></shreddit-post>
      <shreddit-post id="subscribed"></shreddit-post>`,
    hidden: ['popular', 'recommended'],
  },
  {
    id: 'feature.youtube.comments',
    html: `<div id="player"></div><ytd-comments id="comments"></ytd-comments>`,
    hidden: ['comments'],
  },
  {
    id: 'feature.x.explore',
    html: `<a id="explore" data-testid="AppTabBar_Explore_Link" href="/explore"></a><a id="home" href="/home"></a>`,
    hidden: ['explore'],
  },
];

describe('hide stylesheets', () => {
  it.each(FIXTURES)('$id hides its surfaces and nothing else', ({ id, html, hidden, home }) => {
    document.documentElement.toggleAttribute('data-nf-x-home', home === true);
    expect(hiddenIds(id, html)).toEqual(hidden);
  });

  it('uses semantic selectors only: elements, attributes, ARIA and readable player classes', () => {
    for (const id of Object.keys(CSS) as SwitchId[])
      for (const selector of selectors(id)) {
        for (const [, name] of selector.matchAll(/\.([\w-]+)/g))
          expect(name).toMatch(/^ytp-[a-z-]+$/);
        expect(selector).not.toMatch(/^(?:html|body|main|div|\*)$/);
      }
  });

  it('has a stylesheet for every switch with CSS, and none for LinkedIn (D25)', () => {
    expect(Object.keys(CSS).sort()).toEqual(
      SWITCHES.filter((s) => cssFileFor(s.id) !== undefined)
        .map((s) => s.id)
        .sort(),
    );
    expect(SWITCHES.filter((s) => s.platform === 'linkedin').map((s) => cssFileFor(s.id))).toEqual([
      undefined,
    ]);
    for (const s of SWITCHES) if (s.type === 'hide') expect(cssFileFor(s.id)).toBeDefined();
  });
});

describe('X home marker', () => {
  const tabs = `<div data-testid="primaryColumn"><div role="tablist">
    <div role="presentation" id="first"></div><div role="presentation" id="second"></div></div></div>`;

  /** Runs the content script afresh, as a page load would. */
  async function runMarker() {
    vi.resetModules();
    await import('./scripts/x-home.js');
  }

  function visit(path: string) {
    history.replaceState(null, '', path);
  }

  it.each(['/someone', '/search?q=cats', '/notifications', '/someone/status/1'])(
    'leaves the first tab alone on %s',
    async (path) => {
      visit(path);
      await runMarker();
      for (const id of ['hide.x', 'feature.x.foryou'] as const)
        expect(hiddenIds(id, tabs)).toEqual([]);
    },
  );

  it('hides For you on /home and follows in-app navigation both ways', async () => {
    const navigation = new EventTarget();
    vi.stubGlobal('navigation', navigation);
    visit('/home');
    await runMarker();
    expect(hiddenIds('feature.x.foryou', tabs)).toEqual(['first']);
    visit('/someone');
    navigation.dispatchEvent(new Event('currententrychange'));
    expect(document.documentElement.hasAttribute('data-nf-x-home')).toBe(false);
    visit('/home');
    dispatchEvent(new PopStateEvent('popstate'));
    expect(document.documentElement.hasAttribute('data-nf-x-home')).toBe(true);
  });
});

describe('feature URLs', () => {
  const cases: [SwitchId, string[], string[]][] = [
    [
      'feature.instagram.reels',
      ['https://www.instagram.com/reels/', 'https://www.instagram.com/reels/?x=1'],
      [
        'https://www.instagram.com/direct/inbox/',
        'https://www.instagram.com/reel/abc/',
        'https://www.instagram.com/',
      ],
    ],
    [
      'feature.instagram.explore',
      ['https://www.instagram.com/explore/'],
      ['https://www.instagram.com/explore/search/', 'https://www.instagram.com/someone/'],
    ],
    [
      'feature.youtube.shorts',
      ['https://www.youtube.com/shorts/abc', 'https://m.youtube.com/shorts/abc'],
      ['https://www.youtube.com/watch?v=abc', 'https://www.youtube.com/@channel/shorts'],
    ],
    [
      'feature.youtube.home',
      ['https://www.youtube.com/', 'https://m.youtube.com/?app=m'],
      [
        'https://www.youtube.com/feed/subscriptions',
        'https://www.youtube.com/results?search_query=a',
      ],
    ],
    [
      'feature.tiktok.foryou',
      ['https://www.tiktok.com/', 'https://www.tiktok.com/foryou?lang=en'],
      ['https://www.tiktok.com/following', 'https://www.tiktok.com/messages'],
    ],
    [
      'feature.x.explore',
      ['https://x.com/explore', 'https://x.com/explore/tabs/trending'],
      ['https://x.com/home', 'https://x.com/messages', 'https://x.com/explorer'],
    ],
    [
      'feature.reddit.popular',
      ['https://www.reddit.com/r/popular/', 'https://old.reddit.com/r/popular'],
      ['https://www.reddit.com/r/popularscience/', 'https://www.reddit.com/'],
    ],
    [
      'feature.reddit.all',
      ['https://www.reddit.com/r/all/'],
      ['https://www.reddit.com/r/allthingsprotoss/'],
    ],
    [
      'feature.linkedin.feed',
      [
        'https://www.linkedin.com/feed/',
        'https://www.linkedin.com/feed',
        'https://www.linkedin.com/',
        'https://www.linkedin.com/?trk=nav',
        'https://www.linkedin.com/feed/foryou/',
        'https://www.linkedin.com/feed/following/',
      ],
      [
        'https://www.linkedin.com/jobs/',
        'https://www.linkedin.com/feed/update/urn:li:activity:1/',
        'https://www.linkedin.com/messaging/',
      ],
    ],
  ];

  it('never links a page its own platform blocks', () => {
    for (const feature of FEATURE_BLOCKS)
      for (const { url } of feature.stillOpen)
        for (const other of FEATURE_BLOCKS.filter((f) => f.platform === feature.platform))
          expect(url).not.toMatch(new RegExp(other.urlRegex ?? '^$'));
  });

  it.each(cases)('%s', (id, blocked, kept) => {
    const pattern = FEATURE_BLOCKS.find((f) => f.id === id)?.urlRegex ?? '';
    for (const url of blocked) expect(url).toMatch(new RegExp(pattern));
    for (const url of kept) expect(url).not.toMatch(new RegExp(pattern));
  });

  it('every feature names what still works, and patterns stay within RE2 (no lookaround)', () => {
    for (const f of FEATURE_BLOCKS) {
      expect(f.message).toMatch(/still works?\.$/);
      expect(f.urlRegex ?? '').not.toMatch(/\(\?[=!<]/);
    }
  });
});

describe('hide content scripts', () => {
  function fakeScripting(initial: chrome.scripting.RegisteredContentScript[] = []) {
    let scripts = [...initial];
    const register = vi.fn((added: chrome.scripting.RegisteredContentScript[]) => {
      scripts = [...scripts, ...added];
      return Promise.resolve();
    });
    const unregister = vi.fn((filter?: { ids?: string[] }) => {
      scripts = scripts.filter((s) => !filter?.ids?.includes(s.id));
      return Promise.resolve();
    });
    const api = {
      getRegisteredContentScripts: () => Promise.resolve(scripts),
      registerContentScripts: register,
      unregisterContentScripts: unregister,
    } as unknown as ScriptingApi;
    return { api, register, unregister, scripts: () => scripts };
  }

  it('registers CSS only, on the platform origins, at document start', () => {
    expect(hideScripts(['hide.youtube', 'feature.linkedin.feed'])).toEqual([
      {
        id: 'focus-hide.youtube',
        matches: [...PLATFORM_ORIGINS.youtube],
        css: [cssFileFor('hide.youtube')],
        runAt: 'document_start',
        persistAcrossSessions: true,
      },
    ]);
  });

  it('adds the X home marker script once for either X switch', () => {
    const scripts = hideScripts(['hide.x', 'feature.x.foryou']);
    const marker = scripts.filter((s) => s.js !== undefined);
    expect(marker).toEqual([
      expect.objectContaining({
        id: 'focus-x-home',
        matches: [...PLATFORM_ORIGINS.x],
        runAt: 'document_start',
      }),
    ]);
    expect(hideScripts(['hide.youtube']).some((s) => s.js !== undefined)).toBe(false);
  });

  it('registers on change and leaves other scripts alone', async () => {
    const other = { id: 'tracker', matches: ['https://*/*'], js: ['t.js'] };
    const scripting = fakeScripting([other]);
    await syncHideScripts(scripting.api, hideScripts(['hide.youtube', 'hide.x']));
    await syncHideScripts(scripting.api, hideScripts(['hide.youtube', 'hide.x']));
    expect(scripting.register).toHaveBeenCalledTimes(1);
    await syncHideScripts(scripting.api, hideScripts(['hide.x']));
    expect(scripting.unregister).toHaveBeenCalledWith({ ids: ['focus-hide.youtube'] });
    expect(scripting.scripts().map((s) => s.id)).toEqual([
      'tracker',
      'focus-hide.x',
      'focus-x-home',
    ]);
  });
});

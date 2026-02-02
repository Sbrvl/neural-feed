# Manual testing

Checks that need a person, a real browser and logged-in accounts. Run them before a release and
whenever a platform changes its layout.

## Feed adapters on live sites

The adapters in `extension/src/adapters/<platform>/` are tested against synthetic fixtures. The
smoke snippet runs the same code on the page you have open, so you can check that the live
layout still matches. It only reads the page and prints counts, keys, sources and formats, author handles as hashes
and post text as a length. It never prints post text, handles or the URL, and never changes the
page.

1. Build the snippet:

   ```sh
   cd extension
   node scripts/adapter-smoke.mjs
   ```

   It writes `extension/.output/adapter-smoke.js`.

2. In your everyday Chrome, logged in, open one of the pages below and scroll a little so the
   feed has loaded a few items.
3. Open DevTools (Cmd+Option+J), paste the contents of `adapter-smoke.js` into the console and
   press Enter. Chrome may ask you to type `allow pasting` first.
4. Read the four tables: totals, items by source, items by format, and up to eight samples.

What to look for everywhere:

- `feedPage` is `true` on the pages listed here and `false` elsewhere.
- `items` roughly matches the number of posts rendered. `unidentified` should be small: a few
  placeholders still loading is normal; most items unidentified means a selector broke.
- `withAuthor` and `withText` are close to the identified count.
- Scroll, open "see more" on a post, run the snippet again: that sample shows `expanded: true`.
- The same post keeps the same key when you run the snippet twice.

Labels (Sponsored, Suggested, Follow, LinkedIn's "… likes this" headers) are read from per-language
tables for en, fr, de, es, pt, it and nl in `extension/src/adapters/labels.ts`. On a page in another
language, items whose source depends on a label show `unknown`. If you use one of the covered
languages other than English, check that sponsored and suggested items are still recognised.

Record what you saw in the platform's row of the PR or issue that asked for the check.

### YouTube

| Open | Expect |
|---|---|
| `youtube.com/` (home) | `surfaceSource: suggested`; videos `long_video`, Shorts shelf `short_video`, live streams `live`; ads `sponsored`; `mediaMs` set for most videos. |
| `youtube.com/feed/subscriptions` | Every item `followed`. |
| `youtube.com/results?search_query=…` | Results `searched`, ads `sponsored`. |
| `youtube.com/shorts/…` | The Short on screen is identified, `short_video`, `suggested`, with `mediaMs` once it plays. Shorts further down may be `unidentified` until they load. |
| `m.youtube.com/` (mobile layout, from references) | Videos identified with author and length, ads `sponsored`. |
| `youtube.com/watch?v=…` | One item, the video, `long_video` (or `live`), `unknown` source, author set. Opening the description sets `expanded`. |

### TikTok

| Open | Expect |
|---|---|
| `tiktok.com/foryou` | Cards `short_video` (photo posts `carousel`), `suggested`; the card on screen has author and text. Ads `sponsored`. |
| `tiktok.com/following` | Cards `followed`; suggested accounts mixed in (with a Follow button) `suggested`. |
| `tiktok.com/explore` | Grid tiles identified, `suggested`. |
| A video page `tiktok.com/@user/video/…` | One item, `unknown` source. Check the player selector (`[data-e2e="detail-video"]`) still matches: from references, not verified live. |

### Instagram

| Open | Expect |
|---|---|
| `instagram.com/` (home) | Posts from accounts you follow `followed`; "Suggested for you" posts `suggested`; Sponsored posts `sponsored`; carousels `carousel`. |
| `instagram.com/reels/` | The reel playing is identified from the URL, `short_video`, `suggested`. Others may be `unidentified` until they play: check how many. |
| `instagram.com/explore/` | Grid tiles identified, `suggested`. |
| A post `instagram.com/p/…` | The post identified, `unknown` source, caption text length above 0. |

### LinkedIn

| Open | Expect |
|---|---|
| `linkedin.com/feed/` or `/feed/foryou/` | `surfaceSource: suggested`. Posts from connections `followed`; posts with a "Follow …" button or a Suggested label `suggested`; Promoted posts `sponsored`; PDF carousels `document`. The composer and "New posts" are not items. |
| `linkedin.com/feed/following/` (if your account has it) | Everything `followed` except Promoted posts. |

LinkedIn is read-only (D25): the snippet only reads the page.

### X

| Open | Expect |
|---|---|
| `x.com/home`, For you tab | `surfaceSource: suggested`, posts `suggested`, ads `sponsored`. |
| `x.com/home`, Following tab | `surfaceSource: followed`, posts `followed`. |
| `x.com/search?q=…` | Posts `searched`. |
| A post `x.com/user/status/…` | Post and replies, `unknown` source. |

Built from public references, not yet verified live: the ad marker
(`placementTracking` wrapper or an `Ad` label), the tab position rule and the expand toggle.

### Reddit

| Open | Expect |
|---|---|
| `reddit.com/` (home) | Posts from joined communities `followed`; recommended posts (`recommendation-source`) `suggested`; `shreddit-ad-post` `sponsored`; galleries `carousel`. |
| `reddit.com/r/popular/` | Everything `suggested` except ads. |
| A community you joined, `reddit.com/r/…/` | `followed`. One you haven't joined: `unknown`. |
| `reddit.com/search/?q=…` | Results `searched`. |
| `old.reddit.com/` | Posts identified from `data-fullname`, `followed`; promoted posts `sponsored`. |

Built from public references, not yet verified live: the `recommendation-source` and
`subscribed` attributes, the search result unit and the video player's shadow root.

## Focus tools

Needs a Chrome build loaded from `extension/.output/chrome-mv3` (`pnpm build`) and host access to
the sites under test (platform opt-in, or "Whole browser"). Rules are set from the service
worker console (`chrome://extensions` → NeuralFeed → service worker) until the settings UI lands,
for example:

```js
await chrome.storage.local.set({
  focusRules: [
    {
      id: "r1",
      domain: "reddit.com",
      kind: "block",
      enabled: true,
      createdAt: Date.now(),
    },
  ],
});
await chrome.storage.local.set({
  focusSwitches: ["hide.youtube", "feature.instagram.reels"],
});
await chrome.declarativeNetRequest.getDynamicRules(); // what is applied
```

1. **Block:** with the rule above, open `https://www.reddit.com/r/anything` and
   `https://old.reddit.com`. Both land on the block page reading "You blocked reddit.com.", and its
   address holds only `?d=reddit.com&r=block&n=…` (no path; `n` is the session nonce).
2. **Pause and override:** "Open for 5 minutes" stays disabled for 5 s with a countdown (and a bar,
   unless the OS has Reduce motion on, where the bar is absent). Pressing it opens
   `https://reddit.com/`; browsing works for 5 minutes, then a new navigation is blocked again.
   Reload the block page: it reads "Opened 1 time today."
3. **Close tab** closes the tab.
4. **Schedule:** a rule `{ kind: 'schedule', schedule: { days: [0,1,2,3,4,5,6], start: '<now-1 min>', end: '<now+2 min>' } }`
   blocks with "… is blocked until HH:MM" and unblocks within about 30 s of the end time without
   any action. Repeat with a window crossing midnight if the clock allows.
5. **Limit:** `{ kind: 'limit', dailyMinutes: 1 }` on a site with tracking on; after about a minute of
   attended time the next navigation shows "You set a 1-minute daily limit for …". A tab already open on that site
   is sent to the block page at the same check.
6. **Focus session:** set `focusList: ['reddit.com']`, then from the popup (or
   `focusSession: { startedAt: Date.now(), endsAt: Date.now() + 120000, domains: ['reddit.com'] }`)
   check reddit is blocked "until HH:MM, when your focus session ends" and free again after it.
7. **Hide recommendations** (`hide.*` switches), on a page loaded after turning a switch on. Selectors
   were written against known markup without a live check; report any that miss:
   - YouTube: home grid, Shorts shelves, the Shorts guide entry, the related column on a watch
     page and end-screen cards are gone; Subscriptions, search and the player still work.
   - Instagram: Reels and Explore links and the "Suggested for you" header are gone (suggested
     posts in the feed have no stable marker; note what remains).
   - TikTok: For You and Explore links are gone; opening `tiktok.com` or `/foryou` lands on Following.
   - X: the For you tab, trends and who to follow are gone. X has no Following URL: pick
     Following once and X keeps it. On a profile, search or
     notifications page the first tab stays visible.
   - Reddit: Popular links and recommended posts are gone.
   - LinkedIn: nothing changes in the page (D25).
8. **Feature blocks** (`feature.*` switches): `instagram.com/reels/` shows "Reels are off. Your
   messages and posts still work." while DMs and profiles open; likewise `/explore/`,
   `youtube.com/shorts/…`, the YouTube home page, `tiktok.com/`, `x.com/explore`,
   `reddit.com/r/popular` and `/r/all`, `linkedin.com/feed/`. YouTube comments and X For you are
   hidden only. Redirects catch full page loads; in-app navigation is covered by the hidden entry
   points only.
9. **Revoked access:** remove a platform's host permission; its hide CSS stops applying on the next
   page load and blocks stop redirecting. The settings UI (when it lands)
   shows it as needing access, from `accessNeeded()` in `src/focus/access.ts`.
10. **Privacy:** `chrome.storage.local.get()` holds domains, rule and switch ids and timestamps only:
    no URL or path.
11. **Forged block page:** open `blocked.html?d=reddit.com&r=block` by hand (no `n`): it names the
    rule but offers only "Close tab". Embedding it in a frame shows a blank frame.

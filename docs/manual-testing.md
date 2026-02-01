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

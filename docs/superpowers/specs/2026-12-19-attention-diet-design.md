# NeuralFeed 3: see what your feeds feed you, and who chose it

Status: accepted, 2026-12-19, after product, science and engineering reviews (decisions D17–D32 in `docs/decisions.md`). This supersedes the session-recording product (D1–D3). TRIBE v2 work continues as a standalone research tool (D30).

## 1. Why change

NeuralFeed 2 recorded a tab, uploaded clips to a GPU server, and reported a predicted average-brain "sensory share". It said nothing about the user, it cost money per clip, it needed a store-hostile permission, and it only worked when you remembered to press record. An independent study found the model's predictions no better than motion and loudness baselines.

The question people actually ask is "what is my feed doing with my time, and who decides what I see?" Their own behaviour answers it, measured on their own device, at no cost.

**Where it fits.** Friction tools (one sec, Opal, ScreenZen) slow you down before you open an app. Feed removers (Unhook, News Feed Eradicator) hide the feed. Time trackers (RescueTime, YouTube's time watched) count minutes. None of them shows what the feed put in front of you, or whether you or the algorithm chose it.

## 2. Product

> NeuralFeed shows how you use six social feeds, privately on your device: how much of what you saw was chosen for you, how quickly you skipped, how long you kept going, and how late.

This is also the single-purpose statement for the Chrome Web Store.

**The moment it clicks.** You learn the gap between what you meant to do and what happened. For example: "You opened LinkedIn for messages. 19 minutes later: 140 posts, 72% picked by the algorithm." This works on day one, with no baseline.

## 3. Goals, non-goals, anti-goals

- **Goals**
  - Passive tracking on YouTube, TikTok, Instagram, LinkedIn, X and Reddit, each opted into separately.
  - Five headline numbers, each defined in one sentence, versioned and tested.
  - A weekly readout and per-platform insight cards.
  - Composition goals (how much was chosen for you, how much short-form) besides time budgets.
  - No server, no account, and no network requests at all.
- **Non-goals:** brain, attention-span or mental-health claims; blocking sites; sync; social comparison.
- **Anti-goals:** colouring results as good or bad; shaming copy; streak anxiety; storing post text; changing how LinkedIn's pages look.

## 4. Signals

The content script reads the page you already have open and sends events to the background. The background stores them in IndexedDB.

| Signal | Definition |
|---|---|
| Item | Platform, format (`short_video`, `long_video`, `text`, `image`, `carousel`, `document`, `link`, `live`), media length if known, **source** (`followed`, `suggested`, `sponsored`, `searched`, `unknown`), author handle, and topic. |
| Focal attention | Every 250 ms tick of attended time goes to exactly one item, the **focal item**: the most visible item inside the middle band of the viewport. An item that is taller than the viewport counts as visible when it covers half the viewport. **Invariant:** the sum of dwell never exceeds attended wall-clock time. |
| Attended | The tab is visible, the window is focused, and there was input in the last 60 s or a video is playing. Timing uses `performance.now()`. |
| Impression | A visit to a focal item that lasted at least 1 s, with its dwell. |
| Expand | The user opened "see more" on an item. |
| Session | Contiguous attended feed activity on one platform, with gaps under 5 minutes. |
| Intention (opt-in) | An optional one-tap answer at the start of a session: Check something, Catch up, Pass time or Learn. |

**Where the source comes from.** The platforms label it themselves:
- **Followed:** a Following or Subscriptions surface, or a post from a connection.
- **Suggested:** For You, Shorts, Reels, YouTube home, Explore, LinkedIn "Suggested", and Reddit's recommended posts.
- **Sponsored:** posts labelled Promoted, Sponsored or Ad.
- **Searched:** search results.

Adapters read these labels from the page and from the kind of page you are on. Anything they cannot read is `unknown` and is excluded from the share's denominator.

**Never stored:** post text, URLs of posts, comments, images or media. Text is classified in memory and dropped. Author handles are kept only to compute the creator mix, and are deleted with raw events.

## 5. Numbers (scoring version 3.0.0)

Everything is computed in `src/core` by pure functions.

| Number | One-sentence definition shown in the UI |
|---|---|
| Feed time | Minutes a feed was on screen while you were active. |
| Chosen for you | Share of that time spent on posts you didn't follow or search for (suggested or sponsored). |
| Quick skips | Share of posts you moved past within 3 seconds. |
| Longest session | Your longest continuous time in one feed. |
| After bedtime | Minutes of feed time after the bedtime you set (default 23:00). |

**Drill-downs:**
- **Topic mix:** the top 5 topics plus Other, with the unclassified share shown.
- **Creator mix:** how much time went to your top 5 creators.
- **Formats:** time by format.
- **Hour-of-day:** when your feed time happens.

**Days** roll over at 04:00 local time.

**Comparisons:**
- Every comparison is week against last week, in the user's own data only.
- There are no norms, ranks or percentiles.
- Up and down are shown neutrally, never as good or bad.
- In the first week the app shows totals, with "comparisons start next week".

**The week sentence** names the numbers that moved most. "Moved most" is measured by robust z-score against the user's last four weeks, once at least 7 days of data exist, with plain week-over-week before that. Example: "Less time than last week, but more of it was chosen for you, mostly short video."

## 6. Surfaces

- **Popup (today):**
  - feed time and chosen-for-you;
  - per-platform minutes as one row;
  - goal progress;
  - "Pause for 1 hour";
  - an intention picker when a feed tab is active;
  - "Open this week".
- **Dashboard, three views:**
  - **Week:** the readout, per-platform insight cards, and drill-downs for topics, creators, formats, hours and sessions.
  - **Platforms:** per-platform detail and the platform's on/off switch.
  - **Settings:** goals, bedtime, privacy and data (export to JSON or CSV, delete everything, retention), and pause.
- **Onboarding (three screens, under a minute):**
  1. What we read, and where it stays.
  2. Choose platforms. Each one asks for its own optional host permission and shows a one-line terms note.
  3. "Scroll as usual. Your first readout appears after 10 minutes." Then the popup shows a live counter.
- **Nudges (opt-in):**
  - A card when a goal is crossed, or after a continuous-scroll threshold. It asks rather than scolds: "20 minutes so far. Keep going?"
  - At most one card every 15 minutes.
  - The card lives in a shadow-DOM overlay on YouTube, TikTok, Instagram, X and Reddit. On LinkedIn the nudge is a system notification, never an in-page change.
- **Weekly report:** one notification, Sunday by default, which can be turned off in one tap.
- **Share card:** export the week as a PNG, with topics hidden by default.

## 7. Topic classifier

- **Taxonomy:** 24 topics, with "unclassified" below a similarity threshold. The UI shows the top 5.
- **How it runs:** in the service worker at ingest, on a lightweight static-embedding model (model2vec / potion family, pure JS, bundled, quantised). There is no WASM and no network. It is benchmarked against MiniLM in its own pull request (PR); the winner is chosen by accuracy and size.
- **Topic centroids:** built from labelled examples, not from topic names.
- **Language:** text is classified only if `chrome.i18n.detectLanguage` says it is English, until other languages are evaluated. Everything else is marked unclassified.
- **Evaluation:** a 300+ item labelled set in `docs/evals/topics.jsonl` (self-written, no copied posts). Accuracy, per-topic F1 and a confusion matrix go in `docs/evals.md`.

## 8. Architecture

```
extension/src/
  core/        pure, no DOM, no browser APIs (lint-enforced): domain + zod, time, sessionize,
               metrics/, baseline, readout, goals-eval, taxonomy
  adapters/    one folder per platform: index.ts, fixtures/*.html, tests. DOM reads only.
  tracking/    content side: attention-tracker, focal, activity, batcher, nudge-overlay
  storage/     db (schema + migrations), repo, rollup, retention
  background/  ingest, platforms (permissions + registerContentScripts), goals, nudges, report, alarms
  classifier/  embed, classify, model assets, centroids
  entrypoints/ wiring only: background, content, popup, dashboard, onboarding
service/       TRIBE v2 FastAPI service, a standalone research tool (D30)
site/          one static landing page
```

- **Content scripts** are registered at runtime with `chrome.scripting.registerContentScripts` once a platform's optional host permission is granted, and unregistered when it is revoked. Nothing runs on a site that hasn't been granted.
- **Batching** happens in the content script: every 5 s, every 50 events, and on `visibilitychange` to hidden or `pagehide`. The background writes each batch in one transaction. The service worker keeps no ingest state in memory.
- **Storage:** IndexedDB version 2, upgraded from version 1. The upgrade deletes the v2 lens stores, after an export offered in the changelog.
  - Raw events (`items`, `impressions`, `sessions`) are kept for 30 days.
  - `daily` rollups keep additive building blocks for good: dwell histogram, minutes by source, topic, format and hour, creator milliseconds for the top 50, and session lengths. Each rollup is stamped with `scoringVersion`.
- **Permissions:**
  - Required: `storage`, `alarms`, `notifications`, `scripting`.
  - Optional host permissions for the six platforms.
  - `"incognito": "not_allowed"`.
  - No `tabCapture`, `webNavigation`, `offscreen`, or remote code.

## 9. Delivery

| PR | Scope | Depends on |
|---|---|---|
| A | Contracts: `core/domain`, zod schemas, the adapter and tracker types, protocol, DB v2 + migration, manifest and permissions, new dependencies, lens removal | spec |
| B | Core: sessionise, the five numbers, rollup maths, baseline and z-scores, readout sentence, goal evaluation; property tests | A |
| C | Tracking: attention tracker, focal attribution, activity, batcher, ingest, rollup and retention jobs, platform registration | A |
| D | Adapters: YouTube, TikTok, Instagram, LinkedIn, X, Reddit, with fixtures | A |
| E | Classifier, taxonomy, eval set, benchmark | A |
| F | Dashboard v3: Week, Platforms, Settings, drill-downs, share card | B, C |
| G | Goals, nudges, weekly report, intention | B, C |
| H | Popup and onboarding v3 | C |
| I | Landing site, README rewrite, docs, screenshots, demo GIF | F, G, H |
| J | End-to-end tests across platform fixtures, coverage | F, G, H |

Every PR has tests, a fresh-agent review and a Codex review when Codex is available, green CI, and a description citing the design boards.

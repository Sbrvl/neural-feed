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
service/       TRIBE v2 FastAPI service, a standalone research tool (D30; removed in D48)
site/          one static landing page
```

- **Content scripts** are registered at runtime with `chrome.scripting.registerContentScripts` once a platform's optional host permission is granted, and unregistered when it is revoked. Nothing runs on a site that hasn't been granted.
- **Batching** happens in the content script: every 5 s, every 50 events, and on `visibilitychange` to hidden or `pagehide`. The background writes each batch in one transaction. The service worker keeps no ingest state in memory.
- **Storage:** IndexedDB version 2, upgraded from version 1. The upgrade deletes the v2 lens stores without an export (D46: no published users).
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


## 14. Amendment 2026-12-19: everything you read, not only feeds

The owner widened the scope. NeuralFeed records how you spend your day across everything you read, watch and do in the browser, plus your desktop apps through an optional companion. The goal is that the user can see how much of their day was effortful (writing, sustained reading, learning) and how much was passive (scrolling, watching). It measures behaviour, never the brain (D31).

**Activity modes.** Every attended second goes to exactly one mode. The same focal-attribution rule applies: one active tab, one mode at a time.

| Mode | Signal |
|---|---|
| Create | Typing or editing in the page: at least 20 keystrokes in the last 30 s in an editable field. Only the count is kept, never the content; password fields are ignored. |
| Deep read | A long text page (at least 600 words in the main content, detected Readability-style) attended for 2 min or more, with scrolling consistent with reading (not skimming). |
| Learn | Reference, course and documentation sites, from the category list, attended for 30 s or more. |
| Scroll | Feeds: the six deep platform adapters, plus generic infinite-feed pages. |
| Watch | A video playing in the focal tab. |
| Communicate | Mail, chat, meetings (category list). |
| Other | Anything else. |

**Page categories.** Each site gets one category: social, news, long-form, reference and docs, learning, video, work tools, communication, AI assistants, shopping, entertainment, or other. Categories come from a bundled domain list of about 5,000 domains, made from public category lists. Unknown domains fall back to page signals (`og:type`, `<article>`, text length). The topic classifier runs on long-form text in memory, and the text is dropped afterwards.

**What is stored per visit:** registrable domain, category, mode durations, topic and word-count bucket. Never URLs, paths, titles, text or keystroke content. The user can exclude domains. Sensitive categories are excluded by default: banking, health and adult.

**Headline numbers (scoring version 3.0.0, replacing section 5's top row):**

| Number | Definition |
|---|---|
| Active share | Share of attended time spent creating, deep reading or learning. |
| Focus blocks | Stretches of 25 min or more in one mode with no switch longer than 60 s. |
| Switches per hour | Changes of tab, site or mode per attended hour. |
| Chosen for you | (feeds) As in section 5. |
| After bedtime | As in section 5. |

Feed time, quick skips and longest feed session move into the Feeds drill-down.

**Permissions.** There are two tracking scopes. "Feeds only" uses the six per-platform optional host permissions. "Whole browser" adds an optional `https://*/*` host permission, requested at onboarding with a plain explanation. In both scopes the content scripts are registered at runtime.

**Desktop companion (new, optional).** A Tauri 2 menu-bar app for macOS first. It records which app is in front and its category, from a bundled app list (for example: IDE means create, PDF reader or Kindle means read, Slack means communicate). It never records window titles or screen contents. It sends events to the extension through Chrome native messaging into the same store, so the browser and the computer give one day view. It has its own PR series after the browser core.

**Technology adopted where it is clearly better (D33–D38):**
- Radix UI primitives, for accessible dialogs, menus, switches and tooltips.
- Motion, for interaction and transitions.
- `d3-scale` and `d3-shape` with hand-built SVG charts, replacing Chart.js for full typographic control.
- model2vec static embeddings, for topics.
- Mozilla Readability, for main-content and word counts, run in the content script with the result dropped after measuring.
- Astro, for the landing site.
- Tauri 2 and Rust, for the companion.


## 15. Amendment 2026-12-19: focus tools (block sites, hide recommendations)

The owner wants NeuralFeed to help people be more present, not only show them how they spend time. Every focus tool is opt-in and set by the user.

- **Site rules:** for any registrable domain, the user picks one of:
  - **Block:** always.
  - **Limit:** a daily budget in minutes, counted from the same attended time the tracker measures.
  - **Schedule:** blocked during focus hours, for example weekdays 09:00–12:00.

  A blocked navigation goes to an extension page through `declarativeNetRequest` dynamic rules, so the page never loads. The block page is calm, never shaming: it names the rule, shows a short pause, and offers "Open for 5 minutes" and "Close tab". Overrides are counted and shown in the week view.
- **Hide recommendations:** per-platform switches inject CSS that hides algorithmic surfaces. Hiding is done with `scripting.insertCSS` and `registerContentScripts` CSS, so no page script runs.
  - **YouTube:** home feed, Shorts shelf and tab, related videos, end screens.
  - **Instagram:** Reels and Explore.
  - **TikTok:** For You, redirected to Following.
  - **X:** the For You tab (Following is opened by default), trends, and who to follow.
  - **Reddit:** Popular and home recommendations.
  - **LinkedIn:** no in-page hiding (D25). Only site rules apply, for example a schedule or a limit on `/feed`, through a redirect to the block page.
- **Focus session:** a one-tap "Focus for 25/50/90 min" from the popup. It applies the user's chosen block list until it ends, then reports how the time was spent.
- **Effect reporting:** when a rule or hide switch is turned on, the readout compares the following two weeks with the two weeks before. For example: "Since hiding Shorts, scrolling on YouTube fell 40%." It reports behaviour only.
- **Permissions:** `declarativeNetRequestWithHostAccess`, which acts only on hosts the user has granted.


## 16. Amendment 2026-12-19: feature blocks, reminders, always on

- **Feature blocks:** a per-feature switch blocks a platform feature, not the whole site. The feature's URLs are redirected to the block page through `declarativeNetRequest`, and its entry points are hidden with CSS. The rest of the site keeps working. The block page reads "Reels are off. Your messages and posts still work." with a 5-minute override. LinkedIn gets URL-level feature blocks only (for example `/feed`), with no in-page changes (D25).

  | Platform | Features |
  |---|---|
  | Instagram | Reels, Explore |
  | YouTube | Shorts, home feed, comments |
  | TikTok | For You |
  | X | For you, Explore |
  | Reddit | Popular, All |
  | LinkedIn | Feed |

- **Reminders (user-defined, opt-in):** delivered as a Chrome notification, or as the in-page card where allowed (never on LinkedIn), one line, behavioural copy, at most one every 10 minutes.
  - **Time:** for example "14:00 weekdays: stretch".
  - **Interval:** for example "every 60 min of screen time: look away for 20 s".
  - **Behaviour:** after N minutes in a mode such as Scroll, or on opening a site, with optional intention echo: "You came for messages."
- **Always on:** tracking needs no timer and no session button. Once the user turns it on in onboarding, it runs whenever Chrome runs: the service worker restarts on browser startup (`runtime.onStartup`) and the content scripts stay registered. While Chrome is closed, the desktop companion records frontmost-app time. It starts at login by default once installed, and its data syncs into the same day view when Chrome opens again. The v2 "Start session" control is removed together with the lens.


## 17. Amendment 2026-12-19: the Mac app is the home

NeuralFeed becomes a Mac app first. The Chrome extension stays, as the app's sensor and blocker inside the browser.

**Why not a Mac app alone.** From outside Chrome, macOS can only tell that Chrome is in front. Seeing what the page is (a feed or an article, followed or suggested, reading or scrolling) would take the Accessibility API on every tab, or screen recording. Both are invasive permissions, fragile, and worse for privacy than an extension that reads only the page structure it needs. A Mac app alone would lose the product's core insight.

**Split:**
- **Mac app (Tauri 2, menu bar plus a full window).** This is where people live:
  - the dashboard (Today, Week, Feeds, Focus, Settings);
  - Focus sessions that also hide distracting apps;
  - reminders and the evening and weekly notifications, as native macOS notifications;
  - tracking of every non-browser app;
  - launch at login, running whenever the Mac is on.
- **Chrome extension.** It keeps running in the background inside Chrome:
  - the in-page tracker and platform adapters;
  - site rules, feature blocks and recommendation hiding;
  - the block page and a small popup.

  It still works on its own: its own dashboard page renders the same UI package from its own data. This keeps it useful on Windows and Linux, or before the app is installed.
- **Data.** The extension stores raw browser events (IndexedDB, 30 days) and sends closed-day and current-day rollups to the app through native messaging. The app stores desktop events and all rollups in SQLite. It merges the scopes with the core rules, so browser time is never counted twice. Rules and settings edited in the app go back to the extension the same way.
- **One UI package.** `ui/` (React and the design tokens) is shared by the app window and the extension dashboard, so the design ships once. The TypeScript scoring core (`extension/src/core`) moves to `packages/core`, and both use it; the app runs it in its webview.
- **Distribution:** a signed and notarised DMG from GitHub Releases. Signing needs the owner's Apple Developer account and is listed in manual testing; unsigned builds work through right-click, Open.


## 18. Amendment 2026-12-19: performance budgets

NeuralFeed runs all day on someone's computer, so it must be fast and cost almost nothing. Each budget below is enforced by a test or a CI check. A change that breaks a budget fails CI.

| Area | Budget | How it is checked |
|---|---|---|
| Content script, injected on every page | at most 60 kB gzipped; no long task (≥50 ms) from NeuralFeed during scrolling; at most 2 ms per scroll or mutation burst | bundle-size check; Playwright trace on fixture feeds and a 10k-node long page |
| Readability measurement | only when idle, never on feeds, skipped above 15,000 elements | unit tests (exist) |
| Service worker ingest | at most 20 ms per 50-event batch (p95, no model load); rollup rebuild at most 150 ms for a heavy day (20k impressions) | vitest bench with fake-indexeddb, compared against a stored baseline with a 20% tolerance |
| Classifier | model loaded once per worker life, off the ingest path; at most 1 ms per text | bench |
| Dashboard (extension page and Mac window) | first paint with today's numbers at most 300 ms from IndexedDB or SQLite on a mid laptop; route JS at most 150 kB gzipped per route, charts lazy-loaded; interactions within 100 ms; 60 fps strip scrub | Playwright performance marks; bundle-size check |
| Popup | open to numbers at most 150 ms; at most 80 kB gzipped | Playwright; bundle-size check |
| Extension package | at most 9 MB zipped, about 6 MB of it the model | CI size check |
| Mac app | idle CPU at most 0.3% averaged over 1 min; resident memory at most 80 MB with the window closed; sampler wake-ups at 1 Hz with timer tolerance set; no polling where macOS sends a notification | XCTest-free Rust bench of the sampler loop; manual Activity Monitor check in manual-testing.md |
| Native messaging | rollup sync for one day at most 50 ms; messages under 1 MB | Rust and vitest tests |

**Rules.**
- Measure before optimising, and record every measurement in `docs/performance.md`.
- No dependency that adds more than 20 kB gzipped to a route without a line in that file.
- Prefer CSS and the platform over JavaScript.
- Use virtual lists above 200 rows.
- Only charts animate, and only with transform or opacity.

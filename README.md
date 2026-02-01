<p align="center"><img src="extension/public/icon/128.png" width="72" height="72" alt="NeuralFeed logo"></p>

<h1 align="center">NeuralFeed</h1>

<p align="center"><b>See where your attention goes on your computer, and take it back. Recorded on your device, never sent anywhere.</b></p>

<p align="center">
  <a href="https://github.com/Sbrvl/neural-feed/actions/workflows/extension.yml"><img alt="extension CI" src="https://github.com/Sbrvl/neural-feed/actions/workflows/extension.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/Sbrvl/neural-feed/actions/workflows/ui.yml"><img alt="ui CI" src="https://github.com/Sbrvl/neural-feed/actions/workflows/ui.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/Sbrvl/neural-feed/actions/workflows/desktop.yml"><img alt="desktop CI" src="https://github.com/Sbrvl/neural-feed/actions/workflows/desktop.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/Sbrvl/neural-feed/actions/workflows/gitleaks.yml"><img alt="gitleaks CI" src="https://github.com/Sbrvl/neural-feed/actions/workflows/gitleaks.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Platforms: macOS and Chrome MV3" src="https://img.shields.io/badge/platforms-macOS%20%7C%20Chrome%20MV3-lightgrey">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6">
  <img alt="Rust 2024" src="https://img.shields.io/badge/Rust-2024-b7410e">
  <img alt="No network calls" src="https://img.shields.io/badge/network%20calls-0-brightgreen">
</p>

NeuralFeed is a Chrome extension and a macOS menu bar app that measure how your time on screen is spent: which feeds and sites, which apps, and how much of it was real work. Screen-time tools count minutes per app; NeuralFeed asks better questions. How much of your day was writing, deep reading or learning? How long were your unbroken stretches? How much of your feed did you choose, and how much did an algorithm choose for you? It answers on your machine, with no server and no account, and then gives you tools to change the answer.

![The extension's dashboard: a week with its active share, modes, focus blocks and feed time](docs/images/extension-week.webp)

<sub>Every screenshot here is synthetic data: the extension's are taken by the end-to-end suite, which seeds five weeks of generated data into a real Chromium build (`extension/e2e/dashboard.e2e.ts`).</sub>

## Contents

- [What it does](#what-it-does)
- [How it works](#how-it-works)
- [Privacy model](#privacy-model)
- [The numbers](#the-numbers)
- [Engineering highlights](#engineering-highlights)
- [Quickstart](#quickstart)
- [Repository map](#repository-map)
- [Docs](#docs)
- [Status and roadmap](#status-and-roadmap)
- [Contributing, security and license](#contributing-security-and-license)

## What it does

### The Chrome extension

- **Measures feeds in depth.** On YouTube, TikTok, Instagram, LinkedIn, X and Reddit it follows the one post in focus and records its format, who chose it (followed, suggested, sponsored or searched) and how long you stayed.
- **Measures every other site lightly**, if you allow it: the registrable domain, its category, and time per mode (create, deep read, learn, scroll, watch, communicate, other).
- **Classifies topics on the device.** Post and article text goes through a 5.5 MB embedding model bundled with the extension into one of 24 topics, then the text is dropped.
- **Focus tools**: block a site, give it a daily limit or a schedule, and run a focus timer that blocks chosen sites.
- **Feature blocks** hide one part of a platform while the rest keeps working: YouTube Shorts, home feed or comments, Instagram Reels or Explore, TikTok For You, X For you or Explore, Reddit Popular or r/all, the LinkedIn feed. Messages, search and profiles stay usable.
- **Reminders and nudges**: goals, reminders, an evening wrap-up and a Sunday readout, at most one notification per 10 minutes.
- **A dashboard** with Today, Week, Feeds, Sites, Limits and Settings, plus a share card.

### The Mac app

- **Records the app in front, by name**, once a second, with its category and mode (Visual Studio Code is Work / Create, Preview is Long-form / Deep read). About 200 apps are mapped; you can add your own.
- **Leaves idle time out.** After 60 seconds without input nothing counts, except a video player that keeps the display awake. Sleep, a locked screen and another user's session stop recording.
- **Links with Chrome over native messaging**, so the browser's sites and feed sessions appear next to your apps, and browser time is counted once.
- **Lives in the menu bar**: a panel with today by mode, a focus timer, and pause for 1 hour.
- **Keeps history** in a window with Today, Week (step back week by week), Sites and apps, Feeds and Limits. Spans are kept 30 days; daily rollups until you delete them.
- **Focus sessions** hide the apps on your distraction list (never quit them, so no work is lost) and block chosen sites in Chrome.

| Today in the extension                                                                                                                          | Feeds: who chose what you saw                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| ![Today: active share, the day as a strip of modes, focus blocks, switches, chosen for you and after bedtime](docs/images/extension-today.webp) | ![Feeds: chosen for you, feed time, quick skips, longest session, and each platform](docs/images/extension-feeds.webp) |

| Limits: site rules, focus timer and feature blocks                                                                                          | The Mac app                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| ![Limits: focus timer, site rules, and per-platform feature switches such as Hide Shorts and Hide Reels](docs/images/extension-limits.webp) | ![The Mac app window: today's active share and modes across apps, with Chrome connected](docs/images/mac-today.webp) |

## How it works

```mermaid
flowchart LR
  subgraph Chrome["Chrome extension (MV3)"]
    CS["Content scripts<br/>platform adapters, attention tracker"]
    SW["Service worker<br/>ingest, topic classifier, rollups, nudges"]
    DB[("IndexedDB<br/>raw records 30 days, daily rollups")]
    DNR["declarativeNetRequest<br/>site rules, feature blocks"]
    CS -- "event batches" --> SW
    SW --> DB
    SW --> DNR
  end
  subgraph Mac["Mac app (Tauri 2)"]
    HOST["Native messaging host"]
    CORE["Rust core<br/>recorder, focus, settings"]
    SQL[("SQLite<br/>app spans, rollups, browser config")]
    UIW["Window and menu bar panel"]
    CORE --> SQL
    HOST <--> SQL
    SQL --> UIW
  end
  SW <-- "native messaging, protocol v1" --> HOST
```

**Content scripts.** A content script runs only on sites you granted. On a feed, a platform adapter reads the page (one folder per platform, tested against saved HTML fixtures) and the attention tracker decides which post is in focus each second. A second counts when the tab is visible, the window is focused, and there was input in the last 60 seconds or a video is playing. Each counted second belongs to exactly one mode and, on a feed, one post, so no total can exceed real time. Events go to the service worker in batches of at most 50, every 5 seconds and when the page hides.

**Service worker.** It checks every batch against the page that sent it (a YouTube batch must come from YouTube, every domain must be the page's own, no event from the future or past retention), drops sensitive categories, classifies any text into a topic and throws the text away. It also runs alarms for reminders, nudges and the bridge to the Mac app.

**IndexedDB and rollups.** Raw records (posts, impressions, sessions, visits) are kept 30 days. A day runs from 04:00 to 04:00 local time. Daily rollups hold only sums, histograms and lists per day and scope, stamped with the scoring version, so any range of days is a sum and every metric reads rollups only. Closed days are frozen; today is recomputed from raw data.

**declarativeNetRequest.** Site blocks, limits, schedules, the focus timer and URL-level feature blocks are Chrome rules, so they work even when the service worker is asleep. Blocked pages redirect to a block page with an override after a pause. Feature blocks that live inside a single-page app are also caught in the page.

**Native messaging.** Every 2 minutes, after edits and while the dashboard is open, the extension starts a short session with the Mac app's host (the same binary): `hello`, pull the app's unacknowledged spans, send its own rollups and per-day site and feed totals, and sync settings, site rules and feature blocks by revision. The host lives 20 to 50 ms per session. Nudges go to the Mac app while it is connected.

**Rust core.** `desktop/core` has no UI: the recorder (frontmost app and idle time from macOS, turned into spans), the app catalogue, focus sessions, settings, and the protocol. It needs no macOS permission: the frontmost app and the time since last input are available without Accessibility or Input Monitoring.

**SQLite.** One local database holds app spans, the rollups the extension sends, and browser config. The window and menu bar panel are React screens from the shared `ui` package, fed by the same metric functions in `packages/core` that the extension uses.

The full module map and rules are in [docs/architecture.md](docs/architecture.md); the Mac app and the protocol in [docs/desktop.md](docs/desktop.md).

## Privacy model

There is no server, account, analytics or telemetry. Neither part makes a network request: the topic model is bundled, and site icons come from Chrome's own favicon cache.

| Stays on your computer                                                                                     | Never stored                                                                       |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| The registrable domain of a site (`example.com`), its category and time per mode                           | URLs, paths, page titles, page or post text, search terms                          |
| For feed posts: platform, format, who chose it (followed, suggested, sponsored, searched), topic and dwell | What you type: keystrokes are counted, never captured; password fields are ignored |
| Creators in rollups as a hash of platform and handle                                                       | Raw handles outside the extension's 30-day records                                 |
| In the Mac app: the app in front, its category and mode, with start and end times                          | Window titles, document names, screen contents                                     |

**Permissions the extension asks for, and why**

| Permission                               | Why                                                                  |
| ---------------------------------------- | -------------------------------------------------------------------- |
| `storage`, `alarms`                      | Settings, and timers for rollups, reminders and sync                 |
| `scripting`                              | Registers content scripts at run time, only on the sites you granted |
| `notifications`                          | Reminders and nudges                                                 |
| `favicon`                                | Site icons from Chrome's cache, never fetched                        |
| `declarativeNetRequestWithHostAccess`    | Site rules and feature blocks, only on hosts you granted             |
| Optional: each of the six platforms      | Asked for one at a time, when you turn that feed on                  |
| Optional: `https://*/*` and `http://*/*` | Only for the "whole browser" scope                                   |
| Optional: `nativeMessaging`              | Only when you connect the Mac app                                    |

- **Incognito windows are never tracked** (`incognito: not_allowed`).
- **Sensitive categories are excluded by default**: banking, health and adult sites are dropped before storage. You can exclude any domain or app.
- **LinkedIn is read-only**: the extension never changes its pages, it only blocks URLs.
- **Delete everything** from either app; the extension's delete clears records, rules, alarms and settings (an end-to-end test checks it).

Full policy: [docs/privacy.md](docs/privacy.md). Decisions behind it: D22, D34 and D35 in [docs/decisions.md](docs/decisions.md).

## The numbers

| Number            | Definition                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Active share      | Share of your time on screen spent writing, deep reading or learning.                                                     |
| Focus blocks      | Stretches of 25 minutes or more of those activities, with no break longer than a minute.                                  |
| Switches per hour | Changes of site or activity that hold for at least 30 seconds, per hour on screen.                                        |
| Chosen for you    | Share of feed time on posts you did not follow or search for. Posts whose source could not be read are left out entirely. |
| Quick skips       | Share of feed posts you moved past within 3 seconds.                                                                      |
| After bedtime     | Feed time between the bedtime you set (23:00 by default) and 04:00.                                                       |

Each number is a tested pure function in `packages/core` and returns no value, rather than zero, when its window lacks the data. NeuralFeed measures behaviour, never the brain, and compares you only with your own past. Formulas, thresholds, the reasoning behind them and what the numbers cannot tell you: [docs/methodology.md](docs/methodology.md).

## Engineering highlights

- **1,161 automated tests**, all passing: 1,051 Vitest tests across the four TypeScript packages (`packages/core` 224, `ui` 152, `extension` 644, `desktop/app` 31) and 110 Rust tests in `desktop/` (104 in `desktop/core`, 6 in `desktop/app/src-tauri`).
- **Property tests.** 13 test files use fast-check, with 31 properties over invariants such as "items never get more time than was attended", "every day starts at local 04:00, daylight saving or not", and rollup merging being commutative and associative.
- **End-to-end tests** run the built extension in Chromium with Playwright: the block page through its dynamic URL, an in-page feature block, every dashboard route checked with axe, and delete everything.
- **A contract test** (`extension/src/bridge/contract.test.ts`) runs the extension's side of the bridge against the real Rust native host binary and fails if a session's host lives 5 seconds or more.
- **Performance budgets, measured.** The Mac app with its window closed uses 0.05% CPU (budget 0.3%) and 74 to 77 MB of memory (budget 80 MB). The shared UI package is 64.8 kB gzipped, after dropping a 45 kB animation library for CSS. Numbers and methods: [docs/performance.md](docs/performance.md).
- **Strict types everywhere**: TypeScript `strict` in every package, zod schemas on every message and stored record, and `clippy -D warnings` on the Rust.
- **A pure core.** `packages/core` cannot import browser, storage, UI or Node APIs; its ESLint config and `tsconfig` enforce it, so the same metrics run in the extension and the Mac app.
- **Zero network calls**, by design and by grep: the only `fetch` loads the topic model bundled in the extension package, so no request leaves the machine. No XHR or WebSocket in shipped code, and no HTTP client in the Rust.
- **48 recorded decisions** in [docs/decisions.md](docs/decisions.md), each with the alternatives and why, including the ones that were reversed.

## Quickstart

There is no store listing or signed download yet, so you build both parts from source.

### Prerequisites

| Tool                     | Version                                                         | Used for                       |
| ------------------------ | --------------------------------------------------------------- | ------------------------------ |
| Node.js                  | 22 or later                                                     | Everything in TypeScript       |
| pnpm                     | 11.25 (pinned in `package.json`; `corepack enable` picks it up) | The workspace                  |
| Chrome                   | 126 or later                                                    | The extension (any desktop OS) |
| macOS                    | 11 or later                                                     | The Mac app                    |
| Rust                     | 1.85 or later, through [rustup](https://rustup.rs)              | The Mac app                    |
| Xcode Command Line Tools | `xcode-select --install`                                        | The Mac app's linker and SDK   |

### 1. The extension

```sh
git clone https://github.com/Sbrvl/neural-feed.git
cd neural-feed
pnpm install
pnpm --filter ./extension build     # writes extension/.output/chrome-mv3
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `extension/.output/chrome-mv3` (Finder hides folders starting with a dot: press **Cmd+Shift+.** in the file picker). Click the toolbar icon to open the dashboard and turn on the feeds you want under **Feeds** or **Settings**; Chrome asks for each site. After a rebuild, press reload on the extension's card.

### 2. The Mac app

```sh
cd desktop/app
pnpm tauri build --bundles app      # writes desktop/target/release/bundle/macos/NeuralFeed.app
```

Move `NeuralFeed.app` to `/Applications`. It is unsigned, so open it the first time with right-click, **Open**. For development, `pnpm tauri dev` runs it with hot reload.

If linking fails with `unknown architecture` in a `.tbd` file, your Command Line Tools have an SDK newer than your Rust linker understands. Point `SDKROOT` at an older one from `ls /Library/Developer/CommandLineTools/SDKs`, for example `SDKROOT=/Library/Developer/CommandLineTools/SDKs/MacOSX26.sdk pnpm tauri build --bundles app`.

### 3. Connect them

Chrome starts the Mac app as a native messaging host only if a manifest allows your extension's id, and an unpacked extension's id depends on the folder it was loaded from. The app writes the manifest for you:

1. In the extension's dashboard, open **Settings**, click **Connect the Mac app** and allow the permission. Click **Copy** next to the **Extension ID** it shows.
2. In the Mac app, open **Settings** (Cmd+,), **Chrome**, paste the id into **Extension ID** and click **Connect**. First run's Chrome step has the same field. The app writes the manifest for Chrome, and for Chrome Beta, Canary, Chromium, Brave and Edge when they are installed, and lists where it went.
3. Reload the extension on `chrome://extensions`.

Within 2 minutes the app's sidebar shows **Chrome connected**. Uninstall steps are in [docs/desktop.md](docs/desktop.md).

### Checks

Run from the repository root unless noted.

| What                                                    | Command                                                                                                                                                                                                                            |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, types and unit tests (every package)              | `pnpm lint && pnpm typecheck && pnpm test` (`pnpm coverage` for coverage)                                                                                                                                                          |
| End-to-end tests in Chromium                            | `cd extension && pnpm exec playwright install chromium && pnpm e2e` (`SHOTS=1 pnpm e2e` also writes screenshots to `extension/.output/e2e-screens`)                                                                                |
| Rust format, lint and tests (build `desktop/app` first) | `cd desktop/app && pnpm build && cd .. && cargo fmt --all --check && cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked`                                                            |
| Contract test against the real Rust host                | `cd desktop && cargo build -p neuralfeed-desktop-core --bin neuralfeed-native-host`, then `cd extension && NEURALFEED_NATIVE_HOST=../desktop/target/debug/neuralfeed-native-host pnpm exec vitest run src/bridge/contract.test.ts` |
| Live-site checks that need a person                     | [docs/manual-testing.md](docs/manual-testing.md)                                                                                                                                                                                   |

A pre-commit config runs gitleaks against committed secrets. GitHub Actions runs the same jobs on every pull request (`.github/workflows/`).

## Repository map

| Path                              | What it is                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [`extension/`](extension)         | Chrome MV3 extension: adapters, tracker, ingest, storage, classifier, focus tools, nudges, bridge, dashboard (WXT, React) |
| [`packages/core/`](packages/core) | `@neuralfeed/core`: schemas, day keys, rollups and every metric as pure TypeScript (zod, fast-check)                      |
| [`ui/`](ui)                       | `@neuralfeed/ui`: design tokens, primitives, charts and the screens both apps render (React, Radix)                       |
| [`desktop/`](desktop)             | The Mac app: `core` is the Rust library and native host, `app` the Tauri 2 shell and its React windows                    |
| [`scripts/`](scripts)             | Build-time tools: the topic model and its evaluation, the site category list, the Public Suffix List                      |
| [`design/`](design)               | The clickable design prototype and its reference screenshots                                                              |
| [`docs/`](docs)                   | Spec, decisions, architecture, methodology, privacy, performance, evaluations, manual tests                               |

## Docs

| Doc                                                                        | What is in it                                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [Product spec](docs/superpowers/specs/2026-12-19-attention-diet-design.md) | What NeuralFeed 3 is and why, including the performance budgets          |
| [Architecture](docs/architecture.md)                                       | Modules, what each may import, data flow and the rules between them      |
| [Mac app](docs/desktop.md)                                                 | What it records, focus, macOS permissions, the native messaging protocol |
| [Methodology](docs/methodology.md)                                         | Every metric, its formula and its limits                                 |
| [Privacy](docs/privacy.md)                                                 | What is stored, for how long, and what never is                          |
| [Decisions](docs/decisions.md)                                             | D1 to D48, with alternatives and reasons                                 |
| [Performance](docs/performance.md)                                         | Budgets and measurements                                                 |
| [Topic classifier evaluation](docs/evals.md)                               | How the on-device model was chosen, trimmed and scored                   |
| [Design system](docs/design/system.md)                                     | Type, colour, components and wording rules                               |
| [Manual testing](docs/manual-testing.md)                                   | Checks on live sites that automated tests cannot do                      |
| [Blockers](docs/blockers.md)                                               | What needs the maintainer                                                |

## Status and roadmap

**Working today**

- Tracking on the six feeds and, if you allow it, every site, with modes, categories and on-device topics.
- The extension's dashboard, focus tools, feature blocks on all six platforms (LinkedIn by URL only), reminders and nudges.
- The Mac app: app recording, the window and menu bar panel, focus sessions, Settings, first run, and sync with the extension.

**Not done yet**

- The Mac app is unsigned and not notarised, so macOS warns on first open, and there is no download, only a build from source.
- No Chrome Web Store listing.
- No toolbar popup or onboarding in the extension: the icon opens the dashboard, and sites are granted from it.
- Topics are English only.
- Feed detection breaks when a platform changes its page. Each platform's adapter is one folder with fixture tests, so a fix stays small.
- The app is built and tested only for macOS and Linux, in CI. On Linux it runs but records nothing; Windows is not built.
- Not measured yet: window open to numbers in the Mac app (300 ms budget), and the rollup rebuild time.

## Contributing, security and license

- Contributions are welcome: read [CONTRIBUTING.md](CONTRIBUTING.md) first.
- Report vulnerabilities privately through the repository's **Security** tab, **Report a vulnerability**. Details in [SECURITY.md](SECURITY.md).
- The code is under the [MIT License](LICENSE). The extension bundles third-party data and a model under their own terms, listed in [NOTICE](NOTICE): **potion-base-8M** by Minish Lab (MIT) with the BAAI/bge-base-en-v1.5 tokenizer vocabulary (MIT), the **UT1 web categorisation lists** by Université Toulouse Capitole (CC BY-SA 4.0) filtered with the **Chrome UX Report top-million list** (CC BY 4.0), and the **Public Suffix List** (MPL 2.0).

<p align="center"><img src="extension/public/icon/128.png" width="72" height="72" alt="NeuralFeed logo"></p>

<h1 align="center">NeuralFeed</h1>

<p align="center">See where your attention goes on your computer: feeds, sites and Mac apps. Recorded on your device, never sent anywhere.</p>

NeuralFeed is a Chrome extension and a macOS menu bar app that measure how your time on screen is spent. It reports the share of your active time that went to writing, deep reading or learning (**active share**), unbroken stretches of that work (**focus blocks**), how often you change site or activity (**switches**), how much of your feed time went to posts you did not follow or search for (**chosen for you**), posts you moved past within 3 seconds (**quick skips**) and screen time **after bedtime**. It also lets you act on what you see: block a site or give it a daily limit, hide one feed feature such as Instagram Reels, YouTube Shorts or the LinkedIn feed while the rest of the site (messages, search, profiles) keeps working, set reminders and nudges, and run focus sessions that block chosen sites in Chrome and hide distracting apps on the Mac. It measures behaviour, never the brain, and compares you only with your own past.

![The extension's dashboard: a week with its active share, modes, focus blocks and feed time](docs/images/extension-week.webp)

## Contents

- [Screenshots](#screenshots)
- [How it works](#how-it-works)
- [Privacy model](#privacy-model)
- [What the numbers mean](#what-the-numbers-mean)
- [Quickstart: install and run from source](#quickstart)
- [Development](#development)
- [Status and roadmap](#status-and-roadmap)
- [License and acknowledgements](#license-and-acknowledgements)

## Screenshots

The extension screenshots come from the end-to-end test suite, which seeds five weeks of synthetic data into a real Chromium build (`extension/e2e/dashboard.e2e.ts`). The Mac screenshot is a release build run under a temporary home folder with sample data.

| Today in the extension                                                                                                                          | Feeds: who chose what you saw                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| ![Today: active share, the day as a strip of modes, focus blocks, switches, chosen for you and after bedtime](docs/images/extension-today.webp) | ![Feeds: chosen for you, feed time, quick skips, longest session, and each platform](docs/images/extension-feeds.webp) |

| Limits: site rules, focus timer and feature blocks                                                                                          | The Mac app                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| ![Limits: focus timer, site rules, and per-platform feature switches such as Hide Shorts and Hide Reels](docs/images/extension-limits.webp) | ![The Mac app window: today's active share and modes across apps, with Chrome connected](docs/images/mac-today.webp) |

## How it works

NeuralFeed has three parts that share one TypeScript core:

- **The Chrome extension** (`extension/`) is the browser sensor and blocker. A content script runs only on sites you granted, works out which second belongs to which activity, and sends batches to the service worker, which validates, classifies and stores them in IndexedDB and rolls them up per day. It also applies site rules and feature blocks with `declarativeNetRequest`, and serves the dashboard.
- **The Mac app** (`desktop/`, Tauri 2 and Rust) is the home. A Rust recorder samples the frontmost app once a second, stores spans in SQLite, and acts as Chrome's native messaging host, so the extension can hand it rollups and settings. Its window shows the whole day: apps and Chrome together, with browser time counted once.
- **The shared code**: `packages/core` (`@neuralfeed/core`) holds the schemas, day boundaries, rollups and every metric as pure functions; `ui` (`@neuralfeed/ui`) holds the design system and the screens both apps render.

```mermaid
flowchart LR
  subgraph Chrome["Chrome extension (MV3)"]
    CS["Content script<br/>platform adapters (6 feeds)<br/>attention tracker"]
    SW["Service worker<br/>validate batch, topic classifier,<br/>rollups, nudges"]
    DB[("IndexedDB<br/>raw records 30 days<br/>daily rollups")]
    DNR["declarativeNetRequest<br/>site rules, feature blocks,<br/>focus timer"]
    DASH["Dashboard page"]
    CS -- "event batches<br/>(text dropped after classifying)" --> SW
    SW --> DB
    SW --> DNR
    DB --> DASH
  end
  subgraph Shared["Shared TypeScript"]
    CORE["packages/core<br/>schemas, time, rollups, metrics"]
    UI["ui<br/>tokens, charts, screens"]
  end
  subgraph Mac["NeuralFeed for Mac (Tauri 2)"]
    REC["Rust recorder<br/>frontmost app, 1 Hz"]
    HOST["Native messaging host<br/>(same binary)"]
    SQL[("SQLite<br/>app spans, rollups,<br/>browser config")]
    WIN["Window and menu bar panel"]
    REC --> SQL
    HOST <--> SQL
    SQL --> WIN
  end
  SW <-- "native messaging, protocol v1<br/>hello, pull/ack, rollups, activity,<br/>config, notify, wipe" --> HOST
  CORE -.-> SW
  CORE -.-> WIN
  UI -.-> DASH
  UI -.-> WIN
```

**From a second on screen to a number.** A second counts when the tab is visible, the window focused, and there was input in the last 60 seconds or a video is playing. Each counted second belongs to exactly one mode (create, deep read, learn, scroll, watch, communicate, other) and, on a feed, to the one post in focus, so no total can exceed real time. The service worker checks every batch against the page that sent it, classifies any text into one of 24 topics with a small on-device model, then drops the text. A day runs from 04:00 to 04:00 local time. Daily rollups hold only sums, histograms and lists, so any range of days is a sum; the metrics read rollups only.

**Extension and Mac app.** The extension starts a short native messaging session every 2 minutes (and after edits): it says `hello`, pulls the app's unacknowledged spans, sends its own rollups and per-day site and feed-session totals, and syncs settings, site rules and feature blocks by revision. Nudges go to the Mac app while it is connected, and to Chrome otherwise. The full protocol is in [docs/desktop.md](docs/desktop.md#the-protocol) and `desktop/core/src/native.rs`; `extension/src/bridge/contract.test.ts` runs the extension's side against the real Rust host.

More: [docs/architecture.md](docs/architecture.md) (modules and the rules between them), [docs/desktop.md](docs/desktop.md) (the Mac app), and the product spec [docs/superpowers/specs/2026-12-19-attention-diet-design.md](docs/superpowers/specs/2026-12-19-attention-diet-design.md).

## Privacy model

There is no server, account, analytics or telemetry. Everything stays on your computer.

| Stored                                                                                                     | Never stored                                                                       |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| The registrable domain of a site (`example.com`), its category and time per mode                           | URLs, paths, page titles, page or post text, search terms                          |
| For feed posts: platform, format, who chose it (followed, suggested, sponsored, searched), topic and dwell | What you type: keystrokes are counted, never captured; password fields are ignored |
| Creators in rollups as a hash of platform and handle                                                       | Raw handles outside the extension's 30-day records                                 |
| In the Mac app: the frontmost app, its category and mode, with start and end times                         | Window titles, document names, screen contents                                     |

- **Opt-in per site.** Each of the six feeds (YouTube, TikTok, Instagram, LinkedIn, X, Reddit) is its own optional Chrome permission; tracking every site is one more. Incognito windows are never tracked.
- **Sensitive categories are excluded by default**: banking, health and adult sites are dropped before storage. You can exclude any domain or app.
- **Short retention.** Raw records are kept 30 days; daily rollups are kept until you delete them. Delete everything from either app.
- **The model is bundled.** Topic classification runs in the service worker on a 5 MB model shipped with the extension; nothing is fetched at run time.
- **LinkedIn is read-only**: the extension never changes its pages, only blocks URLs.

Full policy: [docs/privacy.md](docs/privacy.md). Decisions behind it: D22, D34 and D35 in [docs/decisions.md](docs/decisions.md).

## What the numbers mean

| Number            | Definition                                                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Active share      | Share of your time on screen spent writing, deep reading or learning.                                                                     |
| Focus blocks      | Stretches of 25 minutes or more of one of those activities, with no break longer than a minute.                                           |
| Switches per hour | Changes of site or activity that hold for at least 30 seconds, per hour on screen.                                                        |
| Chosen for you    | Share of feed time on posts you did not follow or search for (suggested or sponsored). Posts whose source could not be read are left out. |
| Quick skips       | Share of feed posts you moved past within 3 seconds.                                                                                      |
| After bedtime     | Feed time between the bedtime you set (23:00 by default) and 04:00.                                                                       |

Every number is computed by a tested pure function in `packages/core`, with the scoring version stamped on each rollup. Thresholds, formulas, the reasoning behind them and what the numbers cannot tell you: [docs/methodology.md](docs/methodology.md).

## Quickstart

Install and run from source. There is no store listing or signed download yet, so you build both parts.

### Prerequisites

| Tool                     | Version                                                         | Used for                                                        |
| ------------------------ | --------------------------------------------------------------- | --------------------------------------------------------------- |
| macOS                    | 11 or later                                                     | The Mac app (the extension works on any desktop OS with Chrome) |
| Node.js                  | 22 (what CI uses)                                               | Everything in TypeScript                                        |
| pnpm                     | 11.25 (pinned in `package.json`; `corepack enable` picks it up) | The workspace                                                   |
| Rust                     | 1.85 or later, through [rustup](https://rustup.rs)              | The Mac app                                                     |
| Xcode Command Line Tools | `xcode-select --install`                                        | The Mac app's linker and SDK                                    |
| Chrome                   | 126 or later                                                    | The extension                                                   |

### 1. Install dependencies

```sh
git clone https://github.com/Sbrvl/neural-feed.git
cd neural-feed
pnpm install
```

### 2. Build the extension and load it in Chrome

```sh
cd extension
pnpm build          # writes extension/.output/chrome-mv3
```

WXT writes its build to `extension/.output/`, a folder Finder hides because its name starts with a dot. Either press **Cmd+Shift+.** in the file picker to show hidden folders, or copy the build to `build/` at the repository root, which git ignores and which this project uses for local builds:

```sh
cd ..
mkdir -p build
rm -rf build/NeuralFeed-extension
cp -R extension/.output/chrome-mv3 build/NeuralFeed-extension
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `build/NeuralFeed-extension` (or `extension/.output/chrome-mv3`). Click the toolbar icon to open the dashboard, and turn on the feeds you want tracked under **Feeds** or **Settings**; Chrome asks for access to each site. After a rebuild, copy again and press the reload button on the extension's card.

### 3. Build and run the Mac app

```sh
cd desktop/app
pnpm tauri build --bundles app
```

This writes `desktop/target/release/bundle/macos/NeuralFeed.app` (`pnpm tauri build` without `--bundles app` also makes a `.dmg`). Move the app to `/Applications`. It is not signed, so open it the first time with right-click, **Open**. For development, `pnpm tauri dev` runs it with hot reload.

If linking fails with `unknown architecture` in a `.tbd` file, your Command Line Tools have an SDK newer than your Rust toolchain's linker understands; point `SDKROOT` at an older SDK, for example `SDKROOT=/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk pnpm tauri build --bundles app` (`ls /Library/Developer/CommandLineTools/SDKs` lists them).

### 4. Connect the two

Chrome starts the Mac app as a native messaging host only if a manifest names the app and allows your extension's id. An unpacked extension's id depends on the folder it was loaded from, so do this once per install:

1. In `chrome://extensions`, with **Developer mode** on, copy the extension's id (32 letters).
2. Write the manifest, with your id and the path of the app you built:

   ```sh
   EXT_ID=abcdefghijklmnopabcdefghijklmnop   # your extension's id
   APP_BIN=/Applications/NeuralFeed.app/Contents/MacOS/neuralfeed-desktop
   DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
   mkdir -p "$DIR"
   cat > "$DIR/com.neuralfeed.desktop.json" <<EOF
   {
     "name": "com.neuralfeed.desktop",
     "description": "NeuralFeed desktop companion",
     "path": "$APP_BIN",
     "type": "stdio",
     "allowed_origins": ["chrome-extension://$EXT_ID/"]
   }
   EOF
   ```

   The app's Settings has no field for the id yet, so this file is written by hand. Only the extension named in `allowed_origins` may start the host.

3. In the extension's dashboard, open **Settings** and click **Connect the Mac app**, then allow the permission Chrome asks for.

Within 2 minutes the app's sidebar shows **Chrome connected**, and its window adds Chrome's sites and feed sessions next to your apps. The protocol and uninstall steps are in [docs/desktop.md](docs/desktop.md).

## Development

### Repository layout

| Path                                    | What it is                                                                                                                    | Stack                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| [`extension/`](extension)               | Chrome MV3 extension: adapters, tracker, ingest, storage, classifier, focus tools, nudges, native messaging bridge, dashboard | WXT, TypeScript, React, IndexedDB (`idb`), Playwright   |
| [`packages/core/`](packages/core)       | `@neuralfeed/core`: zod schemas, time and day keys, rollups, metrics, comparisons, readout, goals; no browser or Node APIs    | TypeScript, zod, fast-check                             |
| [`ui/`](ui)                             | `@neuralfeed/ui`: design tokens, primitives, charts and full screens behind a `DataSource` interface, used by both apps       | React, Radix, d3-shape                                  |
| [`desktop/core/`](desktop/core)         | Rust library: recorder, app catalogue, SQLite store, settings, focus, native messaging host                                   | Rust 2024, rusqlite                                     |
| [`desktop/app/`](desktop/app)           | The Mac app: Tauri shell (`src-tauri`) and its React windows (panel, window, Settings, first run)                             | Tauri 2, React, Vite                                    |
| [`scripts/`](scripts)                   | Build-time tools: the topic model and its evaluation, the site category list, the public suffix list                          | TypeScript (tsx), Python via uv for the reference model |
| [`design/prototype/`](design/prototype) | The clickable design prototype and its reference screenshots                                                                  | Vite, React                                             |
| [`docs/`](docs)                         | Spec, decisions, architecture, methodology, privacy, performance, manual tests                                                | Markdown                                                |

### Checks

Run from the repository root unless noted.

| What                                                                                                                   | Command                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint (ESLint and Prettier, every package)                                                                              | `pnpm lint`                                                                                                                                                                                                                        |
| Type check                                                                                                             | `pnpm typecheck`                                                                                                                                                                                                                   |
| Unit and component tests (Vitest, every package)                                                                       | `pnpm test` (`pnpm coverage` for coverage)                                                                                                                                                                                         |
| End-to-end tests: the built extension in Chromium (block page, in-page feature blocks, every dashboard route with axe) | `cd extension && pnpm exec playwright install chromium && pnpm e2e`                                                                                                                                                                |
| Review screenshots from the e2e run, into `extension/.output/e2e-screens`                                              | `cd extension && SHOTS=1 pnpm e2e`                                                                                                                                                                                                 |
| Contract test: the extension's bridge against the real Rust host                                                       | `cd desktop && cargo build -p neuralfeed-desktop-core --bin neuralfeed-native-host`, then `cd extension && NEURALFEED_NATIVE_HOST=../desktop/target/debug/neuralfeed-native-host pnpm exec vitest run src/bridge/contract.test.ts` |
| Rust format, lint and tests (build `desktop/app` first with `pnpm build`, since the app embeds it)                     | `cd desktop && cargo fmt --all --check && cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked`                                                                                       |
| Live-site checks that need a person and logged-in accounts                                                             | [docs/manual-testing.md](docs/manual-testing.md)                                                                                                                                                                                   |

The same jobs run in GitHub Actions (`.github/workflows/`), and a pre-commit config runs gitleaks against committed secrets.

### Performance budgets

The spec sets budgets for every part (section 18 of the [spec](docs/superpowers/specs/2026-12-19-attention-diet-design.md)): for example at most 60 kB gzipped for the content script, 150 kB per dashboard route, 300 ms from opening the dashboard to numbers, and for the Mac app at most 0.3% idle CPU and 80 MB of memory with the window closed. Measurements, how each was taken and the choices they led to are in [docs/performance.md](docs/performance.md). Today the contract test enforces the native host's lifetime per sync; the others are measured by hand and recorded there.

### Design and decisions

- Design system (type, colour, components, wording rules): [docs/design/system.md](docs/design/system.md). The prototype in `design/prototype` shows it on every screen.
- Every product and technical decision, with the alternatives and why: [docs/decisions.md](docs/decisions.md) (D1 to D48).
- Contributing and commit conventions: [CONTRIBUTING.md](CONTRIBUTING.md).

## Status and roadmap

**Working today**

- Tracking on the six feeds and, if you allow it, every site, with modes, categories and on-device topics.
- The extension's dashboard: Today, Week, Feeds, Sites, Limits, Settings and a share card.
- Focus tools: site blocks, daily limits and schedules, feature blocks on all six platforms (LinkedIn by URL only, the others also inside the page), a focus timer, reminders and nudges.
- The Mac app: app recording, the window and menu bar panel, focus sessions that hide distracting apps, Settings, first run, and sync with the extension.

**Not done yet**

- No toolbar popup or onboarding in the extension: the icon opens the dashboard, and sites are granted from it.
- The rollup rebuild budget (150 ms for a heavy day) is checked only in a Node benchmark so far; it isn't measured in Chrome yet.
- The Mac app is unsigned and not notarised, so macOS warns on first open; there is no download, only a build from source.
- Connecting the Mac app to Chrome needs the native messaging manifest written by hand (step 4 of the quickstart): the app's Settings has no field for the extension id.
- No Chrome Web Store listing.
- Topics are English only, and feed detection breaks when a platform changes its page; each platform's adapter is one folder with fixture tests.
- Windows and Linux builds of the app compile but record nothing.

What needs the maintainer is tracked in [docs/blockers.md](docs/blockers.md).

## License and acknowledgements

The code is under the [MIT License](LICENSE). The extension bundles third-party data and a model under their own terms, listed in [NOTICE](NOTICE):

- **potion-base-8M** by Minish Lab (MIT), trimmed and quantised for the topic classifier, with the BAAI/bge-base-en-v1.5 tokenizer vocabulary (MIT).
- **UT1 web categorisation lists** by Université Toulouse Capitole (CC BY-SA 4.0), filtered with the **Chrome UX Report top-million list** (CC BY 4.0).
- **Public Suffix List** (MPL 2.0) for registrable domains.

Security reports: [SECURITY.md](SECURITY.md).

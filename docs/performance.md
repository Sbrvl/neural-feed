# Performance

NeuralFeed runs all day, so it must be fast and cost almost nothing (spec section 18, D45). Every
budget below has an automated check in `.github/workflows/perf.yml`; exceeding one fails CI
unless this file records a reason. Baselines live in `perf/baselines.json`; each run writes its
numbers to `perf/results/` (not committed, uploaded as the `perf-results` CI artifact).

Measured on 2026-12-19. "Local" is an Apple-silicon MacBook; "CI" is GitHub's `ubuntu-latest`
(`macos-latest` for the Mac app).

## How to run

| Check | Command |
|---|---|
| Bundle sizes | `pnpm --filter neuralfeed-extension zip && node scripts/perf/size.mjs` (`--update` rewrites the size baselines) |
| Benches | `pnpm --filter neuralfeed-extension bench` (`bench:update` rewrites the bench baselines) |
| Content-script trace | `cd extension && pnpm e2e:perf` |
| Mac app | `cd desktop && cargo bench -p neuralfeed-desktop-core` and `cargo test -p neuralfeed-desktop-core timer_slack` |
| Mac app energy | Manual, [manual-testing.md](manual-testing.md#desktop-app-macos), step 14 |

Baselines are recorded locally (`pnpm bench:update`), on the machine where the checks run. A
bench fails when its budget statistic is over budget, or when its median is over the baseline
median by more than 20% and more than 0.05 ms: the median, because the tail is noisy, and the
floor, because a 0.02 ms median moves more than 20% with timer noise. A bench test that fails is
run up to twice more, so one slow run on a busy machine doesn't fail it. Sizes are compared with their baseline for the
record only; the budget is what fails.

## Budgets and measurements

| Area | Budget | Check | Local | CI |
|---|---|---|---|---|
| Content script | ≤ 60 kB gzipped | size.mjs | 24.5 kB | 24.6 kB |
| Content script while scrolling | no task ≥ 50 ms; ≤ 2 ms per scroll or mutation burst | perf.e2e.ts | longest 31.0 ms (Readability, idle); worst burst 1.8 ms | not run yet |
| Readability | only when idle, never on feeds, skipped above 15,000 elements | unit tests in `tracking/` | | |
| Ingest | p95 ≤ 20 ms per 50-event batch, no model load | ingest.bench.ts | p95 4.5 ms, median 3.9 ms | p95 7.0 ms, median 3.9 ms |
| Rollup rebuild | ≤ 150 ms for a 20k-impression day (median) | rollup.bench.ts (fake-indexeddb); idb.e2e.ts (Chrome reads, not gated) | first rebuild median 94 ms, again 64 ms; in Chrome the reads alone take 351 ms, and 219 ms again: **over budget** | median 179 ms, p95 243 ms (before the creator-hash fix) |
| Classifier | ≤ 1 ms per text once loaded (median) | classifier.bench.ts | median 0.020 ms, p95 0.072 ms | median 0.031 ms, p95 0.100 ms |
| Extension pages (dashboard, block page) | ≤ 150 kB JS gzipped per page | size.mjs | block page 147.7 kB | 147.7 kB |
| Popup | ≤ 80 kB gzipped | size.mjs, once `popup.html` exists | no popup yet | |
| Extension package | ≤ 9 MB zipped | size.mjs | 5.75 MB | 5.74 MB |
| Mac sampler tick | p95 ≤ 1 ms (3 ms a tick at 1 Hz would be the whole 0.3% idle-CPU budget) | benches/sampler.rs | median 34 µs, p95 47 µs | not run yet |
| Mac sampler wake-ups | 1 Hz with timer tolerance | `timer_slack` test: the recorder thread runs at utility QoS | passes | not run yet |
| Native messaging | rollup sync for one day ≤ 50 ms; messages < 1 MB | benches/sync.rs; `MAX_MESSAGE_BYTES` tests in `native.rs` | p95 0.25 ms, 30 kB | not run yet |
| Mac app idle CPU and memory | ≤ 0.3% CPU over 1 min; ≤ 80 MB resident, window closed | manual (Activity Monitor) | not measured yet | |

Not checked yet, because the surfaces are still being built: dashboard first paint (≤ 300 ms),
interactions (≤ 100 ms) and strip scrub (60 fps), popup open-to-numbers (≤ 150 ms), and route
JS of the Mac window. The size check already covers every extension page and the popup as soon
as they are built.

## Methods

**Sizes.** `scripts/perf/size.mjs` gzips (level 9) each built content script, and for each
extension page the scripts and `modulepreload` chunks its HTML loads, so lazy chunks (charts) are
not counted. The zip is measured as built by `wxt zip`. kB is 1,000 bytes.

**Benches.** `vitest bench` with fake-indexeddb, one file at a time:
- *Ingest:* `createIngest` with a stub classifier (no model load), each run a new batch of a page
  event, 24 items with their impressions and one activity event, 200 runs.
- *Rollup rebuild:* `rebuildDay` over a day of 20,000 impressions of 12,000 items from 400
  creators, in 200 sessions and visits, 20 runs. The first rebuild runs each time on a new
  connection; the second bench rebuilds the same day again, as the current day is every 30 s.

**IndexedDB in Chrome.** `extension/e2e/idb.e2e.ts` writes the same day into Chrome's own
IndexedDB, with the extension's stores and indexes, and times the two reads a rebuild makes
(median of 11), and the same impressions stored as one record per session.
- *Classifier:* the packaged model, loaded once before timing, classifying the evaluation texts in
  turn, 1,000 runs.

**Scroll trace.** `extension/e2e/perf.e2e.ts` loads the e2e build (granted every https site)
under the Whole browser scope, so the tracker is registered the way users get it. For each of the
six fixture feeds (each fixture repeated 40 times, growing by one more copy when the reader nears
the end, as infinite feeds do) and a 10,000-element article, it wheels down 120 px every 50 ms for
10 s under a CDP trace. Content-script time is the outermost `FunctionCall` and `EvaluateScript`
events from `content-scripts/`, summed per task. Idle callbacks (the Readability measure) and the
script's first evaluation answer to the 50 ms rule only; every other task to the 2 ms rule.

**Mac app.** Both benches use `harness = false` and `Instant`, so no bench framework is
added. The sampler bench times 2,000 ticks of the real system queries
(`NSWorkspace`, `CGEventSource`, `IOPMCopyAssertionsStatus`), classification and the
sessionizer. The sync bench handles a `rollups` message for all eight scopes, every list at its
cap, into SQLite on disk, 200 times.

## Findings and changes

- **Content script, 98 kB to 24.5 kB gzipped.** Two imports were most of it:
  - zod, pulled in by `@neuralfeed/core/domain` for a few constants and `hashHandle`, and by the
    batcher's per-event check. The constants now live in `@neuralfeed/core/constants` (no zod),
    and ingest drops malformed events one by one instead of the batcher.
  - The Public Suffix List (153 kB raw), pulled in by `registrableDomain`. The tracker now sends
    the page host, and ingest, which checks it against the sending tab anyway, reduces it to the
    registrable domain before anything is stored. Nothing stored changed.
  - Left as is: Readability (34 kB raw, about 11 kB gzipped, under the 20 kB rule) and the six
    adapters in one bundle (about 5 kB gzipped). Splitting the bundle per platform or loading
    Readability on demand would save little now that the budget has room.
- **Rollup rebuild, 300 ms to 92 ms locally.** One IndexedDB request per item was most of a heavy
  day. Items first seen that day now come in one ranged read of the `byFirstSeen` index, and only
  older items one by one. Hashing every impression's creator was then two thirds of the fold;
  each creator is now hashed once per build.
- **Items kept between rebuilds of a day.** The current day is rebuilt every 30 s while the user
  scrolls, and items never change once stored, so the last rebuilt day's items stay in memory and
  only items not seen yet are read. That saves the 132 ms items read in Chrome, and 94 to 64 ms in
  the bench, on every rebuild but the first.
- **Mac sampler.** The recorder slept on a default-QoS thread, so macOS could not coalesce its
  wake-ups. It now runs at utility QoS, which gives its timers a tolerance.

## Close to budget

- **Rollup rebuild in Chrome: over budget.** fake-indexeddb costs about 2.5 µs a record; Chrome's
  IndexedDB costs about 11. In Chrome, reading a 20,000-impression day through the `byDay` index
  takes 219 ms and its 12,000 items 132 ms, so a first rebuild is about 360 ms and a later one
  about 230 ms, against 150. The fold itself is 7 ms. The cost is per record, not per byte: the same
  impressions stored as 200 records, one per session, read in 11 ms. Meeting the budget needs
  fewer records per day, which changes the storage layout (and D29's raw records), so it is left
  to a decision rather than this change. The bench numbers above are a regression check for the
  code, not a measure of the budget.
- **Block page, 147.7 of 150 kB.** It bundles zod, React DOM and the Public Suffix List through
  `focus/rules.ts` and `focus/store.ts`. Parsing its query with hand checks and checking domains
  in the background would free about 60 kB.
- **Scroll bursts.** Locally the tracker's first tick (building the item index) takes 1.2 to
  1.8 ms and an ordinary tick 0.4 to 0.7 ms, against 2 ms. A slower CI runner may go over; the
  next step is to track visible items with an IntersectionObserver instead of reading every
  item's rectangle each tick.
- **Readability on a 10,000-element page** takes 31 ms locally in an idle callback, under 50 ms,
  but a slower machine could reach it.

## UI package (`@neuralfeed/ui`), 2026-12-19

Measured with esbuild 0.28 (minified ESM, React external, gzip -9), on the whole entry point.
A route pays only for what it imports.

| Entry | Gzipped |
|---|---|
| `@neuralfeed/ui` (every primitive, icon and mark) | 64.8 kB |
| `@neuralfeed/ui/charts` (all charts with d3-scale and d3-shape) | 23.8 kB |
| `@neuralfeed/ui/styles.css` (tokens, base, components, layout; fonts not counted) | 10.5 kB |

**Choices made from these numbers.**
- **No Motion in the package.** `motion/react` added about 45 kB gzipped to every route for three
  effects: the segmented indicator, toast entry and exit, and reduced-motion detection. They are CSS
  now, on the motion tokens (`--ease-spring`, `--duration-base`, `--duration-slow`), and
  `matchMedia`. The spec rule "prefer CSS and the platform over JavaScript" decides it; D37 still
  allows Motion in a screen that needs a layout animation, loaded with that screen.
- **No value imports from `@neuralfeed/core/domain` or `rollup/clock`.** Both build zod schemas
  on import, which put about 50 kB gzipped of zod on every route. The UI copies the mode list and
  the default bedtime, and `modes.test.ts` and `charts.test.tsx` check them against the core.
- **Desktop app marks in their own module** (`marks/AppTile.tsx`), so the extension never loads them.
- **Charts are a separate entry** (`@neuralfeed/ui/charts`), so routes can load them lazily.

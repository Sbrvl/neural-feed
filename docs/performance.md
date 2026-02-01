# Performance measurements

Budgets are in the spec, section 18. Every measurement is recorded here (D45).

## Desktop bridge: sessions instead of a standing port (December 2026)

The bridge used to hold a native messaging port open for as long as the browser ran, syncing
every 30 s. Chrome keeps an extension service worker alive while it has a native port open, so
the worker never stopped, and the host process lived as long as the browser. Now each sync is a
session (connect, `hello`, sync, disconnect) on a 2 minute alarm, after changes and while the
dashboard is open; see [desktop.md](desktop.md).

| | Before (standing port) | After (sessions) |
| --- | --- | --- |
| Host process alive | 100% of browser uptime | 20 to 50 ms per session, 0.02 to 0.04% of the time with one session per 2 min |
| Service worker alive, idle browser | 100% (the port keeps it alive) | the session plus Chrome's 30 s idle timeout, at most about 25% of the time |
| Delay of an app edit reaching the extension | up to 30 s | up to 2 min, 30 s with the dashboard open |
| Delay of a local edit reaching the app | 2 s | 2 s |

How it was measured:

- **Host process lifetime**: `extension/src/bridge/contract.test.ts` spawns the real host for
  each session and times spawn to exit; it fails if a session's host lives 5 s or more. Over six
  runs on an M-series Mac (three debug, three release builds) each run's five sessions took
  18 to 54 ms, and 64 to 100 ms for the one that receives a 1.2 MB config in chunks. Before,
  the host only exited when the port closed, so its lifetime was the browser's.
- **Service worker lifetime**: Chrome stops an extension worker after 30 s without events, and an
  open native port counts as activity. Before, the port was always open; after, the worker
  stops about 30 s after each session ends unless other events (tracking, alarms) wake it. This
  is from Chrome's documented lifecycle and the code, not timed in a browser; check it with
  `chrome://serviceworker-internals` (manual-testing.md, desktop bridge step 9).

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
- **A zod-free constants module in the core.** `core/domain.ts` builds its zod schemas on import, which put
  about 50 kB gzipped of zod on every route that needed a mode list or a readout. The plain constants and
  their types now live in `core/constants.ts` (re-exported by `domain.ts`); `readout`, `compare`,
  `metrics`, `rollup/merge` and `labels` import only from there, and `constants.test.ts` keeps it so.
  `rollup/clock.ts` still uses zod, so the UI keeps its own copy of the default bedtime, checked in
  `charts.test.tsx`.
- **Desktop app marks in their own module** (`marks/AppTile.tsx`), so the extension never loads them.
- **Charts are a separate entry** (`@neuralfeed/ui/charts`), so routes can load them lazily.

## Mac app, window closed (measured 19 Dec 2026)

Release build (`cargo build --release --features tauri/custom-protocol`), MacBook, macOS 26, app onboarded with app recording on, no window open, sampled with `ps` every 5 s for 60 s after a 10 s settle:

| Measure | Budget | Measured |
| --- | --- | --- |
| Idle CPU | ≤ 0.3% | 0.05% (0.03 s of CPU in 60 s) |
| Resident memory | ≤ 80 MB | 74.3 to 77.0 MB |
| WebKit content processes started | 0 | 0 (every window is destroyed on close) |

Window open to numbers (300 ms budget) is not measured yet: it needs a timing hook in the page or UI automation. Bundle sizes from `vite build`: the panel page loads its own 2 kB chunk plus about 110 kB gzip of shared UI; the rollup builder (48 kB gzip) and schemas (28 kB gzip) load only when a day has app time the extension has not counted.

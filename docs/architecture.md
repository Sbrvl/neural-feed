# Architecture

NeuralFeed records how you spend your day on screen, on your device (D33, D44).

| Part | Runs | Responsibility |
|---|---|---|
| `extension/` | Chrome (MV3) | In-page tracking and platform adapters, ingest, IndexedDB, rollups, on-device topic classifier, site rules, feature blocks and the block page |
| `packages/core/` | Anywhere (pure TypeScript) | `@neuralfeed/core`: domain schemas, time, rollups, metrics, readout and goals, shared by the extension and the Mac app |
| `desktop/` | macOS (Tauri 2, Rust) | The Mac app: frontmost-app tracking, focus sessions, native messaging with the extension ([desktop.md](desktop.md)) |
| `service/` | Docker on any host | TRIBE v2 research service, independent of the product (D30) |

## Extension

NeuralFeed 3 (see `docs/superpowers/specs/2026-12-19-attention-diet-design.md`, section 14 for the whole-browser amendment, and D17 to D38 in `docs/decisions.md`) is built in parallel pull requests against these contracts. It covers the whole browser day: feeds in depth on six platforms, and modes and categories on every other site.

| Module | Owns | May import |
|---|---|---|
| `packages/core/` (`@neuralfeed/core`) | `domain.ts` (zod schemas and types for items, impressions, sessions, visits, daily rollups, content events and desktop app events), `constants.ts` (the limits, platform list, domain pattern and handle hash the content script needs, with no zod), `hosts.ts` (platform origins, registrable domains), `time.ts` (day keys and `dayStart` with the 04:00 rollover), `taxonomy.ts` (24 topics), `metrics/types.ts` (the five headline numbers and the Feeds drill-down) | `zod` and itself |
| `src/adapters/` | `PlatformAdapter`: reads one feed platform's DOM. No timers, observers or page changes. | `core` |
| `src/tracking/` | `AttentionTracker`: the content-side timers and observers that drive an adapter (none on other sites) and emit `ContentEvent`s | `core`, `adapters` |
| `src/storage/` | `db.ts`: IndexedDB version 4 (`items`, `impressions`, `sessions`, `visits`, `batches`, `daily`); version 4 deleted the v2 lens stores `clips` and `uploads` with their data | `core` |
| `src/background/` | `ingest`: `validateBatch` checks each batch before anything is stored | everything but `entrypoints` |
| `src/nudges/` | Goals, reminders (D42), the evening wrap-up and the Sunday readout: a typed store, DST-safe alarms, one notification per 10 minutes, the in-page card (YouTube, TikTok, Instagram, X and Reddit only; never LinkedIn), and a `Notifier` that routes to the Mac app while it is connected | `core`, `focus`, `storage` |

**`core` is pure (D27, D44).** It is a workspace package, `@neuralfeed/core`, shipped as TypeScript source (its `exports` map to `src/`, with no build step) and imported by subpath, for example `@neuralfeed/core/rollup/build`. The extension uses it today and the Mac app will run it in its webview. It runs without a browser: its ESLint config forbids browser, storage, UI and Node imports and globals, and its `tsconfig.json` has the ECMAScript library only and no ambient types. Every exported function in it has tests, with fast-check properties where there is an invariant.

**Data flow.** The content script's tracker emits `activity` events (ordered mode segments, keystroke and word counts, and a text sample on long-form pages) on every tracked site, and `item`, `impression` and `page` events on feeds. Every event and batch has an id made in the page, so retries are stored once. The batcher sends them as one `ingest` message (at most 50 events, every 5 s and on hide). The desktop companion sends `DesktopAppEvent`s over native messaging.

**Ingest.** `validateBatch` parses the batch with `BatchSchema`, then checks it against the sending page and the background clock:
- a platform batch must come from one of that platform's hosts;
- every activity host (the content script sends the page host, keeping the Public Suffix List out of the page) must reduce to the page's registrable domain, which is what gets stored;
- a malformed event is dropped on its own, so it can't sink the rest of its batch;
- no event may be ahead of the clock (more than 5 minutes) or older than the 30-day retention.

Ingest stores only the parsed output, never the raw message. Sensitive categories (banking, health, adult) are dropped before storage unless the user opts in. Item and long-form text is classified in memory and dropped.

**Days and rollups.** Times are wall-clock `Date.now()` at the event; `performance.now()` only measures durations. A day runs from 04:00 to 04:00 local time (`dayKey`), and the background splits sessions and visits at `dayStart` so each belongs to one day. Rollups hold sums, histograms and lists per `[day, scope]`, where a scope is one of the six platforms, `web` or `desktop`. Each is stamped with `SCORING_VERSION`. The current day's rollup is recomputed from raw data and closed days are frozen. Raw visits keep ordered mode segments, so switches and focus blocks can be rebuilt from 30 days of raw data after a scoring change. Metrics read rollups only.

**Rules that hold across modules.**
- Only counts and categories are stored for other sites (D34): a registrable domain, never a URL, path, title, text or keystroke.
- Post text never reaches storage (D22): `ExtractedItem.text`, `ItemSeen.text` and `PageActivityEvent.textSample` are transient, and stored records have no text field.
- Rollups store creators as `hashHandle(platform, handle)`, never as raw handles.
- Every attended tick belongs to one mode and, on feeds, one focal item, so neither sum exceeds attended time (D21, D33).
- Every focal visit is reported. Those under 1 s are fast passes: they count as items seen and quick skips, but get no impression record.

## Research service (`service/`)

The TRIBE v2 inference service is a standalone research tool for clips you provide (D30). The extension no longer records tabs or talks to it.

```mermaid
flowchart TB
  R[Request] --> A{Bearer key<br/>constant-time}
  A -->|ok| L{Rate limit}
  L -->|ok| V[Stream upload<br/>≤ 25 MB, WebM magic bytes]
  V --> D[ffprobe duration ≤ 90 s]
  D --> C{Cache hit?<br/>sha256 clip_id ‖ bytes}
  C -->|yes| OUT[AnalysisResult]
  C -->|no| Q[Bounded queue<br/>503 + Retry-After when full]
  Q --> W[Single worker]
  W --> B[Backend: tribe or mock]
  B --> SC[Scoring 2.0.0]
  SC --> OUT
```

**One worker, bounded queue.** TRIBE v2 processes one clip timeline per call and a single GPU cannot run two large models at once. A bounded queue gives back-pressure (503 with `Retry-After`) instead of timeouts. Cross-request batching would need upstream changes and would not help a one-GPU deployment, so it is not claimed.

**Backends behind a Protocol.** `MockBackend` produces deterministic synthetic predictions from the clip bytes and runs the real scoring code, which makes the whole API testable in CI without a GPU. `TribeBackend` wraps the real model.

**Upstream fixes in one place.** TRIBE v2 needs three runtime patches in some environments (transcription tool availability, device placement, thread pool). They live in `tribe_compat`, each linked to its upstream issue, applied explicitly when the backend starts, with tribev2 pinned to a commit. When upstream fixes an issue, the patch is deleted.

**Scoring is pure.** `neuralfeed.scoring` is NumPy with the atlas passed in. Tests use a synthetic atlas; production loads the Schaefer-2018 atlas once. Every response carries `scoring_version`.

**Cache.** Results only, in memory, keyed by `sha256(clip_id ‖ bytes)`, one-hour TTL. Binding the key to the client's random clip id means one user cannot learn, from response timing, that another uploaded the same clip. Its purpose is to make a retry after a client timeout return the stored result instead of running the GPU twice.

**Hardening.** Constant-time key comparison; CORS limited to configured extension origins (CORS is not authentication); ffmpeg with `-nostdin -protocol_whitelist file`, timeouts and a per-request temporary directory deleted in `finally`; generic 500 bodies with a request id; structured JSON logs that never include clip content; API docs disabled unless `DEBUG`.

## Decisions and trade-offs

Each decision, the alternatives and the reasoning are in [decisions.md](decisions.md). The most consequential for NeuralFeed 3:

- **D17** measure behaviour in feeds, not predicted brain responses; **D30** the TRIBE v2 lens leaves the extension and the service stays as a research tool.
- **D21** each attended tick belongs to one focal item, so no sum exceeds real time.
- **D22, D34** only counts and categories are stored: no URL, title, text or keystroke.
- **D23, D35** platforms and the whole browser are separate optional host permissions, with content scripts registered at runtime.
- **D44** the Mac app is the home; the extension is its browser sensor and blocker, and the core is shared.

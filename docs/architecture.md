# Architecture

NeuralFeed has two deployable parts that share one contract.

| Part | Runs | Responsibility |
|---|---|---|
| `extension/` | Chrome (MV3) | Session control, capture, clip segmentation, upload queue, local storage, UI |
| `service/` | Docker on any host | Validate clips, run the model, score, return numbers |

The contract is `/v1` (see `docs/plan.md` and the exported `service/openapi.json`). The service owns it as Pydantic models; the extension mirrors it as zod schemas and validates every response before storing it.

## Extension

```mermaid
sequenceDiagram
  participant U as User
  participant P as Popup
  participant B as Service worker
  participant C as Content script (adapter)
  participant O as Offscreen document
  participant S as Server
  U->>P: Start session (or Alt+Shift+R)
  P->>B: startSession
  B->>B: tabCapture.getMediaStreamId (user gesture)
  B->>O: captureReady(streamId)
  O->>O: getUserMedia, route audio back, start MediaRecorder
  C->>B: clipChanged
  B->>O: cut recording
  O->>B: clipRecorded(blob)
  B->>S: POST /v1/analyze (offscreen queue, backoff)
  S-->>B: AnalysisResult
  B->>B: validate (zod), store in IndexedDB
  B-->>P: analysisResult
```

**Why an offscreen document.** MV3 service workers cannot use `MediaRecorder` or `getUserMedia`. The documented path is `tabCapture.getMediaStreamId` in the worker and capture in an offscreen document with the `USER_MEDIA` reason.

**Why a typed message protocol.** String-keyed `chrome.runtime` messages drift silently. `@webext-core/messaging` gives one protocol map that the compiler checks on both ends. Every handler checks the sender (offscreen document, or a tab for content scripts).

**Why per-platform adapters.** Sites change their DOM without notice; that is the most common way feed extensions break. Each adapter implements one small interface (`matches`, `clipId`, `observe`) and has DOM-fixture tests, so a site change is a one-file fix.

**Why a persisted queue.** Inference can take tens of seconds and servers return 429 or 503 under load. The queue lives in the offscreen recorder document and is persisted in IndexedDB, so it survives the document being replaced and the browser restarting. It retries only on network errors, 429 and 503, honours `Retry-After`, and uses exponential backoff with jitter capped at 60 s. A clip is retried for up to ten minutes after it was queued, long enough for a sleeping Space or a restarted server to come back, and clips past that window are dropped unsent when the queue next starts. While recording continues, the five-clip cap still drops the oldest waiting clip; it never retries 4xx errors that would fail again.

**Storage.** Settings in `chrome.storage.local` (the API key never syncs); session state in `chrome.storage.session` (survives worker restarts, not browser restarts); results in IndexedDB, because history outgrows `storage.local` quotas and needs indexes.

**Permissions.** `tabCapture`, `offscreen`, `storage`, `activeTab`. No host permissions at install; the one server origin you configure is requested at runtime through `optional_host_permissions`. Content scripts run only on the three supported sites.

## Service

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

## NeuralFeed 3 contracts

NeuralFeed 3 (see `docs/superpowers/specs/2026-12-19-attention-diet-design.md`, section 14 for the whole-browser amendment, and D17 to D38 in `docs/decisions.md`) is built in parallel pull requests against these contracts. It covers the whole browser day: feeds in depth on six platforms, and modes and categories on every other site. The v2 lens keeps working beside these contracts until its removal.

| Module | Owns | May import |
|---|---|---|
| `packages/core/` (`@neuralfeed/core`) | `domain.ts` (zod schemas and types for items, impressions, sessions, visits, daily rollups, content events and desktop app events), `hosts.ts` (platform origins, registrable domains), `time.ts` (day keys and `dayStart` with the 04:00 rollover), `taxonomy.ts` (24 topics), `metrics/types.ts` (the five headline numbers and the Feeds drill-down) | `zod` and itself |
| `src/adapters/` | `PlatformAdapter`: reads one feed platform's DOM. No timers, observers or page changes. | `core` |
| `src/tracking/` | `AttentionTracker`: the content-side timers and observers that drive an adapter (none on other sites) and emit `ContentEvent`s | `core`, `adapters` |
| `src/storage/` | `db.ts`: IndexedDB version 2 (`items`, `impressions`, `sessions`, `visits`, `daily`, plus the v2 `clips` and `uploads`) | `core` |
| `src/background/` | `ingest`: `validateBatch` checks each batch before anything is stored | everything but `entrypoints` |

**`core` is pure (D27, D44).** It is a workspace package, `@neuralfeed/core`, shipped as TypeScript source (its `exports` map to `src/`, with no build step) and imported by subpath, for example `@neuralfeed/core/rollup/build`. The extension uses it today and the Mac app will run it in its webview. It runs without a browser: its ESLint config forbids browser, storage, UI and Node imports and globals, and its `tsconfig.json` has the ECMAScript library only and no ambient types. Every exported function in it has tests, with fast-check properties where there is an invariant.

**Data flow.** The content script's tracker emits `activity` events (ordered mode segments, keystroke and word counts, and a text sample on long-form pages) on every tracked site, and `item`, `impression` and `page` events on feeds. Every event and batch has an id made in the page, so retries are stored once. The batcher sends them as one `ingest` message (at most 50 events, every 5 s and on hide). The desktop companion sends `DesktopAppEvent`s over native messaging.

**Ingest.** `validateBatch` parses the batch with `BatchSchema`, then checks it against the sending page and the background clock:
- a platform batch must come from one of that platform's hosts;
- every activity domain must equal the page's registrable domain;
- no event may be ahead of the clock (more than 5 minutes) or older than the 30-day retention.

Ingest stores only the parsed output, never the raw message. Sensitive categories (banking, health, adult) are dropped before storage unless the user opts in. Item and long-form text is classified in memory and dropped.

**Days and rollups.** Times are wall-clock `Date.now()` at the event; `performance.now()` only measures durations. A day runs from 04:00 to 04:00 local time (`dayKey`), and the background splits sessions and visits at `dayStart` so each belongs to one day. Rollups hold sums, histograms and lists per `[day, scope]`, where a scope is one of the six platforms, `web` or `desktop`. Each is stamped with `SCORING_VERSION`. The current day's rollup is recomputed from raw data and closed days are frozen. Raw visits keep ordered mode segments, so switches and focus blocks can be rebuilt from 30 days of raw data after a scoring change. Metrics read rollups only.

**Rules that hold across modules.**
- Only counts and categories are stored for other sites (D34): a registrable domain, never a URL, path, title, text or keystroke.
- Post text never reaches storage (D22): `ExtractedItem.text`, `ItemSeen.text` and `PageActivityEvent.textSample` are transient, and stored records have no text field.
- Rollups store creators as `hashHandle(platform, handle)`, never as raw handles.
- Every attended tick belongs to one mode and, on feeds, one focal item, so neither sum exceeds attended time (D21, D33).
- Every focal visit is reported. Those under 1 s are fast passes: they count as items seen and quick skips, but get no impression record.

## Decisions and trade-offs

Each decision, the alternatives and the reasoning are in [decisions.md](decisions.md). The most consequential:

- **D1** the headline number is relative to your own feed, because absolute TRIBE outputs are not meaningful.
- **D3** demo mode is the default; no data leaves the browser until you choose a server.
- **D5** one Docker image for every host; no ZeroGPU wrapper (untestable, upstream reports failures).
- **D13** no database, vector store, agent framework or LLM tracing: none of them would do a job here.

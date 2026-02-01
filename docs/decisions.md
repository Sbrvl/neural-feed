# Decisions

Each decision was put to five independent reviewers (staff engineer, product designer, security reviewer, recruiter reading the repo, skeptical heavy-scrolling user) with [`docs/archive/research.md`](archive/research.md) as shared evidence. Where they disagreed, the reasoning for the pick is given. Format: decision, pick, why, rejected options.

## D1. No absolute "brain rot" score

**Pick:** the headline number is a descriptive ratio of the model's output, relative to the user's own feed: *predicted sensory-network share vs your usual* (e.g. "+18% vs your usual"), computed against the median of the last 50 clips. Sensory share is (visual + somatomotor) / (sum of the seven Schaefer-2018 networks), using the 200-parcel, 7-network atlas in its native fsaverage5 form (CBIG annotation files). It describes the model's prediction; it is not shown to track anything about the viewer. Until 10 clips exist the UI shows "Calibrating · 4 of 10", never a number. The phrase "brain rot" appears only once, in the README's motivation, as a cultural reference.

**Known confound:** arXiv 2607.01400 found TRIBE's signal no better than loudness or motion baselines, so sensory share may largely track on-screen motion and audio energy. `docs/evals.md` therefore includes a baseline eval that correlates sensory share with simple motion and loudness features on fixed clips and reports it; the UI and docs state the confound.

**Why:** absolute TRIBE outputs are not meaningful and the signal does not predict viewing behaviour (arXiv 2607.01400; tribe-social pilot). All five reviewers rejected a 0-10 rot score; the recruiter called it a tab-closer, the skeptic said they would screenshot it as a joke. Sensory share (visual + somatomotor as a share of total network magnitude) is the most literal cortical quantity and needs no reverse inference.

**Rejected:** keep 0-10 (indefensible); "Reflective vs Sensory" balance (labelling DMN as "reflective" is reverse inference); no number at all (the brief asks for one glance, one number).

## D2. Capture: an explicit session, visibly recording

**Pick:** the user starts a session from the popup or `Alt+Shift+R`. Clips are segmented automatically while it runs. Recording shows in three places (badge dot with clip count, Chrome's capture indicator, popup strip with timer). The session auto-stops after 20 minutes, when the tab leaves an allowlisted origin, or when the tab closes. Tab audio is routed back so the user still hears it.

**Why:** tabCapture requires a gesture anyway; Chrome Web Store wants prominent disclosure; the lowest-risk reading of platform terms is user-started, one tab, transient. The security reviewer found today's capture keeps running if the tab navigates to another site: auto-stop fixes that.

**Rejected:** a click per clip (kills the product, all reviewers); silent continuous capture (consent and ToS risk).

## D3. Demo mode by default; servers are opt-in

**Pick:** first run defaults to demo mode, which needs no network: bundled sample results drive the real UI. "Use a server" takes a URL and key, requests host permission for that one origin at runtime, and tests the connection. The maintainer's hosted Space is not a silent default.

**Why:** security (no silent data processor, no GPU abuse), skeptic ("let me see it work before I trust it"), product (instant first value).

## D4. "Fully local" means your own machine, honestly

**Pick:** the service has two backends behind one interface: `tribe` (real model, NVIDIA GPU with 24 GB+ in practice) and `mock` (deterministic synthetic predictions run through the real scoring code). `docker compose up` starts the mock backend on localhost; `docker compose --profile gpu up` runs the real model. The extension then talks only to localhost.

**Why:** TRIBE v2 cannot run in the browser or on CPU at usable speed. Claiming otherwise would be false.

## D5. One image, any container host

**Pick:** a FastAPI app factory holds all logic and one Dockerfile serves it. The same image runs locally (`docker compose`), on any GPU container host, or as a Hugging Face **Docker** Space (mock backend on free CPU hardware for a public demo; real backend only on paid GPU hardware). Upstream fixes are isolated in one `tribe_compat` module, each linked to its upstream issue, with tribev2 pinned to a commit.

**Rejected:** a Gradio wrapper for ZeroGPU. ZeroGPU requires the Gradio SDK, upstream issue #24 reports TRIBE failing on ZeroGPU, and CI cannot test it. It moves to the roadmap. (Review of PR #1.)

## D6. Scoring as a versioned, pure package

**Pick:** `neuralfeed.scoring` (a module of the `neuralfeed` package) is pure NumPy with the atlas passed in as a label array, so tests use a synthetic atlas and need no downloads. The real atlas labels ship with the package; nibabel is needed only to rebuild them. `SCORING_VERSION` (semver) ships in every response. Legacy aliases (`brain_rot`, `reward`, `hijack_index`, `health_score`...) are removed: there are no external clients and the extension is rewritten in the same series. Regression tests pin outputs for fixed seeded inputs; any change to them requires a version bump.

**Amendment (review of PR #7):** the contract has five metrics, not seven. `sensory_dominance` and `fragmentation` were exact complements of two others and are dropped; the rest are named for their arithmetic (`dmn_control_correlation`, `control_vs_sensory`, `dmn_control_balance`, `cognitive_variability_share`, `salience_vs_control`) because `coordination`, `dynamism` and `salience_capture` described a viewer. All shares are scale-free.

## D7. Data stays on the device; the server keeps nothing on disk

**Pick:** results live in IndexedDB (history outgrows the 10 MB `storage.local` quota); settings and session state in `chrome.storage`. The server writes each clip to a private temp dir, deletes it in `finally`, and never logs clip content or URLs. Server-generated HTML (`viewer_html`) is removed from the API; the server returns numbers only.

## D8. Content-hash cache: scoped to the request that made it

**Pick:** in-memory LRU of *scores only*, keyed by SHA-256 of (`clip_id` ‖ clip bytes), 1 h TTL, bounded size. `clip_id` is a random UUID the extension generates per clip, so only the client that uploaded a clip can hit its entry. Its job is to make retries (for example after a timeout once inference already ran) return the stored result instead of running the GPU twice.

**Why:** the brief asked for content-hash caching. Reviewers showed that a cache keyed by bytes alone (even with a deployment-wide secret) lets one user learn, by response time, that another user uploaded the same clip. Binding the key to the client's random clip id removes that, and hashing the bytes still guarantees a retry with different content is not served a stale result. (Review of PR #1.)

## D9. Throughput: a bounded queue, not fake batching

**Pick:** one GPU worker drains a bounded asyncio queue; when full, the API returns 503 with `Retry-After`. The extension keeps its own persisted queue with exponential backoff and retries only on 429/503/network errors, never on 4xx.

**Why:** TRIBE processes one clip timeline per call; cross-request batching would need upstream changes and would not help a single-GPU deployment. Saying "batching" without it would be dishonest.

## D10. Auth, limits and hardening

- One shared key per deployment, `Authorization: Bearer`, compared with `hmac.compare_digest`. The service refuses to start without a key unless the backend is `mock`.
- CORS restricted to configured `chrome-extension://` origins (documented as not being auth).
- Upload cap 25 MB enforced while streaming; WebM magic bytes checked; ffprobe duration ≤ 90 s (upstream #85).
- ffmpeg runs with `-nostdin -protocol_whitelist file`, a timeout, and a per-request temp dir.
- Rate limit per client with `limits` in memory; generic 500s with a request id; `/docs` off in production.
- Extension: message sender checks, no `innerHTML` with server data, response validated with zod before storage.

## D11. Extension stack

**Pick:** WXT + TypeScript strict + React for popup, onboarding and dashboard, `@webext-core/messaging` for a typed message protocol, `@wxt-dev/storage` for settings, zod at trust boundaries, Vitest with WXT's fake browser.

**Why React over Preact or vanilla:** one mental model across three surfaces, and it is the stack the maintainer works in; the ~45 KB cost is irrelevant for locally loaded extension pages. Plasmo is unmaintained; plain Vite means hand-rolling the manifest.

## D12. Per-platform adapters

**Pick:** one adapter per platform (Instagram, TikTok, YouTube Shorts) implementing `detectClipChange` and `clipId`, each with DOM-fixture tests. Selectors live only in adapters, so a site change is a one-file fix.

## D13. What we deliberately do not add

PostgreSQL/pgvector, LangGraph/Agents SDK, Langfuse/LangSmith and an MCP server were all considered. There is no LLM step, no multi-user server state and no retrieval, so each would be decoration. Structured JSON logs (structlog) with request ids cover observability. An MCP tool that lets an assistant query *local* history is on the roadmap, not in code. "Evals" for this project are the scoring regression suite and fixed-input thresholds (see `docs/evals.md`). *Superseded by D48:* the service and its regression suite are deleted.

## D14. Licensing

**Pick:** MIT for this repository's code. `NOTICE` states that TRIBE v2 is CC BY-NC 4.0, that its text features use Llama 3.2 ("Built with Llama"), and that any deployment running the model must therefore be non-commercial. Weights are never redistributed: they download at runtime, the real backend needs the operator's own `HF_TOKEN` with the Llama 3.2 license accepted, and no published image contains them. `tribe_compat` contains only original code (runtime patches that call upstream objects); if it ever copies upstream code, that file must carry a CC BY-NC header. The README carries the citation. *Superseded by D48:* the service is deleted, so NOTICE and the README no longer carry the TRIBE v2 and Llama terms.

## D15. Naming and tone

Keep "NeuralFeed" (one spelling everywhere). Copy follows the Linear Method: short declarative sentences, no invented terms, no hype. Every result carries "Model estimate, not a measurement."

## D16. Design system

Inter (UI) and JetBrains Mono (values), bundled locally — no Google Fonts request, which would contradict the privacy promise. One accent (indigo `#4D5BCE` / dark `#8C97F0`); red only means "recording". Warm-neutral light palette, near-black dark palette, 4 px spacing grid, radii 6/10, motion 150-250 ms `cubic-bezier(0.2, 0, 0, 1)`, `prefers-reduced-motion` respected. Boards: Muji (palette, restraint), Pentagram (type scale), Linear (popup density, shortcuts), Notion (dashboard sections), Duolingo (three-step onboarding pacing), Apple (calm count-up and panel motion).


---

# NeuralFeed 3 (2026-12-19)

Three independent reviews (product, science and policy, engineering) challenged the first draft of the v3 spec. Each decision below names the review it came from.

## D17. Pivot from brain prediction to feed behaviour
The product measures what the user does in their feeds, on their device. *Why:* TRIBE v2 predicts an average brain, did no better than motion and loudness baselines in an independent study, and costs a GPU per clip. *Rejected:* "how your brain is doing" as a score. The evidence linking feeds to attention is correlational and replicates poorly (Ophir 2009 vs. the Wiradhany and Nieuwenstein 2017 meta-analysis, d≈0.17; Lin et al. 2024 null field study). (Science review.)

## D18. Headline: who chose what you saw
"Chosen for you" (the share of time on suggested or sponsored posts) leads. *Why:* no existing tool shows it, every platform marks it in the page, and it is what users want to know. (Product review.)

## D19. Five numbers, not ten
Feed time, Chosen for you, Quick skips, Longest session, After bedtime. Topics, creators, formats and hours become drill-downs. *Cut:* pace, active share, deliberate starts, and entropy or Herfindahl as named metrics. (Product and science reviews.)

## D20. Compare with last week
Week over week is the default. A robust z-score against the user's last four weeks only picks what the sentence mentions, once 7 days of data exist. There are no population norms, and no colours meaning good or bad. (Product and science reviews.)

## D21. Focal-item attribution
Each attended tick goes to exactly one item, so the sum of dwell is never more than real time. *Why:* on LinkedIn, X and Reddit several posts are visible at once, and counting each would inflate every metric. (Engineering review.)

## D22. No post text at rest
Text is classified in memory and dropped. Only topic id, source, format and author handle are kept, and handles are deleted with the raw events after 30 days. (Science review, Chrome Web Store Limited Use.)

## D23. True per-platform opt-in
Platforms are optional host permissions, and content scripts are registered at runtime with `chrome.scripting`. *Why:* sites in manifest content-script matches are requested at install. (Engineering review.)

## D24. No `webNavigation`
It shows the "Read your browsing history" warning, and its transition types cannot tell deliberate starts apart (switching to an open tab fires nothing). (Engineering and science reviews.)

## D25. LinkedIn is read-only
Its prohibited-software policy covers extensions that modify the appearance of its pages. Nudges on LinkedIn use a system notification. Onboarding shows a one-line terms note for each platform. (Science review.)

## D26. Classifier: static embeddings in the service worker
A bundled model2vec-style model in pure JS, with centroids built from labelled examples. Only English text is classified until other languages are evaluated. It is benchmarked against MiniLM before merging. *Why:* no WASM, CSP change, offscreen document or text storage is needed. (Engineering review.)

## D27. `src/core`, not a workspace package
There is one TypeScript consumer. Lint rules keep `core` free of DOM and browser APIs, and it gets promoted to a package when a second consumer appears. (Engineering review.) *Superseded by D44:* the Mac app is that second consumer, so the core is now the workspace package `packages/core` (`@neuralfeed/core`).

## D28. Batching in the content script
Batches are flushed every 5 s, every 50 events, on hide and on `pagehide`. The service worker keeps no ingest state in memory, because MV3 workers die after about 30 s idle. (Engineering review.)

## D29. Additive daily rollups
Rollups keep histograms and sums, never medians or finished metrics, and are stamped with the scoring version. Raw events are kept for 30 days. (Engineering review.)

## D30. TRIBE v2 becomes a standalone research tool
The extension drops tab capture and the lens. `service/` stays as a documented, tested research service for clips you provide. *Why:* it keeps the work without making the product depend on a GPU or tab capture. (All three reviews.) *Superseded by D48:* the service is deleted.

## D31. Wording rules
- Describe behaviour ("you scrolled"), never states.
- Never say "brain", "attention span", "healthy" or "addicted".
- Say "on screen" where gaze is unknown.
- Every number has its definition one tap away.
- Mark approximate values as approximate.

(Science review.)

## D32. Nudges ask, never scold
Nudges are opt-in, come at most once per 15 minutes, have no modal, and use copy like "20 minutes so far. Keep going?". (Product and science reviews.)

## D33. Scope: the whole browser day, not only feeds
The owner wants to see whether their day was effortful or passive across everything they read. Every attended second goes to one mode (Create, Deep read, Learn, Scroll, Watch, Communicate, Other). The headline becomes **Active share**: creating, deep reading and learning. *Wording:* behaviour only ("active", "deep reading"), never a brain or cognitive claim (D31).

## D34. Only counts and categories at rest
For non-feed sites the store keeps the registrable domain, category, mode durations, word-count bucket and topic. Keystrokes are counted, never captured, and password fields are ignored. Banking, health and adult sites are excluded by default, and any domain can be excluded.

## D35. Two tracking scopes
"Feeds only" uses per-platform permissions. "Whole browser" adds optional `https://*/*`. The user chooses at onboarding and can change it later. *Why:* broad host access deserves an explicit, separate choice.

## D36. Desktop companion with Tauri 2
An optional macOS menu-bar app records the frontmost app's category, never titles or screen contents. It feeds the same store through native messaging. *Why:* "content you read on your computer" includes PDFs, e-books and IDEs. *Alternative rejected:* a pure Swift app (macOS-only forever, and no code shared with the Rust tooling).

## D37. UI technology
- Radix UI primitives for accessibility.
- Motion for interactions.
- Hand-built SVG charts on `d3-scale` and `d3-shape`, replacing Chart.js, which limits the typographic control the design boards ask for.

## D38. Reading detection with Mozilla Readability
Readability's main-content extraction gives word counts and tells articles apart from app pages. It runs in the content script, and the extracted text is dropped once measured.

## D39. A focus block counts only active modes
A focus block is 25 min or more of creating, deep reading or learning, with gaps under 60 s. A 40-minute video is not a focus block. *Why:* the number is meant to show effortful stretches.

## D40. Focus tools: block, limit, schedule, hide recommendations
This reverses the earlier non-goal "blocking sites" at the owner's request. Blocking uses `declarativeNetRequest` redirects to a calm block page with a short pause and a 5-minute override. Recommendations are hidden with injected CSS, per platform. On LinkedIn there are only site rules and no in-page hiding (D25). *Why:* being more present needs a lever, not only a mirror. Research on brief-pause friction (one sec, PNAS 2023) supports a pause over a hard wall.

## D41. Feature blocks
Users can switch off single features (Instagram Reels, YouTube Shorts, TikTok For You and others) without blocking the site. URL redirects through `declarativeNetRequest` and CSS-hidden entry points. LinkedIn gets URL-level blocks only.

## D42. Reminders
Users set three kinds: time, interval (attended screen time) and behaviour (time in a mode, or opening a site). At most one every 10 minutes, one line, behavioural copy. Delivered by Chrome notification, or the in-page card where allowed.

## D43. Always on
Tracking starts once enabled and never needs a timer. Outside Chrome, the desktop companion covers the gap: it starts at login by default and syncs on reconnect. *Limit:* a browser extension cannot run while Chrome is closed; the companion is the honest way to cover that time.

## D44. The Mac app is the home; the extension is its browser sensor
The owner asked whether NeuralFeed should be a Mac app instead of a Chrome extension. Decision: the Mac app (Tauri 2) becomes the main product, holding the dashboard, notifications, reminders, app tracking and focus sessions. The extension stays as the in-browser sensor and blocker. It also works on its own, through a dashboard built from the same shared UI package.

*Rejected:* a Mac-only app. Without the extension it cannot tell a feed from an article, or followed from suggested, unless it uses Accessibility scraping or screen recording across all tabs. That is invasive, fragile and worse for privacy.

## D45. Performance budgets are tested
The owner wants the system fast and optimal. Each budget in spec section 18 has an automated check, and baselines are stored in the repo. Exceeding a budget fails CI unless `docs/performance.md` records a reason.

## D46. Lens data is deleted on upgrade without export
IndexedDB version 4 deletes the v2 lens stores (`clips`, `uploads`) and the lens settings without offering an export first. *Why:* v2 was never published to the Chrome Web Store and the repository is private, so there are no published users whose history would be lost. *Rejected:* an export release before the deletion, which only matters with real users.

## D47. Motion is not used in shipped UI; CSS motion tokens instead
The prototype animates with the `motion` library. The shipped dashboard, popup and Mac app use CSS transitions and keyframes on the motion tokens in `@neuralfeed/ui` (durations, easings), and `prefers-reduced-motion` turns them off. *Why:* Motion adds about 30 kB gzipped to every page that uses it, against the 150 kB route budget (D45), and CSS covers every animation the boards ask for. *Rejected:* Motion's smaller `m` build, still a runtime cost for effects CSS does natively.

## D48. The research service is removed
*Date:* 2026-12-20. `service/` (the TRIBE v2 inference service), its Docker and deploy files, its CI workflow and its model card are deleted. This supersedes the part of D30 that kept the service as a research tool. *Why:* the owner asked to remove unused folders; neither the extension nor the Mac app uses it; and its deployments (the Hugging Face Space and the AWS server) are gone. The code stays in the git history. It also supersedes the service parts of D13 and D14.

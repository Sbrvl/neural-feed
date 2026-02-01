# Research

> Background for NeuralFeed 2. The TRIBE v2 lens and its research service were later removed (D30, D48); the sections on them are kept as the record of why.

Collected 2026-12-19 to ground the overhaul. Every claim links to its source. Where a point is our own judgment it says so.

## 1. What TRIBE v2 is, and what it allows

- Code: https://github.com/facebookresearch/tribev2 · Weights: https://huggingface.co/facebook/tribev2 (cortical), https://huggingface.co/facebook/tribev2-subcortical · Paper: d'Ascoli et al. 2026, https://arxiv.org/abs/2605.04326
- **License: CC BY-NC 4.0** for code and weights. A maintainer reply says there are no plans for a commercial license (https://github.com/facebookresearch/tribev2/issues/17); a paid SaaS was publicly called out for violating it (https://github.com/facebookresearch/tribev2/issues/48).
- Text features use gated **Llama 3.2-3B** (Llama 3.2 Community License; "Built with Llama" attribution when redistributed): https://huggingface.co/meta-llama/Llama-3.2-3B. V-JEPA2 is Apache-2.0, w2v-bert-2.0 is MIT.
- Output: predicted **group-average** BOLD response on fsaverage5 (20,484 vertices), shifted 5 s for hemodynamic lag. Not an individual's brain, not a diagnosis, not an emotion or "reward" readout.
- Transcription is hard-coded to English (`tribev2/eventstransforms.py`), so non-English audio is outside what was validated.
- Known upstream issues that affect us: broken clean install with `exca` (#65, #69, fix in PR #67), WhisperX float16 on non-CUDA (PR #58), duplicated transcripts for clips over 90 s (#85), crash on silent clips (#46), fails on ZeroGPU Spaces (#24). https://github.com/facebookresearch/tribev2/issues
- Hardware: no official inference figures. A T4 (15 GB) runs out of memory (#28); third-party estimates put the full stack at 24-40 GB VRAM. CPU is impractical for real inference.

## 2. Does the signal predict behaviour? (the most important finding)

- arXiv 2607.01400: TRIBE's predicted signal does **not** predict YouTube "most replayed" moments (partial r = +0.058, p = 0.23, BF01 = 3.2), no better than loudness or motion baselines. https://arxiv.org/abs/2607.01400
- tribe-social's pre-registered pilot failed its own gate (r = 0.26, p = 0.23, n = 24). https://github.com/rippere/tribe-social
- tribev2-brain-timeline: "absolute scores are not meaningful"; only relative change is. https://github.com/techfreakworm/tribev2-brain-timeline

**Consequence:** NeuralFeed must present outputs as an exploratory model estimate, relative to the user's own feed, never as a measured or predictive "brain rot" fact.

## 3. Atlases

- Destrieux is native fsaverage5 in nilearn: https://nilearn.github.io/stable/modules/generated/nilearn.datasets.fetch_atlas_surf_destrieux.html
- Schaefer 2018 / Yeo are volumetric in nilearn and must be projected (`vol_to_surf`), which the current code already does: https://nilearn.github.io/stable/modules/generated/nilearn.datasets.fetch_atlas_schaefer_2018.html
- Reward regions (accumbens, striatum) are subcortical and absent from the cortical mesh. Calling a cortical signal "reward" is reverse inference.

## 4. Platform and store terms

- Instagram forbids automated collection without permission: https://help.instagram.com/581066165581870
- TikTok forbids scraping or extracting content (§3.4): https://www.tiktok.com/legal/page/us/terms-of-service/en
- YouTube forbids downloading or reproducing content outside permitted means: https://www.youtube.com/static?template=terms
- Our reading (judgment, not legal advice): a user-started capture of the one tab they are watching, processed transiently and never stored or redistributed, is the lowest-risk design. No auto-scrolling, crawling or feed scraping.
- Chrome Web Store: privacy policy required even for on-device processing (https://developer.chrome.com/docs/webstore/program-policies/user-data-faq); Limited Use rules (https://developer.chrome.com/docs/webstore/program-policies/limited-use); prominent disclosure and consent before collection; narrowest permissions.
- tabCapture must start from a user gesture and mutes the tab unless audio is routed back through an AudioContext: https://developer.chrome.com/docs/extensions/reference/api/tabCapture

## 5. Similar products

| Product | Lesson |
|---|---|
| Unhook, ~1M users, 4.9★, collects nothing (https://chromewebstore.google.com/detail/unhook-remove-youtube-rec/khncfooichmfjbepaaaebmommgaepoid) | Free + zero data collection earns trust. Breaks when sites change: isolate selectors. |
| News Feed Eradicator, AGPL (https://github.com/jordwest/news-feed-eradicator) | Site rules separate from core code. |
| BlockSite (https://tooltivity.com/extensions/blocksite/security) | Cautionary: remote rules, obfuscation, browsing data sent to a data network. Be its opposite. |
| Opal, one sec, RescueTime, Freedom (https://www.reddit.com/r/ProductivityApps/comments/1nb3hxb/, https://www.trustpilot.com/review/www.rescuetime.com) | Paywalls and invasive tracking are the top complaints; friction fades with habit; blocking alone causes rebound. |
| ScreenZen (https://www.screenzen.co/) | Free, customisable, loved. |
| Mozilla RegretsReporter (https://theregister.com/2021/07/08/youtubes_mozilla_algorithm) | Opt-in data donation works at scale when explicit. |
| tribeV2_ViralAnalyser, neuroscore (https://github.com/amirmushichge/tribeV2_ViralAnalyser, https://github.com/ndpvt-web/neuroscore) | Timeline + cortical heatmap is the best view; ship a demo mode that needs no GPU. |
| Neurons, Brainsight, Dragonfly (https://www.neuronsinc.com/pricing) | Same science aimed at advertisers, €200+/month. The viewer-side mirror is unclaimed. |

No consumer browser extension built on TRIBE v2 was found.

## 6. Libraries and tooling (versions as of 2026-12-19)

| Area | Choice | Why | Source |
|---|---|---|---|
| Extension framework | WXT 0.21 | Best maintained, Vite-based, typed storage + messaging + Vitest fake browser | https://github.com/wxt-dev/wxt |
| Rejected | Plasmo (no release in 19 months), trpc-chrome (abandoned), plain Vite (hand-rolled manifest) | | https://github.com/PlasmoHQ/plasmo |
| Messaging | @webext-core/messaging 4 | Typed protocol map, same maintainer as WXT | https://github.com/aklinker1/webext-core |
| Storage | @wxt-dev/storage 1.4 | Typed items with versioned migrations | https://wxt.dev/storage |
| Capture | tabCapture.getMediaStreamId → offscreen USER_MEDIA → MediaRecorder | The documented MV3 path | https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture |
| Extension tests | Vitest + fakeBrowser; Playwright 1.66 for e2e | | https://wxt.dev/guide/essentials/unit-testing, https://playwright.dev/docs/chrome-extensions |
| Service | FastAPI 0.168, Pydantic 2.14, pydantic-settings 2.16, structlog 26, uv 0.14, ruff 0.17, mypy 2.5 | | https://pypi.org/project/fastapi/ |
| Docker | uv multi-stage build, cache mounts, non-root UID 1000 | | https://docs.astral.sh/uv/guides/integration/docker/ |
| HF Spaces | **ZeroGPU only works with the Gradio SDK**, not Docker Spaces | Explains the current audio-only workaround | https://huggingface.co/docs/hub/spaces-zerogpu |
| Rate limiting | `limits` in memory (judgment: no Redis for one container) | | https://pypi.org/project/limits/ |
| Charts | Chart.js 4.6 | Accessible, documented, small dashboard | https://github.com/chartjs/Chart.js |
| CI | setup-uv v10, pnpm action v6, gitleaks-action (free for personal accounts) | | https://github.com/gitleaks/gitleaks-action |
| Observability | **Not** Langfuse or LangSmith: there is no LLM step. structlog JSON + request IDs. | Both centre on prompts and tokens | https://langfuse.com/docs/opentelemetry/get-started |

## 7. Documentation patterns

- Ollama, Immich, Open WebUI, uBlock Origin, Privacy Badger, Excalidraw (https://github.com/ollama/ollama, https://github.com/immich-app/immich, https://github.com/open-webui/open-webui, https://github.com/gorhill/uBlock, https://github.com/EFForg/privacybadger, https://github.com/excalidraw/excalidraw): first screen = banner, one-line pitch, visual, one install command. Detail lives in docs.
- None of them shows a data-flow disclosure in the README. Doing so is our differentiator.
- Model cards: Mitchell et al. 2018, https://arxiv.org/abs/1810.03993
- Writing tone: Linear Method, "aim for clarity", "don't invent terms": https://linear.app/method/introduction
- SECURITY.md: https://docs.github.com/en/code-security/getting-started/adding-a-security-policy-to-your-repository

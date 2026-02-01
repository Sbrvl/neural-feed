# NeuralFeed

**See what a brain-encoding research model predicts about the short videos you scroll, relative to your own feed, without your clips or history leaving your control.**

[![Extension CI](https://github.com/Sbrvl/Neural-Feed/actions/workflows/extension.yml/badge.svg)](https://github.com/Sbrvl/Neural-Feed/actions/workflows/extension.yml)
[![Service CI](https://github.com/Sbrvl/Neural-Feed/actions/workflows/service.yml/badge.svg)](https://github.com/Sbrvl/Neural-Feed/actions/workflows/service.yml)
[![Secret scan](https://github.com/Sbrvl/Neural-Feed/actions/workflows/gitleaks.yml/badge.svg)](https://github.com/Sbrvl/Neural-Feed/actions/workflows/gitleaks.yml)
![Extension coverage](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/Sbrvl/Neural-Feed/badges/extension-coverage.json)
![License: MIT](https://img.shields.io/badge/code-MIT-informational)
![Model: CC BY-NC 4.0](https://img.shields.io/badge/model-CC%20BY--NC%204.0-lightgrey)

![NeuralFeed demo: onboarding, popup and dashboard in demo mode](docs/screenshots/demo.gif)

<table>
<tr>
<td><img src="docs/screenshots/popup-light.png" alt="Popup: one number relative to your usual feed" width="300"></td>
<td><img src="docs/screenshots/dashboard-light.png" alt="Dashboard overview and trend" width="520"></td>
</tr>
<tr>
<td><img src="docs/screenshots/popup-recording-dark.png" alt="Popup while recording, dark mode" width="300"></td>
<td><img src="docs/screenshots/dashboard-clip-dark.png" alt="Session detail with per-network clip panel, dark mode" width="520"></td>
</tr>
</table>

NeuralFeed is a Chrome extension and a small inference service. While you watch Instagram Reels, TikTok or YouTube Shorts, it records the tab you chose, sends each clip to a server **you** pick, and runs Meta's [TRIBE v2](https://github.com/facebookresearch/tribev2), a model that predicts the average fMRI response of the human cortex to video, audio and speech. The extension turns those predictions into one number: how strongly the model's sensory networks respond to what you watched, compared with your usual feed.

It is an estimate for curiosity, not a measurement of you.

## Why

People talk about "brain rot" as if feeds could be measured. They can't, yet. What we can do honestly is point a public research model back at the feed, show what it predicts, and be precise about what that does and does not mean. Commercial tools use the same science to optimise ads; NeuralFeed is the viewer's side of it, free and open.

## How it works

```mermaid
flowchart LR
  subgraph Browser["Your browser"]
    CS["Content script<br/>per-platform adapter<br/>detects clip changes"] -->|clipChanged| BG["Service worker<br/>session state"]
    BG -->|stream id, clip splits| OFF["Offscreen document<br/>tabCapture + MediaRecorder,<br/>upload queue with backoff"]
    OFF --> DB[("IndexedDB<br/>results, and clips<br/>waiting to upload")]
    DB --> UI["Popup and dashboard"]
  end
  OFF -->|"HTTPS, Bearer key<br/>clip + random clip id"| API
  subgraph Server["Server you choose (or none: demo mode)"]
    API["FastAPI /v1/analyze<br/>auth, limits, queue"] --> M["TRIBE v2<br/>(or mock backend)"]
    M -->|"20,484 cortical vertices × time"| S["Scoring 2.0.0<br/>Schaefer 7 networks"]
    S -->|"numbers only"| API
  end
```

1. You start a session on a supported site. Recording shows on the toolbar badge, in Chrome's capture indicator and in the popup. Tab audio keeps playing.
2. A per-platform adapter notices each new clip. The offscreen document cuts the recording at that boundary.
3. The clip goes to your server with a random clip id. Nothing else is attached: no URL, no account, no history.
4. The server checks the file, runs TRIBE v2, maps the predicted cortical response onto seven large-scale networks, and returns numbers. It deletes the clip before replying.
5. The extension stores the numbers in IndexedDB and compares this session with the median of your last 50 clips.

Details and trade-offs: [docs/architecture.md](docs/architecture.md). The method: [docs/methodology.md](docs/methodology.md).

## What leaves your browser

| Data | Sent? | Where | Kept? |
|---|---|---|---|
| Video and audio of the tab you start a session in | Only during a session | Only the server URL you set | Deleted by the server after scoring |
| Page URL, account names, browsing history | Never | — | — |
| Clips waiting to upload (at most five) | Only while the server is busy or unreachable | Stays in IndexedDB | Until uploaded, ten minutes after queueing (checked whenever a session runs), or Dashboard → Data |
| Results (numbers) | Never | Stays in IndexedDB | Until you delete them (Dashboard → Data) |
| Analytics, telemetry | None exist | — | — |

In **demo mode** (the default) nothing leaves the browser at all. Full policy: [docs/privacy.md](docs/privacy.md).

## Quickstart

Demo mode needs no server: install the extension and choose *Demo* in onboarding.

To run the full pipeline locally with the mock backend (real scoring code, synthetic predictions, no GPU, no key). Needs Docker and Node 22 with pnpm:

```bash
git clone https://github.com/Sbrvl/Neural-Feed && cd Neural-Feed
docker compose up -d                         # service on http://localhost:8000
cd extension && pnpm install && pnpm build   # builds extension/.output/chrome-mv3
```

Open `chrome://extensions`, turn on Developer mode, click *Load unpacked* and pick `extension/.output/chrome-mv3`. In onboarding choose *Use my server* and enter `http://localhost:8000` (the mock backend needs no key).

Run every check: `make test` (service) and `cd extension && pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`.

Real inference: `docker compose --profile gpu up` on an NVIDIA GPU (see below). Every deploy option: [docs/deploy.md](docs/deploy.md).

## Configuration

| Variable | What it does | Default |
|---|---|---|
| `API_KEY` | Shared secret the extension sends as `Authorization: Bearer`. Required unless `BACKEND=mock`. | empty |
| `BACKEND` | `mock` (synthetic predictions) or `tribe` (real model) | `mock` |
| `HF_TOKEN` | Hugging Face token; needed for `tribe` because TRIBE v2 uses the gated Llama 3.2 weights | — |
| `ALLOWED_ORIGINS` | Comma-separated `chrome-extension://<id>` origins for CORS | — |
| `MAX_UPLOAD_MB` / `MAX_DURATION_S` | Clip limits | `25` / `90` |
| `RATE_LIMIT` | Requests per client IP, e.g. `30/hour` | `30/hour` |
| `QUEUE_SIZE` | Clips that may wait for the worker before the API answers 503 | `4` |
| `CACHE_TTL_S` / `CACHE_MAX_ENTRIES` | In-memory result cache, keyed by clip id and bytes | `3600` / `256` |
| `TRIBE_TRANSCRIBE` | Run WhisperX speech transcription inside TRIBE | `false` |
| `DEBUG` | Serve `/docs` and `/openapi.json` | `false` |

Full list with comments: [.env.example](.env.example).

### Getting the keys

- **API_KEY**: you invent it: `openssl rand -hex 32`. Put the same value in the extension.
- **HF_TOKEN**: create a read token at <https://huggingface.co/settings/tokens>, then accept the Llama 3.2 license at <https://huggingface.co/meta-llama/Llama-3.2-3B> with the same account.

## Costs

- Demo and mock modes: free.
- Real inference needs an NVIDIA GPU with roughly 24-40 GB of memory; a 15 GB T4 runs out of memory ([upstream #28](https://github.com/facebookresearch/tribev2/issues/28)). Meta publishes no inference benchmarks, so measure on your hardware before estimating per-clip cost. On a rented A100 the bill is the GPU's hourly rate while the container runs.
- CPU-only inference is not practical.

## Limitations

- **The model predicts an average brain, not yours.** TRIBE v2 outputs a group-average cortical response.
- **The signal is not known to predict behaviour.** An independent study found TRIBE's predictions no better than loudness or motion baselines at predicting replay behaviour ([arXiv 2607.01400](https://arxiv.org/abs/2607.01400)). Sensory share may largely track motion and audio energy; [docs/evals.md](docs/evals.md) measures this.
- **Cortex only.** Subcortical regions are not predicted, so nothing here speaks to motivation or pleasure circuits.
- **English speech only** is within what the model was validated on.
- **Site changes break detection.** Adapters are isolated per platform so a fix touches one file.
- **Platform terms.** Instagram, TikTok and YouTube restrict downloading or extracting content. NeuralFeed only processes a tab you choose to record, transiently, and never stores or redistributes media. You are responsible for using it within the terms that apply to you.

## Testing

| Suite | What it covers | Command |
|---|---|---|
| Service unit and API tests | scoring invariants, regression fixtures pinned to `SCORING_VERSION`, auth, limits, queue, cache, media validation | `make test` |
| Extension unit and component tests | adapters, queue and backoff, baseline, storage, session controller, popup and dashboard states | `cd extension && pnpm test` |
| End-to-end (Playwright) | the built extension in Chromium against the mock service: onboarding, server connection, popup states, dashboard, delete-all, a real capture → analyze round trip | `cd extension && pnpm e2e` |
| Image smoke test | builds the Docker image and calls `/healthz`, `/v1/info` and `/v1/analyze` | CI |

How scoring quality is measured: [docs/evals.md](docs/evals.md).

## Licenses and credit

- This repository: [MIT](LICENSE).
- TRIBE v2 code and weights: [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). **Any deployment that runs the model must be non-commercial.** Weights are downloaded at runtime and never redistributed here.
- Built with Llama: TRIBE v2's text features use Llama 3.2 under the Llama 3.2 Community License.
- See [NOTICE](NOTICE) for all third-party components.

```bibtex
@article{dascoli2026foundation,
  title={A foundation model of vision, audition, and language for in-silico neuroscience},
  author={d'Ascoli, St{\'e}phane and Rapin, J{\'e}r{\'e}my and Benchetrit, Yohann and Brooks, Teon and Begany, Katelyn and Raugel, Jos{\'e}phine and Banville, Hubert and King, Jean-R{\'e}mi},
  journal={arXiv preprint arXiv:2605.04326},
  year={2026}
}
```

## Roadmap

- Firefox build.
- Population baseline so numbers compare across people, not only within your feed ([#3](https://github.com/Sbrvl/Neural-Feed/issues/3)).
- Capture the video element instead of the whole tab ([#2](https://github.com/Sbrvl/Neural-Feed/issues/2)).
- An MCP tool so an assistant can answer questions about your *local* history.
- Opt-in, per-clip research data donation, off by default.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

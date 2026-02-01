# NeuralFeed

**See how you spend your day on screen: what your feeds show you, who chose it, and how much of your time was effortful. Recorded on your device, never sent anywhere.**

[![Extension CI](https://github.com/Sbrvl/Neural-Feed/actions/workflows/extension.yml/badge.svg)](https://github.com/Sbrvl/Neural-Feed/actions/workflows/extension.yml)
[![Service CI](https://github.com/Sbrvl/Neural-Feed/actions/workflows/service.yml/badge.svg)](https://github.com/Sbrvl/Neural-Feed/actions/workflows/service.yml)
[![Secret scan](https://github.com/Sbrvl/Neural-Feed/actions/workflows/gitleaks.yml/badge.svg)](https://github.com/Sbrvl/Neural-Feed/actions/workflows/gitleaks.yml)
![Extension coverage](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/Sbrvl/Neural-Feed/badges/extension-coverage.json)
![License: MIT](https://img.shields.io/badge/code-MIT-informational)
![Model: CC BY-NC 4.0](https://img.shields.io/badge/model-CC%20BY--NC%204.0-lightgrey)

NeuralFeed is a Mac app with a Chrome extension as its browser sensor (D44). The extension records attended time on the six big feeds (YouTube, TikTok, Instagram, LinkedIn, X, Reddit) and, if you allow it, on every site, as one of seven modes: create, deep read, learn, scroll, watch, communicate or other. It also enforces the focus tools you set: site rules (block, daily limit, schedule), feature blocks such as Reels or Shorts, and hidden recommendations. The Mac app adds time in desktop apps and focus sessions ([docs/desktop.md](docs/desktop.md)).

It measures behaviour, never the brain (D31). The design is in [the NeuralFeed 3 spec](docs/superpowers/specs/2026-12-19-attention-diet-design.md); every decision is in [docs/decisions.md](docs/decisions.md).

> **Status.** Tracking, storage, rollups, the topic classifier and the focus tools are built. The extension's popup, onboarding and dashboard come with the shared UI package; until then settings are written from the service worker console ([docs/manual-testing.md](docs/manual-testing.md)).

## How it works

```mermaid
flowchart LR
  subgraph Browser["Chrome"]
    CS["Content script<br/>platform adapter + attention tracker<br/>on granted sites only"] -->|"batches of events<br/>(no URLs, no text at rest)"| BG["Service worker<br/>validate, classify topic,<br/>store, roll up"]
    BG --> DB[("IndexedDB<br/>raw events 30 days,<br/>daily rollups")]
    BG --> DNR["declarativeNetRequest<br/>site rules, feature blocks"]
  end
  DB -.->|"native messaging (Mac app)"| APP["NeuralFeed for Mac"]
```

1. You grant each platform, or the whole browser. Content scripts are registered at runtime for granted sites only.
2. The tracker gives every attended second to one mode and, on feeds, to the one item in focus, so nothing is counted twice.
3. Batches are validated in the service worker. Text is classified into a topic in memory and dropped; only the registrable domain, category, durations, word-count bucket and topic are stored.
4. Daily rollups keep sums and histograms for good; the scoring core in [`packages/core`](packages/core) turns them into numbers ([docs/methodology.md](docs/methodology.md)).

Details: [docs/architecture.md](docs/architecture.md). Privacy: [docs/privacy.md](docs/privacy.md).

## Quickstart

Needs Node 22 and pnpm.

```bash
git clone https://github.com/Sbrvl/Neural-Feed && cd Neural-Feed
pnpm install
cd extension && pnpm build    # builds extension/.output/chrome-mv3
```

Open `chrome://extensions`, turn on Developer mode, click *Load unpacked* and pick `extension/.output/chrome-mv3`. Grant site access for the platforms you want tracked in the extension's details.

Run every check from the root: `pnpm lint && pnpm typecheck && pnpm test`, and `cd extension && pnpm e2e`. The Mac app: [docs/desktop.md](docs/desktop.md).

## Limitations

- **Site changes break detection.** Each platform's adapter is one folder with fixture tests, so a fix touches one place ([docs/manual-testing.md](docs/manual-testing.md)).
- **LinkedIn is read-only** (D25): no in-page changes, only URL-level blocks.
- **Topics are English only** until other languages are evaluated ([docs/evals.md](docs/evals.md)).
- **The extension cannot run while Chrome is closed**; the Mac app records that time.
- **"On screen" is not "looked at".** Attention is inferred from visibility, focus and input, never from gaze.

## Testing

| Suite | What it covers | Command |
|---|---|---|
| Core | rollups, metrics, comparisons, readout and goals, with property tests | `pnpm --filter @neuralfeed/core test` |
| Extension unit and component tests | adapters on fixtures, tracker, batcher, ingest, storage and migrations, classifier, categories, focus tools, block page, privacy of stored data | `cd extension && pnpm test` |
| End-to-end (Playwright) | the built extension in Chromium: a blocked site redirects to the block page | `cd extension && pnpm e2e` |

## Research service

`service/` is the TRIBE v2 inference service from NeuralFeed 2, kept as a standalone, tested research tool for clips you provide (D30). The extension does not use it. Setup and every deploy option: [docs/deploy.md](docs/deploy.md); the model: [docs/model-card.md](docs/model-card.md); variables: [.env.example](.env.example). Checks: `make lint test`.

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

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

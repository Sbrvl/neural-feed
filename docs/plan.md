# Plan

Goal: turn NeuralFeed into a public, privacy-first extension with an honest, documented method and a service anyone can run with their own keys. Evidence: `docs/research.md`. Reasoning: `docs/decisions.md`. Blockers that need the maintainer: `docs/blockers.md`.

## Target layout

```
extension/          WXT + TypeScript + React (popup, onboarding, dashboard, offscreen, content adapters)
service/            FastAPI app, neuralfeed_scoring package, Dockerfile, Space wrapper
docs/               architecture, evals, methodology, model card, privacy, deploy, decisions
.github/            CI per area, gitleaks, dependabot, templates
```

## PRs

All PRs target `clean-main` until the maintainer approves replacing `main` (blocker 3).

| # | Title | Contents | Depends on |
|---|---|---|---|
| 1 | docs: research, decisions and plan | this file, research, decisions, blockers | — |
| 2 | chore: monorepo layout and repo hygiene | move `hf_space`→`service`, `neurafeed`→`extension`; LICENSE, NOTICE, SECURITY, CONTRIBUTING, templates, dependabot; remove stale files | 1 |
| 3 | feat(scoring): versioned scoring package and API contract | pure scoring with injected atlas, sensory share, SCORING_VERSION, Pydantic v1 API schema with example results, regression fixtures, rewritten methodology, evals doc | 2 |
| 4a | feat(service): typed FastAPI v1 on the mock backend | app factory, settings, auth, upload and duration limits, rate limit, bounded queue, clip-scoped cache, hardened ffmpeg, structlog, OpenAPI export, service CI | 3 |
| 4b | feat(service): TRIBE v2 backend | real backend behind the same interface, `tribe_compat` with pinned upstream and linked issues, optional dependency group | 4a |
| 5 | build(service): Docker image, compose and deploy guide | uv multi-stage image, non-root, healthcheck, `docker compose up` (mock) and `--profile gpu`, HF Docker Space notes, Makefile, CI smoke test | 4b |
| 6 | feat(extension): TypeScript rewrite on WXT | typed message protocol, per-platform adapters with fixture tests, persisted queue with backoff, session auto-stop, sender checks, zod validation against the contract, IndexedDB store, Vitest, extension CI | 2 (contract text in this plan) |
| 7 | feat(extension): onboarding, popup and dashboard | design tokens, three-step onboarding, one-number popup, Notion-style dashboard, demo mode, keyboard shortcuts, dark mode, screenshots | 6 |
| 8 | docs: README, architecture, model card, privacy | Mermaid diagrams, data-flow disclosure, quickstart, configuration table, costs, limitations, roadmap | 5, 7 |

Tracks {3 → 4a → 4b → 5} and {6 → 7} run in parallel after PR 2; both follow the API contract below, which PR 3 encodes as Pydantic models and PR 6 as zod schemas. They join at PR 8.

## API contract v1

- Auth: `Authorization: Bearer <key>`.
- `POST /v1/analyze`, multipart: `clip` (WebM, ≤ 25 MB, ≤ 90 s), `clip_id` (`^[A-Za-z0-9_-]{1,64}# Plan

Goal: turn NeuralFeed into a public, privacy-first extension with an honest, documented method and a service anyone can run with their own keys. Evidence: `docs/research.md`. Reasoning: `docs/decisions.md`. Blockers that need the maintainer: `docs/blockers.md`.

## Target layout

```
extension/          WXT + TypeScript + React (popup, onboarding, dashboard, offscreen, content adapters)
service/            FastAPI app, neuralfeed_scoring package, Dockerfile, Space wrapper
docs/               architecture, evals, methodology, model card, privacy, deploy, decisions
.github/            CI per area, gitleaks, dependabot, templates
```

## PRs

All PRs target `clean-main` until the maintainer approves replacing `main` (blocker 3).

| # | Title | Contents | Depends on |
|---|---|---|---|
| 1 | docs: research, decisions and plan | this file, research, decisions, blockers | — |
| 2 | chore: monorepo layout and repo hygiene | move `hf_space`→`service`, `neurafeed`→`extension`; LICENSE, NOTICE, SECURITY, CONTRIBUTING, templates, dependabot; remove stale files | 1 |
). Returns an `AnalysisResult`. Errors: 400, 401, 413, 415, 422, 429 and 503 (both with `Retry-After`), 500; body `{"error": {"code", "message", "request_id"}}`.
- `AnalysisResult`: `clip_id`, `scoring_version`, `backend` (tribe | mock), `modality` (audiovisual | audio), `duration_s`, `networks` (seven Schaefer networks: visual, somatomotor, dorsal_attention, salience, limbic, control, default_mode; RMS magnitude), `sensory_share` [0, 1], `metrics` (seven bounded metrics), `profile` (sensory_led | control_led | default_mode_led | balanced), `timeseries` (`step_s` and z-scored series per network).
- `GET /v1/info` (no auth), `GET /healthz`, `GET /readyz`.

## Definition of done for every PR

- CI green (lint, types, tests, gitleaks).
- Reviewed by a fresh agent that has not seen the work (architecture, correctness, simplicity); findings posted as line comments, fixed in follow-up commits, each comment answered.
- Conventional commit messages, no personal data, no AI-authorship marks.
- UI PRs include screenshots and cite the design board behind each choice.

## Out of scope (roadmap)

Gradio wrapper for ZeroGPU (upstream #24); Firefox build; MCP tool over local history; opt-in research data donation; population baseline corpus for cross-user comparison; subcortical checkpoint.

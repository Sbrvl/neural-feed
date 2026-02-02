# Contributing

Thanks for helping. Please open an issue to discuss anything larger than a small fix before writing code.

## Layout

| Path | What | Toolchain |
|---|---|---|
| `extension/` | Chrome MV3 extension (WXT, TypeScript, React) | Node 22, pnpm workspace; checks from the root: `pnpm install && pnpm lint && pnpm typecheck && pnpm test` |
| `packages/core/` | `@neuralfeed/core`: the pure scoring core, shared by the extension and the Mac app | Same as `extension/` |
| `service/` | FastAPI inference service and scoring | Python 3.11, uv; checks: `make lint test` |
| `docs/` | Architecture, methodology, decisions | Markdown |

## Workflow

1. Branch from `main`: `feat/…`, `fix/…`, `docs/…`, `chore/…`.
2. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat(service): add rate limiting`).
3. Keep pull requests small and focused. Describe the why, include a test plan, and add screenshots for UI changes.
4. CI must be green.

## Quality bar

- Types everywhere: `mypy --strict` and TypeScript `strict`.
- No dead or commented-out code, no TODO without a linked issue, no silent `except`.
- New logic comes with a test. A change to scoring output must update `docs/methodology.md` and the scoring tests.
- Never commit secrets. `.env.example` lists every variable; your real values go in `.env`, which git ignores.

## Science

NeuralFeed reports model estimates, not measurements. Wording in the UI and docs must not claim to read an individual's brain, diagnose anything, or infer mental states such as "reward" from cortical activity. See `docs/decisions.md` (D1, D15).

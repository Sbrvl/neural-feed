# Contributing

Thanks for helping. Please open an issue to discuss anything larger than a small fix before writing code.

## Layout

| Path | What | Toolchain |
|---|---|---|
| `extension/` | Chrome MV3 extension (WXT, TypeScript, React) | Node 22 or later, pnpm 11 workspace |
| `packages/core/` | `@neuralfeed/core`: the pure scoring core, shared by the extension and the Mac app | Same |
| `ui/` | `@neuralfeed/ui`: design system and screens used by both apps | Same |
| `desktop/` | The Mac app: Rust core (`desktop/core`) and Tauri 2 shell (`desktop/app`) | Rust 1.85 or later, Xcode Command Line Tools |
| `scripts/` | Build-time tools for the topic model and the category lists | Same as `extension/` |
| `docs/` | Architecture, methodology, decisions | Markdown |

## Checks

Run before opening a pull request. GitHub Actions is not running at the moment, so these local checks are the gate; paste their results in the pull request.

```sh
pnpm install
pnpm lint && pnpm typecheck && pnpm test
```

If you touched `desktop/`, also run the Rust checks, and if you touched the bridge or `desktop/core/src/native.rs`, the contract test. Both commands are in the README under [Checks](README.md#checks). For UI changes, run the end-to-end tests (`cd extension && pnpm e2e`).

## Workflow

1. Branch from `main`: `feat/…`, `fix/…`, `docs/…`, `chore/…`. `main` is protected and changes land through pull requests.
2. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat(extension): add a feature block`).
3. Keep pull requests small and focused. Describe the why, include a test plan, and add screenshots for UI changes (synthetic data only).

## Quality bar

- Types everywhere: TypeScript `strict`; Rust passes `clippy -D warnings`.
- No dead or commented-out code, no TODO without a linked issue, no silently swallowed errors.
- New logic comes with a test. A change to scoring output must update `docs/methodology.md` and the scoring tests.
- A product or technical decision with real alternatives gets an entry in `docs/decisions.md`.
- No network calls. NeuralFeed keeps everything on the device (see `docs/privacy.md`).
- Never commit secrets. Local values go in `.env`, which git ignores; the pre-commit config runs gitleaks.

## Wording

NeuralFeed measures behaviour on screen, never the brain, and compares you only with your own past. Wording in the UI and docs must not diagnose anything or claim to know a person's mental state. See `docs/decisions.md` (D17) and the wording rules in `docs/design/system.md`.

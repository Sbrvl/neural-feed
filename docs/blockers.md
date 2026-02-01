# Blockers that need the maintainer

Things an outside contributor cannot do, because they need the owner's accounts or money. Updated 2026-12-20.

## Done

| Blocker | Resolution |
|---|---|
| Leaked keys in the old history | Done 2026-12-19: the old server and its key pair, and the old hosted demo and its tokens, were deleted, so nothing in the history still works. |
| Old history on `main` | Done: `main` holds the clean history, the temporary branch is gone, and `main` is protected (changes by pull request only). |
| Repo visibility | Done: the repository is public, with private vulnerability reporting on. |
| Unused research service | Done (D48): `service/` and its deploy files are deleted. |

## Open

| # | Blocker | Exact action | Unblocks |
|---|---|---|---|
| 1 | GitHub Actions does not run (account billing) | Fix billing in the account's GitHub settings, then re-run the workflows on `main`. Until then the checks run locally (README, Checks). | CI on every pull request |
| 2 | The Mac app is unsigned | Enrol in the Apple Developer Program, create a Developer ID Application certificate, and add signing and notarisation to the Tauri build. | A download that opens without a warning |
| 3 | No Chrome Web Store listing | Register a Chrome Web Store developer account, then submit `extension/.output/chrome-mv3` zipped, with the privacy answers from `docs/privacy.md`. Afterwards, connect the store id in the Mac app as well. | Installing without Developer mode |
| 4 | Live-site checks | Run `docs/manual-testing.md` with logged-in accounts on the six platforms after each adapter change. | Confidence that adapters match today's pages |
| 5 | Stale remote branches | Delete `dependabot/uv/service/…` (its folder no longer exists) and any merged feature branches. | A tidy branch list |

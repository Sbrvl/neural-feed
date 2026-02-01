# Blockers that need the maintainer

| # | Blocker | Exact action | Unblocks |
|---|---|---|---|
| 1 | ~~Leaked EC2 SSH key in old history~~ | **Done 2026-12-19:** the owner terminated the EC2 instance and deleted the `tribev2-key` key pair. | Publishing |
| 2 | ~~Leaked shared API key in old history~~ | **Done 2026-12-19:** the owner deleted the Hugging Face Space, so its `API_KEY` no longer exists, and its write token. | Publishing |
| 3 | `main` still holds the old history | Approve: `git push --force origin clean-main:main`, then delete the `clean-main` branch and set `main` as default. | Publishing |
| 4 | Repo visibility | After 1-3, flip to public yourself (steps in the final report). | — |

Until 3 happens, all work lands on `clean-main` through PRs.

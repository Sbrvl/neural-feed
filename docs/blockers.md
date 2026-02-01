# Blockers that need the maintainer

| # | Blocker | Exact action | Unblocks |
|---|---|---|---|
| 1 | Leaked EC2 SSH key in old history | AWS console → EC2 → Key pairs → delete the `tribev2` key pair. Then EC2 → Instances → terminate the instance that used it. Delete the local `tribev2-key.pem` file. | Publishing |
| 2 | Leaked shared API key in old history | Hugging Face → the NeuralFeed Space → Settings → Variables and secrets → set `API_KEY` to a new value (`openssl rand -hex 32`). Enter the same value in the extension's settings. | Publishing |
| 3 | `main` still holds the old history | Approve: `git push --force origin clean-main:main`, then delete the `clean-main` branch and set `main` as default. | Publishing |
| 4 | Repo visibility | After 1-3, flip to public yourself (steps in the final report). | — |

Until 3 happens, all work lands on `clean-main` through PRs.

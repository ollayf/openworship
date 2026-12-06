# OpenWorship: agent instructions

Use the words in [CONTEXT.md](CONTEXT.md) in code, messages and docs.

## The road to Prod

Every change takes this road, urgent fixes included:

```
<type>/<name> ──PR──> develop ──auto deploy──> Dev ──full test──> PR develop → main ──owner merges──> Prod
```

- Branch from `develop` as `feat/`, `fix/` or `chore/<name>` and open the pull request into
  `develop`.
- An agent may merge a pull request into `develop` once its CI is green. Each merge deploys
  `develop` to Dev.
- Merging `develop` into `main` is the release step, and only the owner merges it. An agent may
  open that pull request after the full test passes on Dev, and never merges it.
- A pushed branch is brought up to date by merging `origin/develop` into it, never by a rebase
  that would need a force-push.

## Three environments

Local, Dev and Prod share nothing (ADR 0008).

| Target | App | Keys | Test |
| --- | --- | --- | --- |
| `local` (default) | `cd backend && uv run python scripts/dev.py` | none; local Postgres and test people | `node e2e/run-all.mjs` |
| `dev` | https://openworship-dev.vercel.app | `backend/.env.dev` | `OW_E2E_TARGET=dev node e2e/run-all.mjs` |
| `prod` | https://openworship.vercel.app | `backend/.env.production` | `OW_E2E_TARGET=prod node e2e/run-all.mjs` |

- Local never touches Dev or Prod: build and test on Local, and leave `backend/.env.dev` and
  `backend/.env.production` unread.
- Test on Dev only after the pull request is merged into `develop` and its `deploy-dev` job
  succeeded. Dev gets the full test, with throwaway `@example.test` accounts.
- Check Prod only after a merge into `main`, with the `prod` target, which reads and changes
  nothing and cannot create an account.
- The `app-walkthrough` skill takes the same three targets.

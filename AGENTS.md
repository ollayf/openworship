# OpenWorship: agent instructions

Use the words in [CONTEXT.md](CONTEXT.md) in code, messages and docs.

## The road to Prod

Every change takes this road, urgent fixes included:

```
<type>/<name> ──PR──> develop ──auto deploy──> Dev ──full test──> PR develop → main ──owner merges──> Prod
```

- Branch from `develop` as `feat/`, `fix/` or `chore/<name>` and open the pull request into
  `develop`.
- A change the owner asks for is to be landed on Dev, where the owner tests it. The request is the
  yes to commit, push, open the pull request and squash merge it into `develop`; ask only about a
  decision that is the owner's to make.
- Land a change once it is proven on Local: its own test fails without it and passes with it, the
  commands in `.github/workflows/ci.yml` pass, the full Local test has 0 FAIL, and `check-commit`
  says READY. Merge when the pull request's CI is green. Each merge deploys `develop` to Dev.
- A change that `check-commit` does not pass, or that cannot be proven, is held on its branch
  while the rest lands. Report once at the end: what landed, what was held and why, and each
  decision made on the way.
- Merging `develop` into `main` is the release step. Only the owner merges it, with "Create a
  merge commit".
- Keep one release pull request from `develop` into `main` open for the owner. After a change
  lands on `develop`, open it, or bring the open one's title and description up to date. Its
  description holds all the owner needs to decide: what changes for a person, by pull request;
  what was checked on Local and on Dev, and what was not; what to try on Dev; what the release
  does to Prod and what the owner does by hand (migrations, settings); and each open decision.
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

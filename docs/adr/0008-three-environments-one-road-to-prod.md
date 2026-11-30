---
status: accepted
---

# Three environments, and one road to Prod

OpenWorship runs in three places that share nothing: Local (a developer's machine, local Postgres, test people), Dev (its own Supabase project and its own Vercel project) and Prod. Every change, urgent fixes included, takes the same road: a `feat/`, `fix/` or `chore/` branch, a pull request into `develop`, an automatic deploy of `develop` to Dev, the full end-to-end test on Dev, then a pull request from `develop` into `main`, whose merge deploys to Prod. An agent may merge into `develop`; only the repository's owner merges into `main`.

We chose a second Supabase project over sharing one because accounts, files, the database and the live channels all live there, so anything shared would let a test reach real data. We chose a second Vercel project over a preview deployment of the first because the nightly cleanup runs only on a project's production deployment, and because separate projects cannot read each other's keys.

## Consequences

- The full test, which creates and deletes throwaway accounts, runs on Dev only. Prod gets a check that reads and changes nothing.
- Each environment's keys live in their own git-ignored file (`backend/.env.dev`, `backend/.env.production`) and their own GitHub environment. Local never reads either file.
- Dev is public to anyone who has its address, and holds only test data.
- Migrations run against Dev on every merge into `develop`, so a migration has run on a hosted database before it reaches Prod.
- `develop` and `main` hold the same code after each release; a release that skips Dev is not possible without changing the workflow.

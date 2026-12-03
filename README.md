# OpenWorship

Software for preparing worship content and presenting it on screens. A React app (`frontend/`),
a FastAPI backend that owns every rule (`backend/`), and one Postgres database.

The vocabulary is in [CONTEXT.md](CONTEXT.md); the expensive-to-reverse decisions are in
[docs/adr/](docs/adr/); the rebuild plan, the phyto audit findings and where each item stands are
in [docs/plan.md](docs/plan.md).

## Run it on this machine

Needs Node 20+ and [uv](https://docs.astral.sh/uv/). No Docker, no internet, no Supabase project:
the database is a local Postgres that `pgserver` installs into `backend/.data/`.

```sh
cd frontend && npm install && cd ..
cd backend && uv sync && uv run python scripts/dev.py
```

That starts Postgres, applies the migrations, runs the backend on :8000 and the app on
http://localhost:5173. Sign in with one of the test people on the login page.

`uv run python scripts/dev.py --backend-only` skips the frontend.

## Three environments and the road to Prod

Local, Dev and Prod share nothing ([ADR 0008](docs/adr/0008-three-environments-one-road-to-prod.md)).
Every change, urgent fixes included, takes the same road:

```
<type>/<name> ──PR──> develop ──auto deploy──> Dev ──full test──> PR develop → main ──owner merges──> Prod
```

A merge into `develop` applies the migrations to Dev's database and deploys Dev. A merge into
`main` does the same for Prod, and only the repository's owner merges into `main`.

| | Local | Dev | Prod |
| --- | --- | --- | --- |
| When | While building, before a pull request | After the pull request is merged into `develop` and its `deploy-dev` job has finished | After `develop` is merged into `main` and its `deploy` job has finished |
| App | `cd backend && uv run python scripts/dev.py`, then http://localhost:5173 | https://openworship-dev.vercel.app | https://openworship.vercel.app |
| Data and sign-in | Local Postgres in `backend/.data/`; the test people on the login page | Dev's own Supabase project; throwaway `@example.test` accounts the tests create and delete | The real Supabase project; the check signs nobody in |
| Settings | `backend/.env.local` (optional, never hosted keys) | `backend/.env.dev`, git-ignored | `backend/.env.production`, git-ignored |
| Automated checks | `node e2e/run-all.mjs` | `OW_E2E_TARGET=dev node e2e/run-all.mjs` | `OW_E2E_TARGET=prod node e2e/run-all.mjs`, which reads and changes nothing |
| Walkthrough with the browser skill | `/app-walkthrough local` | `/app-walkthrough dev` | `/app-walkthrough prod` |

`backend/scripts/dev.py` always runs locally, whatever `backend/.env.local` holds. For a local app
on another port, set `OW_E2E_BASE=http://localhost:<port>`; it moves only the local target. Dev
runs sign the test accounts in with one-time login links and delete them, with their data, at
the end. An account the app would not delete keeps its sign-in and its line in
`e2e/.shots/accounts-dev.jsonl`, so the next run tries again, and the run fails. The `prod` target reads only the Supabase address and publishable key, and refuses
anything that would create an account or change data.

## Checks

```sh
cd backend && uv run pytest && uv run ruff check .
cd frontend && npm run check
node --test "e2e/tests/*.test.mjs"
```

`npm run check` runs the API-type drift check, lint, typecheck, unit tests and the architecture
rules (`frontend/scripts/check-architecture.mjs`): only `src/adapters/` may import Supabase, and
lower layers never import higher ones. The backend's `tests/test_architecture.py` checks the same
for Python.

Whole-app browser tests (two browsers, an Operator and a Screen, including a dropped connection
mid-session) run against the local stack with headless Microsoft Edge:

```sh
cd backend && uv run python scripts/dev.py   # in one terminal
node e2e/run-all.mjs                         # in another
```

After changing a backend route or schema, regenerate the frontend's types:

```sh
cd frontend && npm run api:generate
```

## Usage log and limits

Every call an **Agent** makes is checked against per-person limits and written to the usage log
(`backend/app/features/usage/`). The defaults are 60 calls a minute, 600 an hour and 3,000 a
day. Change them with `OW_USAGE_LIMITS__AGENT__MINUTE`, `..._HOUR` and `..._DAY`, or all at once
with `OW_USAGE_LIMITS='{"agent": {"minute": 60, "hour": 600, "day": 3000}}'`. A refused call is
logged but does not count. Lines are kept for `OW_USAGE_KEEP_DAYS` (90) days.

Read the log as plain text:

```sh
cd backend && uv run python scripts/usage_report.py              # Local
cd backend && uv run python scripts/usage_report.py dev --days 30
cd backend && uv run python scripts/usage_report.py production
```

`dev` and `production` take `OW_DATABASE_URL` from `backend/.env.dev` or
`backend/.env.production`. The report only reads.

## Hosted (Vercel + Supabase free plans)

The short version is below. [docs/hosted-setup.md](docs/hosted-setup.md) walks through every page
and option, with the values Dev and Prod use.

1. Create a Supabase project. Under Authentication, enable Google, Discord, GitHub and
   **Anonymous sign-ins** (Screens and Followers use them), and add
   `https://<your-domain>/auth/callback` as a redirect URL. Under Realtime settings, turn off
   **Allow public access**. Create a **private** Storage bucket; its name goes in
   `OW_SUPABASE_BUCKET` (default `media`).
2. Use the new API keys (publishable and secret). The legacy anon, service_role and JWT secret
   are not needed.
3. Create a Vercel project and set the variables in `backend/.env.example` with
   `OW_MODE=supabase`, plus `CRON_SECRET`. `vercel.json` builds the app, serves the backend from
   `api/index.py` and runs the daily purge. Vercel's own Git deploys are off: GitHub Actions
   deploys instead.
4. In the GitHub repository, add the secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`,
   `VERCEL_PROJECT_ID` and `OW_DATABASE_URL`. Every pull request runs the checks; every merge to
   `main` applies migrations and deploys to production (`.github/workflows/ci.yml`).

### A second environment

Dev is a second copy of the steps above: its own Supabase project (in its own Supabase
organization, so its free allowance is separate), its own Vercel project and its own GitHub
environment. `backend/scripts/push_env.py` does steps 3 and 4 for either environment from its
git-ignored keys file.

1. Create the Supabase project as in step 1, with `https://<dev-domain>/auth/callback` as the
   redirect URL, and the Vercel project, with its Git deploys off.
2. Fill in `backend/.env.dev` from `backend/.env.example` with `OW_MODE=supabase`, the new
   project's keys and `OW_PUBLIC_ORIGIN=https://<dev-domain>`. Add `VERCEL_TOKEN`, and
   `VERCEL_PROJECT_NAME` when the Vercel project is not called `openworship-dev`. The team id
   comes from `VERCEL_ORG_ID` in the shell or from the repository's `.vercel/project.json`
   (`vercel link`); the project id is looked up from Vercel with the token.
3. Run, signed in to the `gh` command-line tool:

   ```sh
   cd backend && uv run python scripts/push_env.py dev
   ```

   It refuses a file that shares a database, Supabase project or address with
   `backend/.env.production`. It sets every key in the file, except `VERCEL_*` and `OW_TEST_*`,
   on the Vercel project's production environment. It creates the GitHub environment `dev`
   when missing and sets its secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` and
   `OW_DATABASE_URL`, and its variable `VITE_SITE_URL` (from `VITE_SITE_URL` in the file, else
   `OW_PUBLIC_ORIGIN`). When the file has no `CRON_SECRET`, it makes one and saves it in the
   file. It names what it set and never prints a value. `push_env.py production` does the same
   for Prod.
4. Merge into `develop`: the `deploy-dev` job applies the migrations to Dev's database and
   deploys Dev as its Vercel project's production deployment, so the nightly cleanup runs there
   too.

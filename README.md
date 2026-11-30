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

## Testing: local or online

The two never share anything. Local testing uses the local Postgres and the test sign-in; the
live Supabase project and Vercel only ever serve the deployed app.

| | Local | Online |
| --- | --- | --- |
| When | While building, before a pull request | After the pull request is merged and the deploy job has finished |
| App | `cd backend && uv run python scripts/dev.py`, then http://localhost:5173 | https://openworship.vercel.app |
| Data and sign-in | Local Postgres in `backend/.data/`; the test people on the login page | The live Supabase project; throwaway `@example.test` accounts the tests create and delete |
| Settings | `backend/.env.local` (optional, never live keys) | `backend/.env.production`, git-ignored, read only by the online tests |
| Automated checks | `node e2e/run-all.mjs` | `OW_E2E_BASE=https://openworship.vercel.app node e2e/run-all.mjs` |
| Walkthrough with the browser skill | `/app-walkthrough local` | `/app-walkthrough online` |

`backend/scripts/dev.py` always runs locally, whatever `backend/.env.local` holds. Online runs
sign the test accounts in with one-time login links and delete them, with their data, at the end.

## Checks

```sh
cd backend && uv run pytest && uv run ruff check .
cd frontend && npm run check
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

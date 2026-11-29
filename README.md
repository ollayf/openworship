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

`uv run python scripts/dev.py --backend-only` skips the frontend. The script always uses the local
database and test sign-in, even when `backend/.env.local` holds Supabase settings; add `--supabase`
to run against the hosted project instead.

## Local or live

| Command (in `backend/`) | Data and sign-in | Check it with (from the repo root) |
| --- | --- | --- |
| `uv run python scripts/dev.py` | Local database, test people on the login page. Never touches the live project. | `node e2e/run-all.mjs` |
| `uv run python scripts/dev.py --supabase` | The app runs on this machine but uses the live Supabase project from `backend/.env.local`: real sign-in, real data. | `node e2e/hosted.mjs` |
| none: open the Vercel URL | The deployed app. | `node e2e/hosted.mjs https://openworship.vercel.app` |

Both modes open http://localhost:5173. Google sign-in on localhost needs
`http://localhost:5173/auth/callback` in Supabase's Redirect URLs.

`e2e/hosted.mjs` signs in as a test account whose email and password are `OW_TEST_EMAIL` and
`OW_TEST_PASSWORD` in `backend/.env.local`. It creates a song, a picture and a set, runs a live
session with a Screen and a Follower, then deletes what it made.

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

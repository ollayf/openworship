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

1. Create a Supabase project. Enable Google, Discord and GitHub under Authentication, with
   `https://<your-domain>/auth/callback` as a redirect URL. Create a public Storage bucket named
   `media`.
2. Apply the schema: `cd backend && OW_DATABASE_URL=<pooler URL, transaction mode> uv run alembic upgrade head`.
   Migration `0002` switches on row-level security everywhere and adds the listen-only Realtime
   policy for Screens and Followers.
3. Create a Vercel project from this repository and set the variables in
   `backend/.env.example` with `OW_MODE=supabase`, plus `CRON_SECRET`.
   `vercel.json` builds the app, serves the backend from `api/index.py` and runs the daily purge.

---
status: accepted
---

# The backend connects to Postgres directly and the repo owns the schema

The database is hosted by Supabase, but the backend does not use Supabase's data API or client library for tables. It connects to Postgres directly (SQLAlchemy), and every schema change is a numbered migration file in the repo (Alembic) applied by command. phyto's schema was 34 SQL files pasted into a dashboard by hand, with nothing proving the live database matched them; this makes the repo the single source of truth and keeps Supabase replaceable by any Postgres host.

## Consequences

- Supabase is used for four things only: hosting Postgres, sign-in, live channels and file storage. The browser signs in with Supabase and the backend verifies the token.
- Row-level security is switched on for every table with no policies granting access, so the public key can read nothing.
- Backend functions are short-lived, so they connect through the connection pooler, not straight to the database.
- Nobody changes the schema in the Supabase dashboard.

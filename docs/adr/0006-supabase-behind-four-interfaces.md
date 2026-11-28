---
status: accepted
---

# Every outside service sits behind an interface with a local implementation

The whole system must run and be tested on one laptop with no internet and no real Supabase project. So the four jobs Supabase does are each reached through a small interface with at least two implementations, chosen by configuration: the database (Supabase Postgres or a local Postgres), sign-in (Supabase Auth or a local test sign-in), the live channel (Supabase Realtime or a WebSocket served by the local backend) and file storage (Supabase Storage or a folder on disk). Application code never imports a Supabase library directly; only the implementations do.

## Consequences

- Automated tests run against local implementations and need no network or secrets.
- The frontend's live-channel client has the same two implementations as the backend's.
- A self-hosted deployment without Supabase is possible by configuration.
- The local implementations are real code that must be kept working, not test stubs.

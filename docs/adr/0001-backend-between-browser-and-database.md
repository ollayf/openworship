---
status: accepted
---

# The backend sits between the browser and the database

OpenWorship rebuilds phyto, which was local-first: the browser kept its own copy of the data in IndexedDB and synced it with Supabase directly, with access decided by row-level security policies. That sync layer took about five months of repeated fixes and still had two conflict rules, an in-memory outbox and at least one policy without a column guard. We decided that in OpenWorship every read and write goes through a backend API, which is the only thing that talks to the database and the only place access rules live. The app needs a connection at launch.

## Considered options

- **Local-first for everything, as in phyto.** Rejected: the sync problems are the cost of this design, not of how it was built.
- **Local-first for presenting only.** Deferred, not rejected. Presenting is the one moment where a dropped connection is a public failure, so a device cache for an opened set is planned as a later addition on top of the API.

## Consequences

- Live slide changes still reach screens through Supabase Realtime, because that is the one channel shared by all screens; the backend authorises the change and publishes it.
- Row-level security is a second line of defence only. The browser never queries tables directly.
- Anything that must be remembered between requests is stored in the database, since backend functions keep no memory.

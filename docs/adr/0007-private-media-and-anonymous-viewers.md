---
status: accepted
---

# Uploaded files are private, and Screens listen as anonymous viewers

Uploaded pictures and videos sit in a private Storage bucket. Item content and workspace settings store each file as a plain path, `/api/media/files/<workspace>/<file>.<ext>`. Every time the backend sends content out, it adds a signature that lasts 12 to 18 hours, and it signs only files that belong to the workspace being shown. Opening a signed path checks the signature, then redirects to a short-lived Supabase link (or, locally, serves the file from disk). Copying an Item to another workspace, or importing a file into one, copies the files along when the person belongs to both workspaces.

Screens and Followers have no account. With Supabase they sign in anonymously, ask `POST /api/live/listen` for a grant to one channel, and a policy on `realtime.messages` lets them read only the channels they hold an unexpired grant for. Nobody but the backend can send. This replaces a listen-only token that the backend signed with Supabase's legacy JWT secret, so the project needs only the publishable and secret keys.

## Consequences

- A leaked link stops working within a day, and an ended session's Screens get no new links.
- Signed links stay the same for six hours at a time, so browsers can cache them.
- Pages that stay open refresh their content every four hours to pick up new links.
- The backend never needs the legacy anon, service_role or JWT secret keys. Old key names are still read, so a project that has them keeps working.
- Anonymous sign-ins must be switched on in Supabase. Each Screen device creates one anonymous user. The daily purge removes anonymous users older than 30 days, along with expired grants.

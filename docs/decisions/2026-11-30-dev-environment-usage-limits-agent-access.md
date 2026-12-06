# Decisions of 2026-11-30: Dev environment, two fixes, usage limits, agent access

Agreed with the repository's owner on 2026-11-30. Four streams build this in parallel, each on
its own branch from this commit. See `CONTEXT.md` for the terms, and ADR 0008 and ADR 0009 for
the two decisions that are hard to reverse.

## The road to Prod

```
<type>/<name> ──PR──> develop ──auto deploy──> Dev ──full test──> PR develop → main ──owner merges──> Prod
```

- Every change takes this road, urgent fixes included.
- An agent merges a pull request into `develop` once CI is green. Only the owner merges into `main`.
- The full test (throwaway accounts, the 20-feature walkthrough) runs on Dev. Prod gets a check
  that reads and changes nothing.
- A pushed branch is brought up to date by merging `origin/develop` into it, never by a rebase
  that would need a force-push.

## Stream 1: `feat/dev-environment`

- Dev is a second Supabase project and a second Vercel project, sharing nothing with Prod.
- A push to `develop` runs the migrations against the Dev database and deploys the Dev Vercel
  project as its production deployment, so the nightly cleanup runs there too.
- GitHub environments `dev` and `production` hold the same secret and variable names.
- Dev signs in the way Prod does: Google, plus anonymous viewers for Screens and Followers.
- Dev's keys live in `backend/.env.dev`, git-ignored, read only by tests aimed at Dev.
- The end-to-end tests and the `app-walkthrough` skill take a target: `local` (default), `dev`
  or `prod`. `prod` never creates an account.

## Stream 2: `fix/screen-count-and-name-tag`

- With Supabase, a Screen checks in every 15 seconds. A Screen counts as connected when it
  checked in within the last 45 seconds.
- The phone remote shows the slide buttons within about 5 seconds of a Screen opening the
  Screen link, and returns to "waiting" up to 45 seconds after the last Screen closes.
- In a Group's catalogue, each Item and Set shows the name of the person who added it, their
  email only when they have no name, and "you" on the viewer's own.
- Migration `0004`.

## Stream 3: `feat/usage-limits`

- Limits are counted per person: 60 calls a minute, 600 an hour, 3,000 a day. The numbers are
  settings.
- A refused call tells the caller how long to wait, and does not count towards the limit.
- Every call is logged: who, which key, which Workspace, which tool, when, how long it took,
  how big it was, and whether it worked, was refused or failed.
- An error line also holds the kind of error, our own message and the field at fault. It never
  holds what was sent.
- Lines are kept 90 days, then removed by the nightly cleanup. A person's lines go when their
  account is deleted.
- There is no dashboard. A report command reads the log on Local, Dev or Prod.
- The feature is general: any part of the app can use it. Only agent access uses it for now.
- Migration `0005`.

The interface is fixed, and already stubbed in `backend/app/features/usage/service.py`:

- `Call(user_id, kind, name, key_id=None, workspace_id=None)`: `kind` names what is being
  limited (`"agent"` for agent access) and `name` the tool.
- `check(call)`: returns when the person is under every limit for `call.kind`. Otherwise it
  logs a refusal and raises `HTTPException(429)` whose detail is
  `{"message": "...try again in N minutes", "retry_after": <seconds>}`.
- `record(call, outcome, ms, size=0, error_kind=None, error_message=None, error_field=None)`:
  writes one line. It uses its own database session, so it still writes when the caller's
  transaction rolled back, and it never raises.

## Stream 4: `feat/agent-access`

- An Agent key is made in Settings, shown once and pasted into the Agent's setup. It never
  expires and can be switched off. At most 5 live keys per person per Workspace. Only a hash is
  stored.
- Anyone may make a key for their Personal workspace. In a Group, only the Owner and Admins.
- A key works in one Workspace and acts as the person who made it, with their current rights.
- It must work with Claude Code, Codex, Cursor and Claude Desktop. OAuth for the claude.ai and
  ChatGPT apps comes later.
- Eight tools:

  | Tool | What it does |
  | --- | --- |
  | `guide` | The rules and expected shape for each kind of Item and for a Set, with an example |
  | `view` | With no id, lists the Workspace's Sets and Items. With an id, one Item or Set in full |
  | `create_item`, `update_item`, `delete_item` | Songs, scripture passages and messages |
  | `create_set`, `update_set`, `delete_set` | A Set's name and its Items in order |

- An Agent can read a media Item but cannot create one or upload pictures.
- For scripture the Agent gives the reference and the version, and the backend fetches the words.
- Delete moves things to Recently deleted.
- `view` of one Item or Set returns each Slide in words, estimated warnings (such as "9 lines on
  this slide, the text will be small") and a Preview link: read-only, no account, valid one hour.
- There are no server-made pictures of Slides.
- An Agent cannot go live, or change Members or settings.
- An Agent's edits appear under its person's name, with no "made by an agent" label.
- In Settings, each key shows when it was last used. Settings also shows the address to connect
  to and a copy-paste setup line for Claude Code, Codex and Claude Desktop.
- Every tool call goes through `usage.check` first and `usage.record` after.
- Migration `0006`.

## Working in parallel

- Each stream writes its migration with `down_revision = "0003"`. When its turn to merge comes,
  it merges `origin/develop` and points `down_revision` at the newest migration there.
- Merge order into `develop`: stream 1, 2, 3, 4. Each is tested on Dev, then gets its own pull
  request from `develop` into `main`.
- Local ports per worktree, set with `OW_DEV_API_PORT` and `OW_DEV_WEB_PORT`:

  | Stream | API | Web |
  | --- | --- | --- |
  | Main checkout | 8000 | 5173 |
  | 1 | 8010 | 5183 |
  | 2 | 8020 | 5193 |
  | 3 | 8030 | 5203 |
  | 4 | 8040 | 5213 |

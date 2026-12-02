# OpenWorship Rebuild Plan

Plan dated 28 November 2026. Source: the "OpenWorship Rebuild Plan" artifact
(https://claude.ai/artifact/M94LUxHV2SNtu6XhZkFari). The status notes in
[Where things stand](#where-things-stand) were added after the build.

OpenWorship rebuilds phyto's features on a simpler shape: a React app, a Python backend that owns
every rule, and one Postgres database. It starts with an empty database and runs at no cost on
Vercel and Supabase's free plans.

## Decisions made

Six are recorded as decision records in `docs/adr/` because they are expensive to reverse; the
vocabulary is in `CONTEXT.md`.

| Question | Decision | Record |
| --- | --- | --- |
| Relationship to phyto | A fresh product with an empty database. A one-off import of phyto data was built, then removed with catalogue export and import. | ADR 0010 |
| Billing | None at launch. Each workspace has a `plan` column so paid plans can be added later. | |
| Shape | Browser → backend API → database. The browser never reads tables itself. | ADR 0001 |
| Offline | The app needs a connection, except that a live session survives a dropped connection on the operator's computer. Full offline start is a later addition. | ADR 0001, 0005 |
| Backend | Python with FastAPI. The frontend's types are generated from it. | ADR 0002 |
| Frontend | React and TypeScript built with Vite, with TanStack Router for pages. No Next.js. | |
| Hosting | Vercel's free plan for the app and backend, Supabase's free plan for the database, sign-in, live channel and files. | |
| Ownership | Every Set and Item belongs to exactly one Workspace. No grants, no per-person shares. | CONTEXT.md |
| Names | A **Set** is the list for one occasion (phyto's "gathering"). An **Item** is one song, passage, media deck or message (phyto's "set"). | CONTEXT.md |
| Items in Sets | A Set points at library Items. Editing an Item changes it in every Set; this-occasion-only choices live on its place in the Set. | CONTEXT.md |
| Item storage | One row per Item, with slides and settings in one JSON document that the backend checks. | ADR 0003 |
| Database access | The backend connects to Postgres directly. Schema changes are numbered migration files in the repo. | ADR 0004 |
| Screens | A new screen link for every live session. It stops working when the session ends. | CONTEXT.md |
| Session end | When the operator ends it, or after six hours without a slide change. | CONTEXT.md |
| Followers | A separate Set link shows the whole Set with chords, without an account, until switched off. | CONTEXT.md |
| Roles | Owner, Admin, Member. Every Member can edit, delete and present. Deleted content is recoverable for 30 days. | CONTEXT.md |
| Live authority | During a live session the operator's device decides the slide and tells the backend afterwards. | ADR 0005 |
| Outside services | Database, sign-in, live channel and files each sit behind an interface with a local implementation. | ADR 0006 |
| Code layout | `frontend/` and `backend/` in one repo, each organised by feature. | |
| Sign-in | Google, Discord and GitHub. No email is sent, so no domain is needed. | |

## Architecture

phyto's browser kept its own copy of the data and synced it with the database directly, alongside
three other services. OpenWorship puts one backend between the browser and everything else.

```
phyto today

 Browser (React app + its own copy of the data)
   |-- two-way sync, straight to the tables --> Supabase (database, sign-in, live channel 1)
   |------------------------------------------> Cloudflare Worker (pages, email, uploads)
   |------------------------------------------> Durable Object (screen room: live channel 2)
   '------------------------------------------> R2 (media files)
   live channel 3: between windows

OpenWorship

 Browser --every read and write--> Vercel (serves the app, runs the FastAPI backend)
    ^                                  |--> Supabase Postgres
    |                                  |--> Supabase Files
    |                                  |--> Supabase Sign-in
    |                                  '--publish--> Supabase Live channel
    '------------- slide changes pushed to Screens --------------'
```

The browser signs in with Supabase and sends its token with each request; the backend checks it.
The pushed slide changes are the only thing a browser receives without asking the backend.

## What it fixes

Each finding from the phyto audit, and what in this design answers it.

| Audit finding | Answer in OpenWorship |
| --- | --- |
| Three endpoints sent email without sign-in | No email at launch. Everything reachable without an account lives in one folder, `features/public/`, and can only read. |
| A screen room was readable by its address forever | A screen link lasts one live session, which ends itself after six hours. |
| A member-update rule had no column guard | The browser never touches tables. Rules are ordinary code in each feature's `service.py`; the database refuses the public key everything. |
| No schema source of truth (34 hand-applied files) | Numbered migrations in the repo, applied by command. Nobody edits the schema in a dashboard. |
| Two conflict rules; unsent changes held in memory | No sync layer. A save goes to the API with a version number, and a stale save is refused with a clear message. |
| Three giant page files; library code importing interface code | Pages only arrange features. Dependency direction is checked automatically on every change. |
| Three live channels doing overlapping work | One network channel, plus a direct link between windows on the same computer. |
| Tester gate enforced only in the browser | Removed. |
| About 29 unused packages; a data-fetching library installed but unused | A fresh dependency list. TanStack Query handles every API call. |
| No error tracking | Chosen and wired in Phase 0. See open items. |
| A secrets file tracked in git | Environment files are ignored from the first commit. phyto's keys still need rotating. |

## Free-plan budget

Limits were checked against the providers' pages on 28 November 2026. The usage column is a rough
estimate for 20 churches each running one service a week.

| Limit | Free allowance | Estimated use |
| --- | --- | --- |
| Vercel: backend requests | 1,000,000 / month | Tens of thousands. Editing and presenting make a few hundred calls per church per week. |
| Vercel: data transfer | 100 GB / month | Well under 1 GB. The app is a few megabytes, cached after first load. |
| Supabase: database size | 500 MB | About 10 MB per 1,000 Items at roughly 10 KB each. |
| Supabase: live connections | 200 at once | One per open Screen or Follower. 20 churches with 5 each is 100. |
| Supabase: live messages | 2,000,000 / month | About 300 slide changes × 5 listeners per service: roughly 120,000 a month. |
| Supabase: file storage | 1 GB | The tightest limit. Images fit; uploaded video does not. See open items. |
| Supabase: monthly users | 50,000 | Hundreds. |

**Two conditions on "free".** Vercel's free plan is for personal or non-commercial use, so it holds
only while OpenWorship charges nothing. Supabase pauses a free project after a week with no
activity, and someone must un-pause it by hand; that is acceptable while building and needs a
decision before churches rely on it.

## Domain model

The words below are the project's vocabulary. Table names, API paths, folder names and interface
text all use them.

```
 Workspace --owns--> Set --ordered--> Entry --points at--> Item --ordered--> Slide
 (personal  |         |
  or Group) |         |--optional--> Set link (for Followers)
            |         '--at most one at a time--> Live session --one--> Screen link (for Screens)
            '--owns--> Item
```

An Item can sit in many Sets through separate entries, and twice in the same Set. "Entry" is a
proposed word for an Item's place in a Set and is not yet in the glossary.

| Term | Meaning | In phyto |
| --- | --- | --- |
| **Workspace** | The single owner of content: a Personal workspace or a Group. | A user, plus groups, grants and shares |
| **Group** | A workspace shared by several Members, with one Owner and any number of Admins. | Group |
| **Set** | An ordered list of Items for one occasion. | Gathering |
| **Item** | A titled sequence of Slides of one kind: song, scripture, media or message. | Set |
| **Slide** | One screenful within an Item. | Slide |
| **Live session** | The period during which one Set is being presented. | `is_live` on a gathering |
| **Operator** | The person controlling the current Slide. | Presenter |
| **Screen** / **Screen link** | A display showing only the current Slide, and the per-session address it opens. | Screen room, slug |
| **Follower** / **Set link** | A person reading the whole Set on their own device, and the address they open. | Phone view, share token |

**"Set" has swapped meaning.** phyto's "set" is an Item here, and phyto's "gathering" is a Set.
Anything ported from phyto is renamed on the way in, never copied by name.

## Schema

Eleven tables replace phyto's fourteen and its JSON blobs with no checks. Every content table
carries `workspace_id`, so the access rule everywhere is one question: does this person have a
membership in that workspace? Ids are UUIDs and times are stored in UTC.

**`users`** (Phase 1). One row per person, created on first sign-in. The app keeps its own table so
it does not depend on the sign-in provider's.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid, primary key | The id issued by the sign-in service |
| `email` | text, unique | From the sign-in provider, verified |
| `display_name` | text | |
| `created_at` | timestamp | |

**`workspaces`** (Phase 1). Personal workspaces and Groups are the same table, so content never
needs to know which kind owns it.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid, primary key | |
| `kind` | text | `personal` or `group` |
| `name` | text | |
| `personal_user_id` | uuid, unique, nullable | Set only on a personal workspace; guarantees one per person |
| `plan` | text, default `free` | The slot for future billing |
| `settings` | json | Language, default background and text settings |
| `created_at`, `deleted_at` | timestamp | |

**`memberships`** (Phase 1). Who may use a workspace. A personal workspace has exactly one row.
This is the only table the access check reads.

| Column | Type | Notes |
| --- | --- | --- |
| `workspace_id`, `user_id` | uuid, together the primary key | |
| `role` | text | `owner`, `admin` or `member`; the database allows one owner per workspace |
| `created_at` | timestamp | |

**`items`** (Phase 1). One row per song, passage, media deck or message. phyto's `mixed` kind is
not carried over.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid, primary key | |
| `workspace_id` | uuid | The owner |
| `kind` | text | `song`, `scripture`, `media` or `message` |
| `title` | text | |
| `content` | json | Slides and settings, checked by the backend against the definition for its kind |
| `format` | integer | Which version of that definition the document follows |
| `search_text` | search index | Title and words, rebuilt on save, for lyric search |
| `version` | integer | Goes up on every save; a save from an older version is refused |
| `created_by`, `updated_by` | uuid | |
| `created_at`, `updated_at`, `deleted_at` | timestamp | `deleted_at` marks it deleted; removed for good after 30 days |

**`sets`** (Phase 1).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid, primary key | |
| `workspace_id` | uuid | The owner |
| `title` | text | |
| `version` | integer | As for Items; covers the Set's entries too |
| `created_by`, `updated_by` | uuid | |
| `created_at`, `updated_at`, `deleted_at` | timestamp | |

**`set_entries`** (Phase 1). An Item's place in a Set. This is where this-occasion-only choices
live, which phyto kept in two JSON columns on the gathering.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid, primary key | The same Item may appear twice in a Set |
| `workspace_id` | uuid | Repeated here so the database itself can refuse an Item from another workspace |
| `set_id`, `item_id` | uuid | |
| `position` | integer | Order within the Set |
| `arrangement` | json, nullable | The order sections are used in this Set |
| `hidden_sections` | json, nullable | Sections left out in this Set |

**`live_sessions`** (Phase 1). Replaces `is_live`, the slide indexes on the gathering, and the
Durable Object's memory.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid, primary key | |
| `workspace_id`, `set_id`, `operator_id` | uuid | The database allows one unended session per Set |
| `screen_code` | text, unique | The long random part of the screen link |
| `state` | json | Current entry and slide, blackout, clear, video command |
| `seq` | integer | Counts the operator's changes, so a late message never overwrites a newer one |
| `started_at`, `last_change_at`, `ended_at` | timestamp | Treated as ended six hours after `last_change_at` |

**`set_links`** (Phase 2). A row exists while a Set's link is switched on. Deleting the row
switches it off; replacing the code cuts off old copies of the link.

| Column | Type | Notes |
| --- | --- | --- |
| `set_id` | uuid, primary key | At most one link per Set |
| `code` | text, unique | |
| `created_by`, `created_at` | | |

**`media_files`** (Phase 2). One row per uploaded file, so each workspace's storage use can be
counted and limited, and unused files cleaned up.

| Column | Notes |
| --- | --- |
| `id`, `workspace_id` | uuid |
| `storage_key`, `content_type`, `bytes`, `sha256` | The checksum lets the same file be stored once |
| `created_by`, `created_at`, `deleted_at` | |

**`invitations`** (Phase 3). An invitation is a link an Admin copies and sends themselves, since no
email is sent at launch.

| Column | Notes |
| --- | --- |
| `id`, `workspace_id` | uuid |
| `role`, `code` | text; the role the invited person will get |
| `created_by`, `expires_at`, `accepted_by`, `accepted_at`, `revoked_at` | |

**`feedback`** (Phase 3). `id`, `user_id` (nullable), `category`, `message`, `device`,
`created_at`. Requires sign-in, unlike phyto's.

### What an Item's content looks like

An illustrative song document. The exact fields are fixed in Phase 1, working from phyto's
`src/lib/types.ts`, where one slide type has about 35 optional fields covering every kind. Here
each kind gets its own short definition.

```json
{
  "format": 1,
  "layout": "standard",
  "linesPerSlide": 2,
  "sections": [
    { "id": "v1", "name": "Verse 1",
      "lines": ["Amazing grace, how sweet the sound",
                "That saved a wretch like me"] },
    { "id": "v2", "name": "Verse 2",
      "lines": ["'Twas grace that taught my heart to fear",
                "And grace my fears relieved"] }
  ],
  "template": { "align": "center", "textCase": "mixed" }
}
```

### Tables phyto has that OpenWorship does not

| phyto table | Why it goes |
| --- | --- |
| `group_sets`, `set_shares` | Grants and per-person shares are replaced by single ownership. |
| `deletions` | Existed so that sync could tell other devices about deletions. There is no sync. |
| `account_slugs`, `profiles` | Gave each account a permanent screen address. Screen links are now per session. |
| `workspace_settings` | Folded into `workspaces.settings`. |
| `gathering_sets` | Becomes `set_entries`, which also takes over arrangements and hidden sections. |
| `transparency_entries`, `contributors` | Donations ledger and volunteer applications are out of scope. |

## Live sessions

The operator's device loads the whole Set, with its images, when the session starts. From then on
it changes slides itself and reports each change. Nothing on the operator's side waits for the
network.

```
 Operator's device                 Backend                         Screen
   1. start live session  ------->
      <------- screen link and QR code
                                           <------- 2. open link: what is live?
                                           -------> current slide, then listen
   3. next slide: shown at once
      on the projector window
   4. report slide (change no. 42) ------->
                                           -------> 5. pushed through the live channel

 If the internet drops, steps 4 and 5 pause and step 3 carries on.
```

Step 3 never depends on steps 4 and 5. A Screen that joins late or reloads repeats step 2 and gets
the last reported slide.

- The backend never runs a timer. Whenever a Screen asks what is live, a session whose last change
  was more than six hours ago is treated as ended.
- A Follower works the same way through a Set link, but receives the whole Set and a pointer to
  the current slide.
- Screens and Followers must be able to listen to the live channel and never to send on it. How
  that is enforced is the first thing to prove in Phase 0; see open items.

## API

The Phase 1 surface. Every route except the last group requires a signed-in user and checks their
membership of the workspace involved.

| Route | What it does |
| --- | --- |
| `GET /api/me` | The signed-in person and their workspaces. Creates the person and their personal workspace on first call. |
| `GET, POST /api/workspaces/{id}/items` | List and search Items; create one. |
| `GET, PUT, DELETE /api/items/{id}` | Read, save (with version number) and delete an Item. |
| `GET, POST /api/workspaces/{id}/sets` | List Sets; create one. |
| `GET, PUT, DELETE /api/sets/{id}` | Read a Set with its entries and Items; save its title and entries; delete it. |
| `GET /api/scripture` | Fetch a passage in a version. The key for the Bible text service stays on the backend. |
| `POST /api/sets/{id}/live` | Start a live session; returns the screen link. |
| `PUT /api/live/{id}/state` | The operator reports a slide change. |
| `POST /api/live/{id}/end` | End the session. |
| `GET /api/public/screens/{code}` | No account. The current slide for a screen link, and how to listen for changes. |

FastAPI publishes a description of these routes and their data shapes. A build step turns it into
`frontend/src/api/`, and the build fails if the generated files are out of date, so the two sides
cannot drift apart.

## Folders

```
openworship/
├── CONTEXT.md        glossary
├── docs/adr/         decision records
├── backend/
├── frontend/
├── e2e/              whole-app browser tests
├── dev/              local database, test data
└── vercel.json       routes /api to the backend

backend/
├── app/
│   ├── main.py       builds the app
│   ├── settings.py   picks local or Supabase
│   ├── db.py         database connection
│   ├── access.py     who is signed in; may they use this workspace
│   ├── features/
│   └── adapters/
├── migrations/       numbered schema changes
└── tests/            mirrors features/

backend/app/features/
├── workspaces/   router.py  schemas.py  service.py  models.py
├── items/        router.py  schemas.py  service.py  models.py
│                 content/   song.py  scripture.py  media.py  message.py
├── sets/
├── live/
├── scripture/
└── public/       everything without an account

backend/app/adapters/
├── signin/        base.py  supabase.py  local.py
├── live_channel/  base.py  supabase.py  local.py
└── storage/       base.py  supabase.py  local.py

frontend/src/
├── routes/       one small file per page
│                 login  home  item.$id  set.$id  present.$setId  output  screen.$code  follow.$code
├── features/
│   ├── auth/  workspaces/  sets/
│   ├── items/    song/  scripture/  media/  message/
│   ├── present/  the Operator's view
│   └── follow/   Screen and Follower views
├── slides/       draws a Slide, used everywhere
├── api/          generated; never hand-edited
├── adapters/     live channel, sign-in
├── components/ui/
└── lib/          helpers with no interface code
```

| File | Its one job |
| --- | --- |
| `router.py` | Receives a web request, calls the service, returns the reply. No rules. |
| `schemas.py` | The shape of each request and reply. The frontend's types come from here. |
| `service.py` | The rules: who may do what, and what a valid change is. |
| `models.py` | The tables. |

### Three rules, checked on every change

- **Dependencies point one way.** Routes use features; features use slides, api, adapters,
  components and lib. Nothing lower imports anything higher.
- **Only `adapters/` may import a Supabase library.**
- **Everything reachable without an account lives in `features/public/`**, so one folder answers
  "what can a stranger do?".

## Testing offline

The whole system runs on one laptop with no internet and no Supabase project. One setting chooses
the column.

| Job | Production | Laptop and tests |
| --- | --- | --- |
| Database | Supabase Postgres, through its connection pooler | A local Postgres, with the same migrations applied |
| Sign-in | Supabase Auth with Google, Discord and GitHub | A local sign-in page that lets you pick a test person |
| Live channel | Supabase Realtime | A WebSocket served by the local backend |
| Files | Supabase Storage | A folder on disk |

| Kind of test | What it covers | Needs |
| --- | --- | --- |
| Backend tests | Every rule in every `service.py`, against a real local database | Local Postgres |
| Frontend tests | Slide drawing, song splitting, editors | Nothing |
| Whole-app tests | Two browsers, an Operator and a Screen, running a Set end to end, including with the network switched off mid-session | The local stack |
| Adapter checks | The Supabase implementations of the four interfaces | A Supabase project; run before a release, not on every change |

## Phases

Each phase ends with something that can be used. The schema supports Groups from Phase 1, so later
phases add screens and routes without changing existing tables.

**Phase 0 · An empty app that runs everywhere**
- Folder structure, with the three rules checked automatically
- Local stack started by one command; first migration; generated frontend types
- The four interfaces, each with its local and Supabase implementation
- Test runners for backend, frontend and whole-app tests
- Deployed to Vercel and Supabase
- Two short experiments: a Screen can listen to the live channel and cannot send; the Vite
  frontend and FastAPI backend deploy as one Vercel project

Done when: you can sign in on the deployed site and on your laptop with the internet off, and see
an empty home page in both.

**Phase 1 · One person prepares and presents a service**
- Sign-in with Google, Discord or GitHub; personal workspace
- Song Items and scripture Items, with search
- Sets, with per-Set arrangement and hidden sections
- Live session: Operator view, projector window, screen link with QR code, six-hour auto-end
- One background and basic text settings

Done when: you run a real service from it, and the projector window keeps working when you switch
the wifi off.

**Phase 2 · The rest of the content, and Followers**
- Media Items (images, video, PDF and PowerPoint import, auto-advance) and message Items
- Song extras: chords, multi-language, call and response; scripture in two versions
- Set link and the Follower view; remote control from a phone
- Song search from the bundled song database

Done when: every kind of Item phyto can show, OpenWorship can show, and a band follows a Set on
their phones without accounts.

**Phase 3 · Churches**
- Groups, roles and invitation links
- Copy an Item between workspaces; 30-day recovery of deleted content
- Export and import (built, then removed: ADR 0010)
- Site pages: about, updates, feedback, legal
- One-off import of your own phyto data (built, then removed: ADR 0010)

Done when: a second church uses it without your help, and your phyto library is in OpenWorship.

**Later (not scheduled)**
- Offline cache, so a reload or a cold start works with no connection
- Email sign-in codes and invitation emails, once there is a domain
- Mobile app, with Apple sign-in and direct connections between devices
- Billing, and the hosting decision that comes with it

**Left out**
- Tester gate, contributor application form, donations and the public finance ledger

## Reuse from phyto

phyto stays untouched in its own folder as the reference. Code moves across one feature at a time
and is renamed to the new vocabulary as it moves.

| | What | Examples in phyto's `src/lib` |
| --- | --- | --- |
| Carries over | Drawing and fitting slides; splitting songs; chords; multi-language and call-and-response layouts; verse references; media timing; the visual components | `slide-fit`, `fit-text`, `sections`, `chords`, `multiling`, `arrangements`, `verse-ref`, `media-auto-advance` |
| Rewritten | Pages, data loading, sign-in, the live channel, and the backend in Python | `store`, `auth`, `remote-client`, `bible`, the route files |
| Dropped | Everything that existed to keep two copies of the data in agreement | `sync`, `db`, `push-retry`, `set-rekey`, `group-grants`, `pending-gathering-deletes`, `account-slug`, `testers` |

## Open items

Things this plan assumes and has not proved, and choices still to make. The first three are
answered by Phase 0.

| Item | Status in the plan |
| --- | --- |
| **Screens must not be able to send on the live channel.** | Supabase's simplest channels let any listener also send. Two candidate fixes: a private channel with a listen-only pass issued by the backend, or treating each push as a nudge to ask the backend for the slide. Phase 0 tries the first. |
| **One Vercel project for both folders.** | Vercel's Services feature does this and is in beta. Its examples pair FastAPI with Next.js; none were found with Vite. The fallback is two linked Vercel projects. |
| **Database connections from short-lived backend copies.** | Supabase's guidance is its shared pooler in transaction mode, one connection per running copy, with prepared statements switched off. To be confirmed with the chosen Python driver. |
| **Supabase pausing after a quiet week.** | Acceptable while building. Needs a decision before churches depend on it. |
| **Video and the 1 GB file limit.** | Decide in Phase 2: links and YouTube only, a size cap per workspace, or a second file store behind the same interface. |
| **Bible text and the bundled song database.** | The licence terms of the sources phyto uses have not been checked for a new product. |
| **Song documents: store sections, or store cut slides?** | The example above stores sections and cuts slides on screen. phyto stores cut slides and allows hand-placed breaks. To be settled when the song definition is written. |
| **"Entry" as the word for an Item's place in a Set.** | Proposed here; not yet agreed or in the glossary. |
| **Error reporting.** | phyto had none. A free service is to be chosen in Phase 0. |
| **Purging deleted content after 30 days.** | Needs a daily scheduled job; Vercel's free plan includes one. To be confirmed. |
| **Google's sign-in screen shows the Supabase address.** | Cosmetic. Fixed by owning a domain. |
| **phyto's tracked secrets file.** | `.dev.vars.watch` in the phyto repo is in git with entries named for a Supabase admin key and an AI service key. Whether they are live was not checked. Rotate them. |

## Where things stand

Written after the build, 28 November 2026.

### Phases

| Phase | Status |
| --- | --- |
| 0 | Done locally: folder rules checked by `frontend/scripts/check-architecture.mjs` and `backend/tests/test_architecture.py`; one-command local stack (`backend/scripts/dev.py`); migrations; generated API types with a drift check; local and Supabase versions of each interface; backend, frontend and whole-app test runners. **Not deployed** to Vercel and Supabase yet. |
| 1 | Done. |
| 2 | Done, including PDF import, chords, multi-language, call and response, the Follower view and the phone remote. |
| 3 | Done: groups, roles, invitation links, copy between workspaces, Recently deleted and site pages. Export and import, `.phyto` files and the one-off phyto import included, were built and then removed (ADR 0010). |

### How the build differs from the plan

- **Frontend folders.** phyto's interface was carried over whole to keep its look, so
  `frontend/src` keeps phyto's `routes/ components/ hooks/ lib/` layout instead of `features/`.
  Supabase is only imported from `src/adapters/`, and the layering rule is checked on every run.
- **Names inside the frontend code** stay phyto's (`gathering`, `set`); the database, API, backend
  and interface text use Set and Item.
- **Screen routes** are `/screen/$code` and `/follow/$code`; old `/g/$token` links redirect.
- **Scripture** goes through `/api/scripture/youversion/...` and `/api/scripture/bolls/...`
  proxies rather than one passage route, so phyto's reference parsing stays in the browser.

### Open items

| Item | Status |
| --- | --- |
| Screens must not send | Built as a private Realtime channel. Screens sign in anonymously, the backend grants each one a single channel (`POST /api/live/listen`), and a policy on `realtime.messages` lets viewers read only granted channels (migration `0003`, ADR 0007). Tested against a stand-in for Supabase's `realtime` and `auth` schemas on local Postgres: a viewer reads only its granted channel, never after the grant expires, and cannot send. **Still to check against a real Supabase project.** |
| One Vercel project | Set up in `vercel.json` with the backend at `api/index.py`, not the Services beta. The entry point loads from `requirements.txt` alone in a clean environment. **Not yet deployed.** |
| Pooler connections | Built: no connection pool on the backend side and prepared statements off (`backend/app/db.py`). Not yet run against Supabase's pooler. |
| Supabase pausing | Still open. |
| Private files | Uploaded files are in a private bucket and reach browsers through signed links that last 12 to 18 hours (ADR 0007). |
| Legacy keys | Not needed: the backend uses the publishable and secret keys, and checks sign-ins against Supabase's published signing keys. |
| Deploys | GitHub Actions runs every check on each pull request; a merge to `main` applies migrations and deploys to Vercel (`.github/workflows/ci.yml`). |
| Video and 1 GB | A per-workspace storage cap (`OW_WORKSPACE_MEDIA_QUOTA_BYTES`, 200 MB default) and a 50 MB per-file limit; YouTube and links need no storage. |
| Bible and song licences | Still open. |
| Store sections or cut slides | Settled on cut slides, as phyto does, so phyto's editors and hand-placed breaks carry over unchanged. |
| "Entry" | Used in the schema and API (`set_entries`); not yet added to `CONTEXT.md`. |
| Error reporting | Sentry, switched on only when `OW_SENTRY_DSN` (backend) or `VITE_SENTRY_DSN` (frontend) is set. |
| 30-day purge | A daily Vercel cron calls `/api/maintenance/purge`, protected by `CRON_SECRET`. |
| Google shows the Supabase address | Still open; needs a domain. |
| phyto's tracked secrets file | Still open: rotate those keys in the phyto project. |

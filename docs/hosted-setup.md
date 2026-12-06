# Hosted setup, step by step

How to build a hosted OpenWorship environment from nothing: every page to open, every option
to pick, and what each one is for. Prod was built this way, and Dev is a second run of the
same steps with the values in the "Dev" column. See ADR 0008 for why there are two.

Screen names and labels are as they were in December 2026. Dashboards move things around; the
setting names below are the stable part to search for.

## What you end up with

```
            Google Cloud                    GitHub (ollayf/openworship)
        (one OAuth client for               merge to develop ─► deploy Dev
          "Sign in with Google")            merge to main    ─► deploy Prod
                  │                                  │
                  ▼                                  ▼
 Supabase project (one per environment)     Vercel project (one per environment)
 ├─ Postgres database   ◄─────────────────  ├─ the web app (static files)
 ├─ Sign-in (Google, anonymous Screens)     ├─ the backend (api/index.py, Tokyo)
 ├─ Realtime (live channels)                └─ nightly cleanup (04:00 UTC)
 └─ Storage (private media bucket)
```

Two environments share nothing except the Google OAuth client, the Vercel team and the GitHub
repository.

| | Dev | Prod |
| --- | --- | --- |
| Address | `https://openworship-dev.vercel.app` | `https://openworship.vercel.app` |
| Supabase organization | `OpenWorship Dev` | the first one |
| Supabase project | `openworship-dev` | `openworship` |
| Storage bucket | `openworship-media-dev` | `openworship-media-prod` |
| Vercel project | `openworship-dev` | `openworship` |
| GitHub environment | `dev` | `production` |
| Keys file (git-ignored) | `backend/.env.dev` | `backend/.env.production` |
| Deployed by | a merge into `develop` | a merge into `main` |

## Before you start

Accounts, all on free plans: GitHub, Supabase, Vercel (sign up with GitHub), Google Cloud.

Tools on your machine, with the versions last used:

| Tool | Version | Sign in with |
| --- | --- | --- |
| `gh` (GitHub) | 2.105 | `gh auth login` |
| `vercel` | 68 | nothing: it uses the token in the keys file |
| `uv` (Python) | 0.13 | |
| `node` | 26 | |

Rules that keep the environments apart:

- Never copy a value from one environment's keys file into the other's. Make a new one.
- Never paste a secret into a chat, an issue or a committed file.
- Every keys file is git-ignored (`.env*`), and so is the Google client file (`*.client.json`).

The order below matters in two places: the Supabase project must exist before the Google step
(Google needs its callback address), and the Vercel project must exist before the settings are
sent (step 6).

## 1. Supabase: the project

### 1.1 Organization

One organization per environment, so each gets its own free allowance.

1. Open https://supabase.com/dashboard.
2. Click the organization name at the top left, then **New organization**.
3. Fill in:

   | Field | Choose |
   | --- | --- |
   | Name | `OpenWorship Dev` (Prod uses the organization you signed up with) |
   | Type | Personal |
   | Plan | Free |

4. Click **Create organization**.

### 1.2 New project

1. Inside the organization, click **New project**.
2. Fill in:

   | Field | Choose | Why |
   | --- | --- | --- |
   | Project name | `openworship` or `openworship-dev` | |
   | Database password | Click **Generate a password**, then save it in your password manager | Shown once. It goes into `OW_DATABASE_URL` in step 1.8 |
   | Region | **Northeast Asia (Tokyo)** | The backend runs in Tokyo (`hnd1` in `vercel.json`). A database elsewhere makes every request slower. **It cannot be changed later** |
   | Data API / security options | Any choice | The app never uses Supabase's Data API: the backend talks to Postgres directly, and migration `0002` locks every table. If offered, the tightest choices are fine |

3. Click **Create new project** and wait a minute or two for it to finish setting up.

The project's id is the random word in its address, `https://<project id>.supabase.co`.

Dev's database was created in Seoul by mistake. It works, but a database-backed request takes
about 0.5 s there against about 0.17 s on Prod. To fix it, make a new Dev project in Tokyo and
repeat sections 1 to 6 for it.

### 1.3 Sign-in settings

Left menu: **Authentication → Sign In / Providers**.

Under **User Signups**:

| Switch | Set to | Why |
| --- | --- | --- |
| Allow new users to sign up | On (the default) | |
| Allow manual linking | Off (the default) | |
| **Allow anonymous sign-ins** | **On** | Screens and Followers have no account. They sign in anonymously to listen to one live channel (ADR 0007). With it off, no Screen ever shows a slide |
| Confirm email | On (the default) | |

Click **Save changes**. Supabase shows a warning about anonymous users; it does not apply
here, because the backend refuses anonymous users everywhere except the one listen request,
and every table is locked.

Under **Auth Providers**, leave **Email** as it is (on by default). Google is set up in
section 2.

Left menu: **Authentication → Attack Protection**. Leave **Enable Captcha protection** off.
The app does not send a CAPTCHA answer, so turning it on breaks every sign-in.

### 1.4 Addresses

Left menu: **Authentication → URL Configuration**.

| Field | Dev | Prod |
| --- | --- | --- |
| Site URL | `https://openworship-dev.vercel.app` | `https://openworship.vercel.app` |
| Redirect URLs → **Add URL** | `https://openworship-dev.vercel.app/auth/callback` | `https://openworship.vercel.app/auth/callback` |

Click **Save** after each. The Site URL is where Supabase sends people when no address is
given; the redirect URL is the only page it may send a signed-in person back to.

### 1.5 Realtime

Left menu: **Realtime → Settings**.

| Switch | Set to | Why |
| --- | --- | --- |
| Allow public access | **Off** | With it on, anyone who knows a channel's name could listen and send. Off means only people the backend has granted may listen, and nobody but the backend may send |

Click **Save**.

### 1.6 Storage

Left menu: **Storage → New bucket**.

| Field | Choose | Why |
| --- | --- | --- |
| Name | `openworship-media-dev` or `openworship-media-prod` | Must match `OW_SUPABASE_BUCKET` exactly |
| Public bucket | **Off** | Files are reached only through links the backend signs |
| Restrict file size | **On**, `50 MB` | |
| Restrict MIME types | **On**, the list below | The same list the backend accepts (`ALLOWED` in `backend/app/features/media/service.py`) |

```
image/jpeg, image/png, image/webp, image/gif, image/svg+xml, video/mp4, video/webm, video/quicktime
```

Click **Create**. Add no policies: the backend uses the secret key.

### 1.7 Keys

Left menu: **Project Settings → API Keys**.

- Copy the **Publishable key** (starts `sb_publishable_`).
- Under **Secret keys**, copy the default one (starts `sb_secret_`), or click **New secret
  key** if there is none.

Ignore the **Legacy API keys** tab (anon, service_role) and the JWT secret. The app uses none
of them.

### 1.8 The four values for the keys file

| Variable | Where to find it |
| --- | --- |
| `OW_SUPABASE_URL` | **Project Settings → Data API → Project URL**, `https://<project id>.supabase.co` |
| `OW_SUPABASE_PUBLISHABLE_KEY` | Section 1.7 |
| `OW_SUPABASE_SECRET_KEY` | Section 1.7 |
| `OW_DATABASE_URL` | The **Connect** button at the top of the page → **Transaction pooler** (port `6543`). Copy the address and replace `[YOUR-PASSWORD]` with the database password from 1.2 |

Use the transaction pooler, not the direct connection or the session pooler: the backend runs
as short-lived functions that open many brief connections.

## 2. Google Cloud: "Sign in with Google"

One OAuth client serves every environment. Do 2.1 to 2.3 once; for a new environment do only
2.4 and 2.5.

### 2.1 Project

1. Open https://console.cloud.google.com.
2. Click the project picker at the top, then **New project**.
3. Project name: `openworship-prod`. Leave Organization as it is. Click **Create**, then
   select the new project in the picker.

### 2.2 Consent screen

This is the page people see when Google asks "OpenWorship wants to access your account".

1. Left menu: **Google Auth Platform** (older consoles: **APIs & Services → OAuth consent
   screen**). Click **Get started**.
2. Fill in:

   | Step | Field | Choose |
   | --- | --- | --- |
   | App information | App name | `OpenWorship` |
   | App information | User support email | your address |
   | Audience | | **External** (anyone with a Google account) |
   | Contact information | Email | your address |
   | Finish | | Tick the agreement, then **Create** |

3. Leave **Data Access** (scopes) untouched. The app asks only for name, email and profile
   picture, which need no approval.
4. Open **Audience** and click **Publish app**. While the status is "Testing", only test
   users you list can sign in. With only the basic scopes, publishing needs no Google review.

### 2.3 OAuth client

1. **Google Auth Platform → Clients → Create client** (older consoles: **APIs & Services →
   Credentials → Create credentials → OAuth client ID**).
2. Fill in:

   | Field | Choose |
   | --- | --- |
   | Application type | **Web application** |
   | Name | `OpenWorship web` |
   | Authorized JavaScript origins | Leave empty. They are for Google's in-page buttons, which the app does not use |
   | Authorized redirect URIs | Add the callback address from 2.4, one per environment |

3. Click **Create**. A box shows the **Client ID** (ends `.apps.googleusercontent.com`) and
   the **Client secret** (starts `GOCSPX-`). Click **Download JSON** and keep the file as
   `googleauth.client.json` in the project folder; it is git-ignored. The secret is hard to
   see again later, so this file is the copy to keep.

### 2.4 Tell Google about a Supabase project

Google sends people back to Supabase, never straight to the app, so the address it needs is
Supabase's.

1. In Supabase: **Authentication → Sign In / Providers → Google**. A panel opens. Near the
   bottom, copy **Callback URL (for OAuth)**. It is
   `https://<project id>.supabase.co/auth/v1/callback`.
2. In Google: open the client from 2.3, scroll to **Authorized redirect URIs**, click
   **+ Add URI**, paste, and click **Save**. Keep the addresses already listed.

Google can take a few minutes to accept a new address. Until then sign-in fails with
`redirect_uri_mismatch`.

### 2.5 Give Supabase the client

In the same Supabase Google panel:

| Field | Choose | Why |
| --- | --- | --- |
| Enable Sign in with Google | **On** | |
| Client IDs | The Client ID from `googleauth.client.json` | One value, no commas |
| Client Secret (for OAuth) | The Client secret from the same file | |
| Skip nonce checks | **Off** | Only for iPhone apps, and less safe |
| Allow users without an email | **Off** | The app needs every account to have an email |
| Callback URL (for OAuth) | Nothing to fill in | Copied in 2.4 |

Click **Save**.

## 3. Vercel: the project

### 3.1 Create it

Everything the project needs is in `vercel.json`: no framework, the build command, the
backend function in Tokyo (`hnd1`), the nightly cleanup, and Vercel's own Git deploys switched
off so that only GitHub Actions deploys.

For the first project, from the repository root:

```sh
vercel link
```

Answer: your team, **no** existing project, name `openworship`, directory `./`. It writes
`.vercel/project.json` (git-ignored), which holds the team id that step 6 reads.

For a further environment, add a project to the same team:

```sh
vercel project add openworship-dev
```

The project gets the address `https://<project name>.vercel.app` if nobody else holds it. Do
not connect the Git repository in the dashboard; nothing needs it.

### 3.2 Token

One token per environment, so that revoking one never breaks the other.

1. Vercel dashboard: your avatar → **Account Settings → Tokens**.
2. Fill in:

   | Field | Choose |
   | --- | --- |
   | Token name | `openworship-dev deploy` or `openworship deploy` |
   | Scope | Your team (not "Full Account") |
   | Expiration | Your choice. When it expires, make a new one and rerun step 6 |

3. Click **Create** and copy the token straight into the keys file as `VERCEL_TOKEN`. It is
   shown once.

Leave the dashboard's **Environment Variables** page alone. Step 6 fills it.

## 4. The keys file

Create `backend/.env.dev` or `backend/.env.production`. These ten lines are all it needs:

```sh
OW_MODE=supabase
OW_PUBLIC_ORIGIN=https://<address>
VITE_SITE_URL=https://<address>
OW_SUPABASE_BUCKET=<bucket name from 1.6>
OW_SUPABASE_URL=<from 1.8>
OW_SUPABASE_PUBLISHABLE_KEY=<from 1.7>
OW_SUPABASE_SECRET_KEY=<from 1.7>
OW_DATABASE_URL=<from 1.8>
VERCEL_TOKEN=<from 3.2>
CRON_SECRET=<leave this line out: step 6 makes it and saves it here>
```

| Line | What it is for |
| --- | --- |
| `OW_MODE` | `supabase` switches the backend from the local stand-ins to Supabase |
| `OW_PUBLIC_ORIGIN` | The app's address, used in share links and to check where requests come from |
| `VITE_SITE_URL` | The same address, built into the web app for page titles and link previews |
| `CRON_SECRET` | Lets only Vercel's nightly job call the cleanup. This file is the only copy |

Optional lines: `OW_YOUVERSION_APP_KEY` (Bible versions read from YouVersion) and
`OW_SENTRY_DSN` (error reports).

A YouVersion key reads only the versions its owner was granted in YouVersion's developer portal,
not every version YouVersion lists. NIV needs its own grant from its publisher, made in that
portal; until it is granted, NIV is refused like any other version the key may not read. The
server asks YouVersion which versions the key may read, keeps that list for a day, and the app
offers only those plus the versions that need no key (ESV, KJV, NKJV, NLT and the others read
from bolls.life). A new scripture Item starts in NIV only when the key may read it, and in ESV
otherwise. An Item already saved in a version the key may not read keeps its words; importing in
that version again says "NIV isn't available with this server's YouVersion key. Pick another
version." If the list cannot be read, the app behaves as with no key and asks again a few minutes
later. A version granted later shows up within a day, or at the next deployment.

Agent access and its usage limits need no line of their own: the limits (60 calls a minute, 600
an hour and 3,000 a day for each person) are defaults in `backend/app/settings.py`.

## 5. GitHub

The repository needs nothing set by hand: step 6 creates the environment and fills it.

Worth doing once, under **Settings → Branches → Add branch ruleset** for `main`: require a
pull request before merging, and require the status checks `backend` and `frontend`. Neither
`main` nor `develop` is protected today, so "only the owner merges into `main`" is a habit,
not something GitHub enforces.

## 6. Send the settings

From the repository, signed in to `gh`:

```sh
cd backend && uv run python scripts/push_env.py dev
```

or `push_env.py production`. It reads only that environment's keys file, and:

1. refuses a file that shares a database, Supabase project or address with the other file;
2. makes `CRON_SECRET` when the file has none, and saves it in the file;
3. sets every line except `VERCEL_*` on the Vercel project's production environment;
4. creates the GitHub environment when missing, and sets its secrets `VERCEL_TOKEN`,
   `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` and `OW_DATABASE_URL` and its variable
   `VITE_SITE_URL`. It looks the two ids up itself.

It prints the names it set and never a value. Run it again whenever a value changes, then
deploy again, because Vercel applies new values only to new deployments.

Prod was set up before this script existed. Its four secrets and `VITE_SITE_URL` sit at
repository level, and the GitHub environment `production` is still empty; the deploy falls
back to the repository-level values. Running `push_env.py production` once fills the
environment properly.

## 7. First deploy

| Environment | How | What runs |
| --- | --- | --- |
| Dev | Merge a pull request into `develop` | CI, then `deploy-dev`: migrations on Dev's database, build, deploy |
| Prod | Merge `develop` into `main` | CI, then `deploy`: the same against Prod |

Watch it with `gh run list --branch develop --limit 1` (or `main`).

## 8. Check it

| Check | Command or action | Expect |
| --- | --- | --- |
| The app is up and on Supabase | `curl -s https://<address>/api/config` | `"signin":"supabase"`, this environment's Supabase address, `"providers":["google"]` |
| The cleanup is locked | `curl -s -o /dev/null -w "%{http_code}" https://<address>/api/maintenance/purge` | `401` |
| Google sign-in | Open `/login`, click Google | You land on the home page, signed in |
| Dev, everything | `OW_E2E_TARGET=dev node e2e/run-all.mjs` (about 9 minutes) | No `FAIL` line; ends with `Removed … test accounts` and no `could not remove` |
| Prod, read-only | `OW_E2E_TARGET=prod node e2e/run-all.mjs` | No `FAIL` line. It creates nothing |
| Agent calls are logged | `cd backend && uv run python scripts/usage_report.py dev --days 7` (or `production`) | Calls per day, per person and per tool, refusals and errors |

## When something is wrong

| What you see | Cause | Fix |
| --- | --- | --- |
| A Screen stays on "waiting" and never shows a slide | Anonymous sign-ins are off | 1.3 |
| Every sign-in fails after a settings change | CAPTCHA protection was switched on | 1.3 |
| Google says `redirect_uri_mismatch` | The Supabase callback address is not in the Google client, or was added minutes ago | 2.4 |
| After Google, you land on the wrong site or the Site URL | The app's `/auth/callback` address is not in Redirect URLs | 1.4 |
| Only you can sign in with Google | The consent screen is still in "Testing" | 2.2, step 4 |
| Uploads fail with a size or type error | Bucket limits differ from the backend's | 1.6 |
| Pictures do not load | Bucket name differs from `OW_SUPABASE_BUCKET`, or the bucket is missing | 1.6, 4 |
| `push_env.py` stops with "forbidden" | The token's scope is not the team | 3.2 |
| The deploy fails at "Apply database migrations" | Wrong password or the wrong pooler in `OW_DATABASE_URL` | 1.8 |
| The site answers with a "project paused" page | A free Supabase project pauses after about a week unused | Open the Supabase dashboard and click **Restore** |
| Everything is slow | The database is not in Tokyo | 1.2 |
| Every page times out in the tests, on Prod too | This Mac is nearly out of memory, which stalls the test browser's graphics | Close apps or restart, then run again |

## Settings at a glance

"Checked" means the value was read back from the live Prod project on 2026-11-30. "By hand"
means it was set in a dashboard and cannot be read back with the keys the app holds.

| Where | Setting | Value | Prod |
| --- | --- | --- | --- |
| Supabase, new project | Region | Northeast Asia (Tokyo) | checked |
| Authentication → Sign In / Providers | Allow anonymous sign-ins | On | checked |
| same page → Google | Enable Sign in with Google | On | checked |
| same panel | Skip nonce checks | Off | by hand |
| same panel | Allow users without an email | Off | by hand |
| same page → Email | Email | On, the default | checked |
| Authentication → Attack Protection | Enable Captcha protection | Off | by hand |
| Authentication → URL Configuration | Site URL | The environment's address | by hand |
| Authentication → URL Configuration | Redirect URLs | `<address>/auth/callback` | by hand |
| Realtime → Settings | Allow public access | Off | by hand, last seen On on 2026-11-29; the read-only check now fails while it is On |
| Storage → bucket | Public bucket | Off | checked |
| Storage → bucket | Restrict file size | On, 50 MB | checked |
| Storage → bucket | Restrict MIME types | On, the list in 1.6 | checked |
| Google client | Application type | Web application | by hand |
| Google client | Authorized redirect URIs | Each Supabase project's callback address | by hand |
| Google consent screen | Audience, status | External, published | by hand |
| Vercel | Framework, region, build, cron, Git deploys off | From `vercel.json` | checked |
| Vercel | Token scope | The team | by hand |
| GitHub | Environments | `dev` filled; `production` empty, see step 6 | checked |

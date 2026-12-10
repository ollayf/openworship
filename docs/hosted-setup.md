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
 ├─ Sign-in (Google, anonymous Screens)     ├─ the backend (api/index.py, same region as the database)
 ├─ Realtime (live channels)                └─ nightly cleanup (04:00 UTC)
 └─ Storage (private media bucket)
```

Two environments share nothing except the Google Cloud project (each environment has its own
OAuth client in it), the Vercel team and the GitHub repository.

| | Dev | Prod |
| --- | --- | --- |
| Address | `https://openworship-dev.vercel.app` | `https://openworship.vercel.app` |
| Supabase organization | `OpenWorship Dev` | the first one |
| Supabase project | `openworship-dev` | `openworship` |
| Region (database and backend) | Southeast Asia (Singapore), `sin1` | Southeast Asia (Singapore), `sin1` |
| Storage bucket | `openworship-media-dev` | `openworship-media-prod` |
| Google client file (git-ignored) | `googleauth-dev.client.json` | `googleauth.client.json` |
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
   | Database password | Click **Generate a password**, copy it, and save it in your password manager | Letters and numbers only, so nothing in the database address needs escaping. It goes into `OW_DATABASE_URL` in 1.8 |
   | Region | The environment's region from the table at the top: **Southeast Asia (Singapore)** for both Dev and Prod | The backend must run in the same region (section 3.1 and the `VERCEL_REGION` line in section 4). A database far from the backend makes every request slower. **It cannot be changed later** |

3. Under **Data access** (it may sit under "Security options" or "Advanced"):

   | Box | Set to | Why |
   | --- | --- | --- |
   | Enable Data API | **Off** (untick) | The app never uses it: the backend talks to Postgres directly (ADR 0001). Off closes a door to the tables. Sign-in, Realtime and Storage work without it |
   | Grant API access to new tables automatically | **Off** (untick) | Nothing new is exposed by accident |
   | Enable RLS on new tables automatically | **On** (tick) | Every table starts locked. The migrations lock every table too; the backend is not affected, because it connects as the database owner |

4. Click **Create new project**.
5. Wait until **Project Overview** stops saying "Setting up…" (a minute or two). The settings below
   need a finished project.

The project's id is the random word in its address, `https://<project id>.supabase.co`.

**Project Overview** is the first item in the left menu, with the house icon. Clicking the green
Supabase logo at the top left also opens it.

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

Left menu: **Authentication → Rate Limits**. Supabase allows 30 anonymous sign-ins an hour from
one network address. Every Screen and Follower uses one, and so does each controlling laptop and
phone (once per browser). When the limit is reached, a new Screen stays on "Waiting for the
operator" until the hour is over. Supabase's documentation says the limit can be changed on this
page, but on 10 December 2026 the page showed no box for anonymous sign-ins. Leave it: the default
is enough for Dev and for a small church. To raise it anyway, the documented way is Supabase's
Management API (the field `rate_limit_anonymous_users`), which needs a personal access token from
**Account → Access Tokens**.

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
| `OW_SUPABASE_URL` | **Project Overview** (house icon, top of the left menu): the address under the project name, with a **Copy** button. Or **Project Settings → General → Project ID**, written as `https://<project id>.supabase.co`. Nothing after `.supabase.co`. The Data API page does not show it while the Data API is off |
| `OW_SUPABASE_PUBLISHABLE_KEY` | Section 1.7 |
| `OW_SUPABASE_SECRET_KEY` | Section 1.7 |
| `OW_DATABASE_URL` | The **Connect** button at the top of the page → **Transaction pooler** (port `6543`). Copy the address and replace `[YOUR-PASSWORD]`, brackets included, with the database password from 1.2. The user part looks like `postgres.<project id>` and the host like `aws-1-<region>.pooler.supabase.com` |

Use the transaction pooler, not the direct connection or the session pooler: the backend runs
as short-lived functions that open many brief connections.

Lost the password, or the database says "password authentication failed"? Left menu
**Database → Settings** (in Database's own menu, under Configuration) → **Database password →
Reset database password → Generate a password**, copy it, then **Reset password**. Put it in
`OW_DATABASE_URL`, and wait a minute or two: the pooler can refuse the new password for a short
while after a reset. There is no Database page under Project Settings.

## 2. Google Cloud: "Sign in with Google"

Each environment has its own OAuth client, in one Google Cloud project. Do 2.1 and 2.2 once;
for each environment do 2.3 to 2.5. Moving an environment to a new Supabase project needs only
2.4 and 2.5, with the client it already has.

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
   | Name | `OpenWorship web` for Prod, `OpenWorship web dev` for Dev |
   | Authorized JavaScript origins | Leave empty. They are for Google's in-page buttons, which the app does not use |
   | Authorized redirect URIs | The callback address of this environment's Supabase project, from 2.4 |

3. Click **Create**. A box shows the **Client ID** (ends `.apps.googleusercontent.com`) and
   the **Client secret** (starts `GOCSPX-`). Click **Download JSON** and keep the file in the project
   folder as `googleauth.client.json` (Prod) or `googleauth-dev.client.json` (Dev); both are
   git-ignored. The secret is hard to
   see again later, so this file is the copy to keep.

### 2.4 Tell Google about a Supabase project

Google sends people back to Supabase, never straight to the app, so the address it needs is
Supabase's.

1. In Supabase: **Authentication → Sign In / Providers → Google**. A panel opens. Near the
   bottom, copy **Callback URL (for OAuth)**. It is
   `https://<project id>.supabase.co/auth/v1/callback`.
2. In Google: **Google Auth Platform → Clients**, open this environment's client from 2.3 (its
   Client ID matches the one in its `.client.json` file), scroll to **Authorized redirect
   URIs**, click **+ Add URI**, paste, and click **Save**. Keep the addresses already listed
   until the old project is deleted.

Google can take a few minutes to accept a new address. Until then sign-in fails with
`redirect_uri_mismatch`.

### 2.5 Give Supabase the client

In the same Supabase Google panel. Open the client file with `open -e googleauth-dev.client.json`
(Dev) or `open -e googleauth.client.json` (Prod): never mix them up.

| Field | Choose | Why |
| --- | --- | --- |
| Enable Sign in with Google | **On** | |
| Client IDs | The `client_id` value from this environment's client file | One value, no commas |
| Client Secret (for OAuth) | The `client_secret` value from the same file | |
| Skip nonce checks | **Off** | Only for iPhone apps, and less safe |
| Allow users without an email | **Off** | The app needs every account to have an email |
| Callback URL (for OAuth) | Nothing to fill in | Copied in 2.4 |

Click **Save**.

## 3. Vercel: the project

### 3.1 Create it

Everything the project needs is in `vercel.json`: no framework, the build command, the
backend function's region, the nightly cleanup, and Vercel's own Git deploys switched off so
that only GitHub Actions deploys.

`vercel.json` names Tokyo (`hnd1`), where Prod used to be. Each environment names its own region
in the keys file (`VERCEL_REGION`, section 4), and the deploy runs the backend there instead. Dev
and Prod both use `sin1` (Singapore).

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

Create `backend/.env.dev` or `backend/.env.production`. These lines are all it needs:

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
VERCEL_REGION=sin1
CRON_SECRET=<leave this line out: step 6 makes it and saves it here>
```

| Line | What it is for |
| --- | --- |
| `OW_MODE` | `supabase` switches the backend from the local stand-ins to Supabase |
| `OW_PUBLIC_ORIGIN` | The app's address, used in the Sheet link and the Projection link and to check where requests come from |
| `VITE_SITE_URL` | The same address, built into the web app for page titles and link previews |
| `VERCEL_REGION` | Where the backend runs, next to the database. Without it the deploy uses `vercel.json`'s `hnd1` (Tokyo), far from a Singapore database |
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
   `VITE_SITE_URL`. It looks the two ids up itself;
5. sets the environment's variable `VERCEL_REGION` from the keys file, or removes it when the
   file has none. The deploy then runs the backend in that region.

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

## 9. Moving an environment to a new Supabase project

For a new region, or a fresh start. A Supabase project cannot change region, so the move is a new
project. On 10 December 2026 Dev moved this way from Seoul to Singapore, and Prod from Tokyo to
Singapore. The new project starts empty: songs, Sets and accounts in the old one do not come
across. Prod chose to start fresh.

You:

1. Supabase: make the new project as in 1.2, in the organization the environment already uses.
   Choose the region, the generated password and the three **Data access** boxes.
2. Wait until Project Overview stops saying "Setting up…".
3. Do 1.3 (sign-in switches, CAPTCHA off, rate limits left as they are), 1.4 (Site URL and
   Redirect URL), 1.5 (Realtime public access off) and 1.6 (the bucket, with the same name as
   in the keys file).
4. Do 2.4 and 2.5 with the environment's own client file. Keep the old project's callback
   address in Google for now.
5. In the keys file, replace only `OW_SUPABASE_URL`, `OW_SUPABASE_PUBLISHABLE_KEY`,
   `OW_SUPABASE_SECRET_KEY` and `OW_DATABASE_URL` (1.7, 1.8). Leave every other line as it
   is. If the region changed, set `VERCEL_REGION` to match (section 4). To copy the old data
   across later, save the old four values somewhere first: the copy needs the old
   `OW_DATABASE_URL`.
6. Never paste a key into a chat.

Then (an agent may do these):

7. Check the new project before anything uses it: the database answers with the password,
   `/auth/v1/settings` lists `google`, `email` and `anonymous_users`, an anonymous sign-in
   works, the bucket is private with the 50 MB limit and the eight types, and Realtime answers
   a public channel with "PrivateOnly".
8. `push_env.py <environment>` (section 6).
9. Deploy (section 7). The deploy's first step creates every table in the new database. For
   Prod the deploy is the release: the owner merges `develop` into `main`.
10. Check it (section 8). `curl -sI https://<address>/api/config | grep x-vercel-id` shows the
    backend's region as the second code, for example `sin1::sin1::…`.

You, about a week later:

11. Delete the old Supabase project (**Project Settings → General → Delete project**).
12. Remove the old project's callback address from the environment's Google client (2.4).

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
| Everything is slow | The database and the backend are in different regions | 1.2, `VERCEL_REGION` in section 4 |
| "password authentication failed" for `postgres.<project id>` | Wrong password in `OW_DATABASE_URL`, or a reset a moment ago | Reset it as at the end of 1.8, wait two minutes |
| The Data API page shows no Project URL | The Data API is off, as it should be | Take the address from Project Overview (1.8) |
| Rate Limits has no box for anonymous sign-ins | The dashboard did not offer it on 10 December 2026 | Leave the default (1.3) |
| No **Database** page under Project Settings | The password reset lives under the left menu's **Database → Settings** | End of 1.8 |
| Every page times out in the tests, on Prod too | This Mac is nearly out of memory, which stalls the test browser's graphics | Close apps or restart, then run again |

## Settings at a glance

"Checked" means the value was read back from the live Prod project on 2026-12-10. "By hand"
means it was set in a dashboard and cannot be read back with the keys the app holds.

| Where | Setting | Value | Prod |
| --- | --- | --- | --- |
| Supabase, new project | Region | Southeast Asia (Singapore), for Dev and Prod | checked |
| Supabase, new project | Enable Data API | Off | by hand |
| Supabase, new project | Grant API access to new tables automatically | Off | by hand |
| Supabase, new project | Enable RLS on new tables automatically | On | by hand |
| Authentication → Rate Limits | Anonymous sign-ins | Supabase's default, 30 an hour per address | not offered in the dashboard |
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
| Google client | One per environment | `OpenWorship web` (Prod), the Dev client in `googleauth-dev.client.json` | by hand |
| Google client | Authorized redirect URIs | That environment's Supabase callback address | by hand |
| Google consent screen | Audience, status | External, published | by hand |
| Vercel | Framework, region, build, cron, Git deploys off | From `vercel.json` | checked |
| GitHub, environment `dev` | Variable `VERCEL_REGION` | `sin1` | set by `push_env.py dev` |
| Vercel | Token scope | The team | by hand |
| GitHub | Environments | `dev` filled; `production` empty, see step 6 | checked |

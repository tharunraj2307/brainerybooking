# Brainery Career Session Booking — Netlify + Supabase deployment

This folder is a complete, ready-to-deploy version of the booking app. Instead of
the browser holding all the data (like the Claude-artifact version), it now talks
to a real database (Supabase/Postgres) through small serverless functions
(Netlify Functions). PINs are hashed with bcrypt and are **never** sent to, or
stored in, the browser or the client-side code — see "How PIN security works"
at the bottom.

## What's in this folder

```
brainery-booking/
  netlify.toml              site + functions config
  package.json               dependencies for the functions
  .env.example                which environment variables to set (template only)
  public/
    index.html                the app (same look as before)
    app.js                     frontend logic — calls the API, never touches PINs
    logo.png                   your logo
  netlify/functions/
    auth-login.js              the ONLY place a PIN is ever checked (server-side)
    people.js                  list/add/remove BDEs & resource persons, reset PINs
    bookings.js                create/edit/cancel — conflict & block checks live here
    blocks.js                  availability blocks (resource person unavailability)
    feedback.js                session feedback (resource person, own sessions only)
    schools.js                 school autosuggest list
    _supabase.js, _auth.js     shared server-side helpers
  supabase/
    schema.sql                 run this once in Supabase to create the tables
```

## Step 1 — Create the Supabase project

1. Go to [supabase.com](https://supabase.com) → New project.
2. Pick a name, a database password (save it somewhere safe — you likely won't
   need it again since we won't connect directly to Postgres), and a region
   close to India (e.g. Singapore).
3. Once the project is ready, go to **SQL Editor → New query**, paste the
   entire contents of `supabase/schema.sql`, and click **Run**. This creates
   the `bdes`, `resource_persons`, `bookings`, `blocks`, and `schools` tables
   and locks them down with Row Level Security so that nothing is readable or
   writable directly from a browser — only through your server-side functions.
4. Go to **Project Settings → API**. You'll need two values in Step 3:
   - **Project URL** (e.g. `https://xxxxx.supabase.co`)
   - **service_role key** (this is a powerful secret key — treat it like a
     password; never put it in the frontend code or commit it to GitHub)

## Step 2 — Push this folder to GitHub

From inside this `brainery-booking` folder:

```bash
git init
git add .
git commit -m "Brainery career session booking app"
```

Create a new empty repository on GitHub (github.com → New repository, don't
add a README/license there), then:

```bash
git remote add origin https://github.com/<your-username>/<your-repo>.git
git branch -M main
git push -u origin main
```

## Step 3 — Create the Netlify site

1. Go to [app.netlify.com](https://app.netlify.com) → **Add new site → Import
   an existing project** → choose GitHub → pick the repo you just pushed.
2. Build settings: Netlify should auto-detect everything from `netlify.toml`
   (publish directory `public`, functions directory `netlify/functions`).
   Leave the build command empty — there's no build step, just static files
   plus functions.
3. Before clicking Deploy, go to **Site configuration → Environment
   variables** and add these four (see `.env.example` for the format):

   | Key | Value |
   |---|---|
   | `SUPABASE_URL` | your Supabase Project URL from Step 1 |
   | `SUPABASE_SERVICE_ROLE_KEY` | your Supabase service_role key from Step 1 |
   | `JWT_SECRET` | a long random string — generate one with `openssl rand -base64 48`, or any password generator |
   | `ADMIN_PIN` | the PIN you want for Admin login, e.g. `230788` |

4. Click **Deploy site**. Netlify will build and give you a live URL like
   `https://brainery-booking.netlify.app` (you can rename it, or attach your
   own domain later, under **Domain management**).

## Step 4 — First login and set up your team

1. Open your new site URL. Click the **Admin** tab, enter any email address
   and the `ADMIN_PIN` you set in Netlify.
2. Go to the **People** tab and add each BDE (Mr. Balaraman, Mr. Ibrahim, …)
   and each resource person (Surya Sir, Kavitha Mam, Ramsamy Sir, …), giving
   each one **their own real PIN** — don't reuse the old demo PINs
   (1111/2222/3333 etc.) from the earlier test version. Whatever PIN you type
   here is hashed before it's stored — nobody, including you later, can look
   it up again; you can only reset it.
3. Share each person's name + PIN with them individually (call, not group
   chat, ideally) so they can log in and see only their own bookings/sessions.
4. Test the full flow: create a booking as a BDE, try double-booking the same
   resource person/time from another BDE login to see the conflict message,
   add an availability block as a resource person, add feedback, check the
   Admin Dashboard heatmap and Reports/CSV export.

## Optional: Google Places autosuggest

Right now the school field suggests names you've typed before. To switch on
live Google search results biased to Chennai/Tamil Nadu:

1. In Google Cloud Console, create a project, enable the **Maps JavaScript
   API** and **Places API**, and create an API key.
2. Restrict that key: **Application restrictions → HTTP referrers** → add
   your Netlify domain (e.g. `https://your-site.netlify.app/*`). This means
   the key is useless if copied off your site, so it's safe to ship in
   frontend code.
3. Open `public/app.js`, find the line near the top:
   `const GOOGLE_PLACES_API_KEY = '';` and paste your key between the quotes.
4. Commit and push — Netlify redeploys automatically.

## Optional: custom domain

Netlify → **Domain management → Add a domain**. Follow the DNS instructions
they give you (usually just adding a CNAME or changing nameservers).

## How PIN security works now

- PINs are **hashed with bcrypt** in the database (`pin_hash` column) — the
  actual PIN is never stored anywhere, including in backups.
- The **only** code that ever compares a PIN is `netlify/functions/auth-login.js`,
  which runs on Netlify's servers, not in the browser. The browser only ever
  sends the PIN once, over HTTPS, to that one endpoint, and gets back a signed
  session token (JWT) — never the PIN or hash.
- The database itself has **no public access** — Row Level Security is
  enabled with no policies, so even someone with your public site's code has
  no way to query Supabase directly. All reads/writes go through your
  functions, which use a secret `service_role` key that only exists as a
  Netlify environment variable.
- The Admin PIN lives only as the `ADMIN_PIN` environment variable on
  Netlify's servers — not in any file in this repository, and not visible in
  the browser's page source.
- A BDE's session token only ever proves *their own* identity — the
  `bookings.js` and `blocks.js` functions check the token server-side and
  refuse to show or edit another BDE's or resource person's data, no matter
  what the browser asks for.
- If you ever suspect a PIN has leaked, use **Reset PIN** in the People tab
  (admin only) — it's instant and doesn't require redeploying anything.

## What doesn't carry over automatically

The earlier Claude-artifact version stored its data separately (inside
Claude's own storage). This new version starts with an empty database — there
is no automatic migration. If you have bookings/feedback from testing that
you want preserved, let me know and I can help you export and re-import them
before you retire the old version.

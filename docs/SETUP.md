# Setup guide

You need: Node 20+ (22 recommended), a free Supabase account, a Google Cloud account (for Google
login), and a Vercel account for deployment.

## 1. Create the Supabase project

1. Go to https://supabase.com/dashboard and create a new project (choose a region close to your users,
   for India pick Mumbai `ap-south-1`). Save the database password.
2. Open **Project Settings > API** and copy:
   - Project URL -> `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` / publishable key -> `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   Do not copy the service-role key anywhere; Paisa Follows does not use it.

## 2. Run the migrations

Option A (SQL editor, simplest): open **SQL Editor**, and run each file in `supabase/migrations/` in
filename order (oldest first). Each file runs as one transaction.

Option B (CLI):
```bash
npm i -g supabase            # or: npx supabase ...
supabase login
supabase link --project-ref <your-project-ref>
supabase db push
```

Already ran the first three? Run only the new ones, in order: `20261201000300_personal_expenses.sql`,
`20261201000400_expense_history.sql`, `20261201000500_analytics.sql`, `20261201000600_save_my_profile.sql` (they only add and replace objects and never
edit earlier ones). Without them the app's expense screens will error, because the code now relies on
`is_personal`, `search_expenses`, `my_trip_spend`, `group_analytics` and `my_analytics`.

Verify in **Table Editor** that every table shows "RLS enabled".

## 3. Configure authentication

**Site URL and redirect URLs** (Authentication > URL Configuration):
- Site URL: `http://localhost:3000` while developing (change to your Vercel URL later).
- Redirect URLs (add all, with the wildcard so `?next=` paths work):
  - `http://localhost:3000/**`
  - `https://<your-app>.vercel.app/**` (your production URL)
  - `https://*-sogalabhis-projects.vercel.app/**` if you want preview deployments to sign in
  - your custom domain with `/**` if you add one

**Email** (Authentication > Providers > Email): enable. Email sign-in is magic-link only: the default
"Magic Link" template (with `{{ .ConfirmationURL }}`) is all you need, there is no code to type. The link
must be opened in the same browser that asked for it (the sign-in uses PKCE); if it is opened elsewhere,
expired or already used, `/login` shows "That sign-in link didn't work". The app disables "Resend link"
for 60 seconds after each send. Supabase's built-in mailer is rate limited (a few emails per hour);
configure custom SMTP before real use.

**Google OAuth**:
1. Google Cloud Console > APIs & Services > OAuth consent screen: configure (External), add your email.
2. Credentials > Create credentials > OAuth client ID > Web application.
3. Authorised redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`
   (this is Supabase's URL, not your app's). Authorised JavaScript origins: your site URLs.
4. Copy the Client ID and Client Secret into Supabase > Authentication > Providers > Google, enable it.

## 4. Local environment

```bash
cp .env.example .env.local
# fill in the three values
npm install
npm run dev
```

`NEXT_PUBLIC_SITE_URL` is `http://localhost:3000` locally. The app refuses to start with a clear
message if a variable is missing or malformed.

## 5. Run the checks

```bash
npm run lint
npx tsc --noEmit
npm test          # unit tests + PGlite database tests (no Supabase needed)
npm run build
```

## 6. Deploy on Vercel

1. Push the repo to GitHub, then Vercel > Add New > Project > import it. Framework: Next.js (auto).
2. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Production and Preview).
   `NEXT_PUBLIC_SITE_URL` is optional on Vercel: if unset, the app uses `https://$VERCEL_PROJECT_PRODUCTION_URL`
   in production and `https://$VERCEL_URL` in previews (leave "Automatically expose System Environment
   Variables" on in Project Settings > Environment Variables). Set it explicitly to override, for example when
   you use a custom domain. The value is resolved at build time, so redeploy after changing it.
3. Deploy. Then add `<production URL>/**` to Supabase redirect URLs and set the
   Supabase Site URL to the production URL.

### Region and JWT signing keys (speed)

- `vercel.json` pins the functions to `bom1` (Mumbai). The Vercel region must be close to the Supabase region: if your
  Supabase project is not in ap-south-1, change `regions` to the nearest Vercel region and redeploy. A function far from the
  database makes every query pay the distance, and a page makes a few in a row.
- In Supabase > Project Settings > JWT Keys, make sure the project uses **asymmetric signing keys** (ES256/RS256; new
  projects do). The app verifies the sign-in token locally with `getClaims()`, which only avoids the network round trip
  with asymmetric keys. On a legacy shared-secret project it still works but falls back to asking the Auth server on each
  request.

## 7. Manual smoke test (real Supabase, not covered by automated tests)

1. Sign in with Google; confirm you land on onboarding, then home.
2. Sign in with email; confirm the link signs you in, that Resend is disabled for 60s, and that opening the link in a different browser shows the friendly error on /login.
3. Create a group, add a second account via search, add an expense of each split type, check balances.
4. On the second account, confirm the first user's UPI is visible only after sharing a group.
5. Record a settlement from the settle-up screen; confirm suggestions update.
6. Sign out, confirm app routes redirect to login.

Note: if Supabase ever sends the user to a page other than `/auth/callback` with a `?code=` (it falls back to the
Site URL when a redirect URL is not on the allow-list), `src/proxy.ts` forwards it to `/auth/callback` so the
sign-in still completes. Fix the allow-list anyway.

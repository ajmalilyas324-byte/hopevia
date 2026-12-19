# Hopevia — Small help. Big change.

Hopevia is an international crowdfunding platform: a creator publishes a
campaign with a clear goal and deadline, supporters contribute in a few taps,
and everyone sees live progress — amount raised, percentage of goal,
supporters and days left. An admin reviews every campaign before it goes
live, so trust is built into the system.

Built by **Ajmal Ilyas** (Intern #23) for the AarYou Full Stack Web
Development Internship, Task 01. Final deadline: **20 January 2027**.

> **Demo contribution — no real money.** Contributions in this build are
> simulated: they are recorded in the database and progress updates
> within moments, but no real money moves and no card details are ever
> collected. See "Payments" below for the future real-payment path.

## Features

**Working now (Weeks 1–4 — complete)**
- Home page: hero, search, category chips, campaign cards with progress
- Discover: keyword search, category filter, sorting (newest / ending soon /
  most funded), pagination — all working on the data layer
- Campaign detail: story, progress, quick amounts + custom amount,
  contribute panel with demo label, recent supporters, campaign updates,
  share button, verified-creator label
- How It Works and About pages
- Responsive layout: same features on phone (360px, bottom navigation) and
  laptop, no cut or hidden text
- Derived totals: raised = sum of completed contributions, supporters,
  percentage and days left are always computed, never stored
- **Auth (Week 2):** sign up / log in / log out with roles `user` and
  `admin` ("creator" is the campaign owner — one account can both
  contribute and create campaigns). Organizers may contribute to their
  own campaign; it is labelled "Organizer" and cannot be anonymous. Deactivated accounts (`is_active =
  false`) are blocked and signed out. All role/owner checks run on the
  server (API routes), not just in the UI.
- **Create/edit campaign (Week 2):** save draft, submit for review, live
  preview card; validation (title 5–120 chars, story ≥ 40 chars,
  category, goal at least $10, future end date required at submission).
- **Full lifecycle (Week 2):** Draft → Pending Review → Live / Rejected
  (edit + resubmit with admin reason) → Funded (contributions continue) →
  Closed (lazy expiry on read; daily Cron in Week 4; admin can also
  close Live/Funded for policy reasons). Approving locks goal, end
  date and category. Drafts are hard-deleted; any non-draft campaign
  can be archived by owner or admin, and archived campaigns stop
  contributions. Every transition writes `campaign_status_history`.
  Expiry and admin close notify the owner (`campaign_closed`).
- **My Campaigns (Week 2):** all statuses with progress, edit, submit /
  resubmit, delete draft, archive, status-history view.
- **Admin approvals (Week 2):** pending queue with story/goal/end date,
  approve → Live, reject with a required reason, close (policy) or archive campaigns,
  counts (pending / live / funded / campaigns / users).
- **Notifications (Week 2):** submitted (to admins), approved, rejected,
  contribution received, goal reached, campaign closed — stored, with
  header unread badge and a notifications page (mark one/all read;
  latest 50 per page with load-more, unread counted over all).
- **Contributions are recorded (Week 2):** signed-in users contribute
  through the demo payment provider; the record, progress update, creator
  notification and Live → Funded transition all persist. Still simulated
  money — see "Payments" below.
- **Contribute end-to-end (Week 3):** quick/custom amount, optional
  support message, anonymous option (shown as "Anonymous" everywhere
  public, never leaks the real name), thank-you state with links to
  My Contributions / Notifications, goal-reached celebration +
  notifications to creator and supporter, supporter receipt notification.
- **My Contributions (Week 3):** total given / contributions / campaigns
  supported / refunded totals (completed only counts), full history with
  status badges (completed / refunded / failed), status filter,
  pagination, anonymous labelling, campaign links.
- **Creator Dashboard (Week 3):** totals (raised, supporters,
  contributions, live/funded), 8-week contributions bar graph, latest
  contributions (anonymous masked), my-campaigns summary with progress
  and View/post-update + Edit links.
- **Campaign updates (Week 3):** owner-only post form on the campaign
  page (live/funded/closed), edit/delete own update, validation,
  server-side 403 for non-owners; updates list public on detail page.
- **Discover polish (Week 3):** status filter (All open / Live / Funded),
  sorts newest / ending soon / most funded % / most raised / most
  supporters, clear-all-filters, result range + Previous/Next pagination.
- **Notifications polish (Week 3):** All/Unread filter, type labels,
  smart links (admin queue / dashboard / My Contributions / campaign).
- **Share polish (Week 3):** native share sheet, clipboard copy with
  fallback, copied/failed states; shared text carries the demo label.

- **Admin overview metrics (Week 4):** total raised, contributions,
  users, live/funded/pending campaigns, supporters — derived from
  completed contribution records (refunded money never counts).
- **Admin Users (Week 4):** search + role/status filters;
  deactivate/reactivate (deactivated users are signed out and cannot
  sign in), promote/demote admin, verify/unverify creator. Server
  guards: an admin cannot demote/deactivate themselves, and the last
  active admin can never be demoted/deactivated (also enforced by a
  database trigger in `schema.sql`).
- **Admin Reports (Week 4):** raised by category (all 6), contributions
  by week (last 8 weeks graph + table), campaigns by status.
- **Admin Branding:** site name, tagline, logo (upload an image up to
  200 KB, or an https image URL) and primary colour, editable at
  `/admin/branding` with a live preview — no code change. Applies to
  the header, footer, browser-tab title/icon and button colour
  site-wide (a darker hover shade is derived automatically). Stored
  in the single-row `site_settings` table (public read; writes only
  via the admin-checked server API with the service-role key). On an
  existing database, run just the idempotent `site_settings` block
  from `supabase/schema.sql` once; until then the site shows the
  default Hopevia branding. Demo mode keeps branding in memory.
- **Settings (Week 4):** display-name change; password change with
  current-password check (Supabase Auth path in real mode, clearly
  labelled demo-store path in demo mode).
- **Campaign expiry (Week 4):** lazy expiry on every read (display +
  contribution blocking) plus a daily Vercel Cron job
  (`/api/cron/expire`, `vercel.json`, secured by `CRON_SECRET` — 401
  without it) that persists Live/Funded → Closed with status history.
- **Loop hardening (19 Dec 2026, second-Muse Loops 01–11):** login
  throttle (10 failures / 15 min per email+IP → 429, success clears),
  weak/common passwords rejected at signup and password change,
  password change signs out other sessions, session cookie `Secure`
  by default in production (`HOPEVIA_COOKIE_SECURE=0` opts out for
  local http testing, `=1` forces on), JSON APIs require
  `Content-Type: application/json`, contributions are whole dollars
  only with a client idempotency key (retry/double-click never
  double-records) and a 30-per-hour per-user limit, contributions
  pause while the creator account is deactivated, Discover search is
  multi-word (every word matches) with duplicate-param safety, and
  `schema.sql` blocks direct-insert bypasses (amount/status/provider
  guards, anonymous `user_id` hidden behind the `public_contributions`
  view, notification updates limited to the read flag).
- **Security hardening (Week 4):** server-side validation on every API
  (shared validators, length caps, 64 KB body limit), React-escaped
  rendering everywhere (no `dangerouslySetInnerHTML`; XSS render test
  in the Week 4 suite), security headers (CSP, `X-Frame-Options: DENY`,
  `nosniff`, referrer/permissions policy), clean JSON errors (never
  stack traces), RLS + guard triggers reviewed against the server
  rules in `supabase/schema.sql`.
- **Responsive QA (Week 4):** every screen checked at 360px and 1280px
  (see Screenshots), empty/error states on every list and a friendly
  global error page.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend + backend | Next.js (App Router, TypeScript) |
| Styling | Tailwind CSS (deep blue `#0D2A43` + teal, white cards) |
| Database | PostgreSQL on Supabase (free tier) |
| Data access | Repository abstraction → Supabase PostgREST + row-level security |
| Authentication | Supabase Auth (bcrypt hashing + sessions handled by Supabase) |
| Scheduled job | Vercel Cron daily 02:00 UTC (`vercel.json`) + lazy expiry on read |
| Deployment | Vercel (free tier) + GitHub |

## Setup

```bash
npm install
DEMO_MODE=true npm run dev   # http://localhost:3000 (demo mode, explicit opt-in)
```

Demo mode is **explicit opt-in only**: run `DEMO_MODE=true npm run dev`
and the app runs in clearly-labelled **demo mode** — built-in sample
campaigns plus a local demo store (server memory) with seeded demo
accounts, so the full flow — sign up, create, admin approval,
contribute, notifications — works with no database setup. Demo data
resets when the server restarts; the header banner and sign-in page say
so. With neither Supabase vars nor `DEMO_MODE=true`, the app shows a
configuration error and demo accounts stay disabled — they must never
switch on by accident in production. If Supabase vars are set, they win
and `DEMO_MODE` is ignored. Demo accounts (demo-only passwords, not real
secrets — never reuse them anywhere):

| Account | Password | Role |
|---|---|---|
| `user@hopevia.demo` | `demo1234` | user (has draft + rejected + live campaigns) |
| `admin@hopevia.demo` | `admin1234` | admin (approvals queue) |
| `other@hopevia.demo` | `demo1234` | user (second creator) |
| `deactivated@hopevia.demo` | `demo1234` | user, deactivated — login is blocked |

You can also create a new demo account from the Sign up page.

### Connect Supabase (real database)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New query**, paste [`supabase/schema.sql`](supabase/schema.sql),
   and run it. This creates all tables, checks, RLS policies, the signup
   profile trigger and the seed categories.
3. Create the first admin: **Authentication → Users → Add user**, then run
   the `update public.profiles set role = 'admin' …` statement at the end
   of `schema.sql` with your email.
4. Copy `.env.example` to `.env.local` and fill in your project URL and
   anon key (**Project Settings → API**):

```bash
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
```

5. Restart `npm run dev`. The app now reads real data from Supabase
   (seed sample campaigns using the commented block in `schema.sql`).
6. For the daily expiry Cron, also set two **server-only** variables
   (see `.env.example`): `CRON_SECRET` (a long random value you invent;
   Vercel Cron sends it as a Bearer token) and
   `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings → API →
   `service_role` key; lets the Cron persist campaign closures and
   lets Admin Branding save). Without them the Cron route returns
   401 / reports clearly, branding saves report clearly, and lazy
   expiry still keeps display and contribution-blocking correct.

Never commit `.env.local` — it is already in `.gitignore`.

## Deploy (GitHub + Vercel)

1. Create a GitHub repository (e.g. `hopevia`) and push this folder
   (`node_modules/`, `.next/`, `.env` and `.env.*` except
   `.env.example` are gitignored — never commit a real env file).
2. On [vercel.com](https://vercel.com): **Add New → Project**, import
   the repository (framework preset: Next.js, root directory = this
   folder if the repo contains more than the app).
3. Add environment variables: `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `CRON_SECRET`,
   `SUPABASE_SERVICE_ROLE_KEY` (the last two server-only) and
   `HOPEVIA_COOKIE_SECURE=1` (forces the `Secure` session-cookie flag;
   production already defaults it on, this makes it explicit).
4. **Deploy.** Vercel reads `vercel.json` and schedules the daily
   expiry Cron (`/api/cron/expire`, 02:00 UTC) automatically.
5. Open the live URL and smoke-test: sign up, create a campaign,
   approve it as admin, contribute (demo), check notifications.

A demo-only preview deployment (no Supabase yet) must set
`DEMO_MODE=true` in Vercel env vars — without it (and without Supabase
vars) the deployed site shows a configuration error instead of
enabling demo accounts. A demo preview is not the final submission
state; the final deploy uses the Supabase vars above.

## Payments: demo now, real later

Only **one step** is simulated: charging money. It sits behind a payment
provider interface (`lib/payments/provider.ts`):

- `DemoPaymentProvider` (current): validates the amount and campaign
  status exactly like a real provider, then records a simulated
  contribution with status `completed` / `failed` / `refunded`. No card
  details are collected; the UI labels it "Demo contribution — no real
  money".
- Future `StripePaymentProvider`: implements the same interface
  (`createIntent → confirmIntent → refund`), confirms the charge with
  Stripe, and only then records the contribution. No page, table or
  workflow changes are needed — the rest of the app is already built like
  a real product.

## Screenshots

In [`screenshots/`](screenshots/) — **every screen** at 360px (phone)
and 1280px (laptop), Week 4 final set: Home, Discover, Campaign Detail
(guest, signed-in, owner-update), How It Works, About, Sign in, Sign
up, Create Campaign, Creator Dashboard, My Campaigns, Edit (rejected,
with admin feedback), My Contributions, Notifications, Settings, Admin
Approvals + metrics, Admin Users, Admin Reports and the not-found page.
Horizontal overflow checked programmatically: 0px on all screens.

## Weekly progress

- **Research (19–21 Dec 2026):** Research report submitted; six design
  mockups approved as the visual system.
- **Week 1 (22–28 Dec 2026):** Project setup; browse slice — Home,
  Discover and Campaign Detail reading through the repository data layer
  (Supabase implementation + explicit DEMO_MODE sample data); full database schema
  with RLS; demo payment provider behind a real provider interface.
  _Pending owner accounts: Supabase project, Vercel deployment, GitHub repo._
- **Week 2 (29 Dec 2026 – 4 Jan 2027):** Auth (Supabase Auth + labelled
  explicit DEMO_MODE local demo) + create/edit campaign with live preview, My
  Campaigns, admin approve/reject with reason, full lifecycle + status
  history, notifications with unread badge, recorded demo contributions
  with Live → Funded transition. Built and tested 19 Dec 2026 (3 passes:
  install/typecheck/build; 54 scripted functional checks; screenshots at
  360px + 1280px). Run the functional checks yourself:
  `npm run build && DEMO_MODE=true npm run start -- -p 3100`, then in another terminal
  `BASE_URL=http://localhost:3100 node scripts/week2-functional-test.mjs`.
- **Week 3 (5–11 Jan 2027):** Contribute slice end-to-end (message,
  anonymous, goal-reached + supporter notifications), My Contributions,
  Creator Dashboard (totals, 8-week graph, latest contributions,
  campaigns summary), owner-only campaign updates (post/edit/delete),
  Discover + notifications + share polish. Built and tested
  19 Dec 2026 (3 passes: typecheck/build; 49 scripted Week 3 checks +
  54 Week 2 regression checks; screenshots at 360px + 1280px). Run:
  `BASE_URL=http://localhost:3100 node scripts/week3-functional-test.mjs`
  against a fresh production server.
- **Week 4 (12–18 Jan 2027):** Admin overview metrics, Admin Users
  (deactivate/reactivate, role change, verify creator, self/last-admin
  guards), Admin Reports (category/week/status), Settings (name +
  password), daily Cron expiry secured by `CRON_SECRET`, validation/
  XSS/header hardening, RLS review, all-screens responsive QA, final
  README. Built and tested 19 Dec 2026 (3 passes: typecheck/build;
  81 scripted Week 4 checks + 54 Week 2 + 49 Week 3 regressions on
  fresh servers; screenshots of every screen at 360px + 1280px).
  Run the Week 4 checks: `DEMO_MODE=true CRON_SECRET=week4-test-secret npm run start
  -- -p 3100`, then `BASE_URL=http://localhost:3100
  CRON_SECRET=week4-test-secret node scripts/week4-functional-test.mjs`.
- **Final (19–20 Jan 2027):** Owner steps remaining — create the
  Supabase project (run `schema.sql`, first admin), push to GitHub,
  deploy on Vercel with the env vars above, live smoke test, then
  submit the live URL + repo link before **20 January 2027**.

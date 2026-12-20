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
  can be archived by owner or admin (Loop 174: except a Closed
  campaign, which the owner cannot archive away — it stays visible
  as the supporters' record; an admin can still archive it), and
  archived campaigns stop contributions. Discover/search lists open
  (Live/Funded) campaigns only, so a closed campaign is reached by
  its link or from My Contributions. Every transition writes `campaign_status_history`.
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
  server-side 404 for non-owners (no campaign-id existence oracle;
  admins keep 403); updates list public on detail page.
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
- **Account recovery (Loop 160):** "Forgot password?" on the login page
  → `/forgot-password` sends a Supabase Auth recovery email (always the
  same generic answer, so it never reveals whether an account exists;
  5 emails/hour per email+IP cap) and can resend the signup confirmation
  email; the emailed link lands on `/reset-password`, which verifies
  the recovery token server-side, applies the signup password rules,
  and revokes all sessions. Since Loop 205 the reset endpoint also
  requires the token to be a recovery session, not an ordinary login
  session: after Supabase validates the token, its JWT `amr` claim
  must show an emailed-link method (`otp`/`recovery`) and no
  `password` method, otherwise the generic invalid/expired answer
  is returned — a stolen session alone can no longer reset the
  password. Residual risk: the `amr` labelling is Supabase-version
  dependent and demo mode has no real recovery tokens, so after
  deploying this, prove it once live (request a real reset email,
  open the link, set a new password); if Supabase ever stops
  stamping `amr` on recovery sessions, resets fail closed with the
  generic message rather than opening up. Settings also has email change (current
  password required; live mode confirms via a link to the new address).
  Since Loop 214, wrong current-password guesses on the email and
  password change forms are throttled like login (10 failures in
  15 minutes locks both forms with 429, success clears the counter),
  and a successful email or password change leaves an in-app
  notification (`account_email_changed` / `account_password_changed`,
  self-only in the schema RPC) so the owner can see it happened —
  live mode's confirmation email goes only to the new address.
  Known by-design (Loop 214 Note): after an email change the old
  address is free again and could be registered by someone else,
  as on most apps; a 30-day reservation was weighed and not built
  (it needs its own table/RPC and deploy ordering for a low
  confusion risk) — revisit if real users arrive.
  Demo mode sends no email and says so on the page. **Owner step:**
  Supabase dashboard → Authentication → URL Configuration → add
  `https://<live-url>/reset-password` and `https://<live-url>/login`
  to Redirect URLs, or recovery/confirmation links fall back to the
  Site URL instead of landing on those pages.
- **Data rights (Loop 161, completed Loop 204):** Settings →
  "Download my data" (JSON: profile/campaigns/campaign updates/
  contributions/reports you filed/notifications, with a
  `notificationsTruncated` flag past 1000) and "Delete my account"
  (password + typed DELETE). Deletion anonymises instead of
  hard-deleting the profile row: name becomes "Deleted user",
  supporter labels/messages are scrubbed (amounts stay, so totals
  never move), the creator's campaign title/story/image and every
  campaign update are removed (archived record keeps amounts/dates),
  drafts are deleted, other campaigns archived,
  notifications removed, sign-in blocked for good. Admins get the
  same delete action on Admin → Users. `/privacy` and `/terms` pages
  explain this in plain language. **Never delete a user in the
  Supabase Auth dashboard** — the cascade would wipe their campaigns
  and other people's contributions; use the in-app delete instead
  (with `SUPABASE_SERVICE_ROLE_KEY` set it also bans the auth user
  and frees the email). Re-run `supabase/schema.sql` on the live
  project so the guard/trigger/policy updates apply.
- **Campaign reports + contact (Loop 162):** signed-in users can
  "Report this campaign" from the campaign page (reason: fraud /
  spam / inappropriate / other, optional 500-character detail; one
  report per user per campaign, never your own, public campaigns
  only). Admins are notified and work the queue at
  Admin → Campaign reports (dismiss / resolve / archive the
  campaign). `/contact` (footer link) explains support and has a
  message form that works **without signing in** — a deactivated
  user cannot sign in, so guests give a name + reply email and
  signed-in senders are identified from their profile; messages land
  in admin notifications (no support email address is invented).
  The deactivated-account message now points to `/contact`.
- **Contribution refunds (Loop 163):** a completed demo contribution
  can be refunded from My Contributions (confirm step, "Demo refund
  — no real money moves"), and an admin can refund any completed
  contribution from Admin → Campaign reports (spam/abuse messages).
  Only the contribution owner or an admin; only `completed` →
  `refunded`; a second refund is a clean 409. The refund goes
  through the payment provider's `refund()` with the stored provider
  intent id — the same isolated money step a future Stripe provider
  will use. Totals are derived, so raised/supporters/supporter wall
  correct themselves; supporter and creator are notified.
  **Decision:** refunds are allowed even on closed/archived
  campaigns (a money correction must stay possible), but their
  status does not change. If a refund drops a **Funded** campaign
  below its goal before its end date, it returns to **Live** (with a
  status-history entry) so it can accept contributions again.
  Re-run `supabase/schema.sql` on the live project for the
  `campaign_reports` table, refund guard trigger/policies,
  notification whitelist and contact RPC.
- **Support-message moderation + owner preview (Loop 191):** a
  support message on the public Recent-supporters wall can now be
  removed — by an admin (button on the wall, audit-logged, supporter
  notified) or by the supporter themselves (wall button, or My
  Contributions, which also covers anonymous gifts). Only the
  message goes; amount, supporter count and totals never change.
  The creator deliberately cannot remove messages on their own
  campaign (hiding criticism is not moderation) — they can report
  the campaign / contact the admin instead. A non-public campaign
  (draft/pending/rejected/archived) still 404s for guests and other
  users, but its signed-in creator or an admin sees the real page at
  the same address with a "Preview — only you can see this" banner.
  **Email privacy (Loop 191 Note, decision):** supporter emails are
  never shown to creators or the public, and creator emails are not
  public either — only admins see emails (Admin → Users). Creators
  thank/reach supporters through campaign updates and in-app
  notifications, not direct email; that is a deliberate privacy
  decision, not a missing feature. Re-run `supabase/schema.sql` on
  the live project for the owner message-remove policy, the audit
  `hide_message` action and the `support_message_hidden`
  notification whitelist.
- **Edited after launch (Loop 164):** title/story/image can still be
  edited on a live/funded/closed campaign (typo fixes stay possible;
  goal, end date and category stay locked), but never silently: the
  detail page shows an "Edited after launch · date" marker
  (`campaigns.content_edited_at`, stamped by the guard trigger too),
  and every completed supporter plus every active admin gets a
  `campaign_edited` notification with the old and new title.
  **Spam cap (decision):** at most one such notice per recipient per
  campaign per 24 hours (same rule as campaign updates) — fixing
  three typos in a row does not flood inboxes, and the marker date
  still moves on every edit. Draft/rejected edits are pre-launch and
  set no marker and send no notice. **Owner decision pending:** the
  campaign is *not* sent back to pending review on a big change;
  notification + marker are the safeguard until the owner decides
  whether re-review should be required.
- **Closed campaign page (Loop 174):** the owner may still post/edit/
  delete a final update on a closed campaign, but every such change
  notifies the active admins (`campaign_update`, one per admin per
  campaign per 24 hours; title/story edits already notify admins via
  `campaign_edited`, Loop 164). The closed detail page says "Closed"
  (never days-left) and "No supporters." (never "be the first").
- **Discover sort order (Loop 175):** "Most funded" sorts on the exact
  raised/goal ratio, not the rounded display percent, and every sort
  ends in a fixed tiebreaker (newest, then slug) so tied campaigns
  keep a stable order across pages in demo and live.
- **Notification mark-read (Loop 165):** `POST /api/notifications`
  with an `id` that is present but not a non-empty string (number,
  null, array, `""`) is a 400 "Invalid notification id." — it can
  never silently become "mark all read". Mark-all is only the
  request with no `id` field at all (`{}`).
- **Admin activity audit (Loop 166):** every successful admin user
  action (verify / unverify / promote / demote / deactivate /
  reactivate / delete) and every branding save writes an
  `admin_audit_log` row — who, what, whom, old → new detail, when —
  readable by any admin at Admin → Activity (`/admin/activity`,
  `GET /api/admin/activity`, admin-only 403). Rows cannot be edited
  or deleted through the API (no update/delete policy; inserts only
  as yourself). Campaign approve/reject/close/archive already live
  in each campaign's status history, so they are not duplicated.
  Deactivating a user now also writes their `account_deactivated`
  notification row immediately: they cannot sign in to read it yet,
  but after a later reactivation they can see when it happened
  instead of only ever seeing "active again".
  **History privacy (Loop 166 Note, decision):** My Campaigns status
  history shows who acted as a plain label — "You", "Hopevia team"
  (individual admins are not named to creators), "A supporter", or
  "System" — with date and time. The raw `changed_by` user id stays
  in the database and is never sent in an API response or shown in
  the UI.
  Re-run `supabase/schema.sql` on the live project for the
  `content_edited_at` column, updated guard triggers, the
  `campaign_edited` / `account_deactivated` notification whitelist
  and the `admin_audit_log` table — deploy and schema together,
  because campaign reads now select `content_edited_at`.
- **Admin decision race + delete policy (Loops 172–173):** admin
  approve/reject/archive/close writes are conditional on the status
  read at decision time (Supabase `PATCH ...&status=eq.<expected>`,
  demo checks the same) — two parallel decisions can no longer both
  land; the loser gets a 400 "already been decided or changed" and
  sends no history/notification. Owner submit/archive use the same
  guard. In `schema.sql` the admin campaign policy is split
  (update + draft-only delete, no `for all`): an admin token cannot
  direct-API-delete a live/funded campaign and cascade away its
  contributions/history; draft-only delete remains for the
  account-deletion anonymise flow. Delete errors now name the
  actual status (pending/rejected/live/funded/closed/archived).
  Re-run `supabase/schema.sql` on the live project for the policy
  change (the conditional write itself is code-only).
- **Campaign expiry (Week 4):** lazy expiry on every read (display +
  contribution blocking) plus a daily Vercel Cron job
  (`/api/cron/expire`, `vercel.json`, secured by `CRON_SECRET` — 401
  without it) that persists Live/Funded → Closed with status history.
- **Loop hardening (19 Dec 2026, second-Muse Loops 01–11):** login
  throttle (10 failures / 15 min per email+IP plus 30 / 15 min per
  email alone → 429, success clears; write floods capped too —
  signup 10/hour/IP, campaign submit 5/hour/user, drafts 20/hour,
  updates 10/hour/campaign, name changes 30/hour),
  weak/common passwords rejected at signup and password change,
  password change signs out other sessions, session cookie `Secure`
  by default in production (`HOPEVIA_COOKIE_SECURE=0` opts out for
  local http testing, `=1` forces on), live sessions renew themselves
  (Loop 188: the Supabase refresh token is kept in its own httpOnly
  `hopevia_refresh` cookie and middleware exchanges it before the
  ~1-hour access token expires, so the 7-day session cookie is not
  cut short — leave Supabase JWT expiry at its default, do not raise
  it to 7 days), JSON APIs require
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
npm ci   # exact lockfile versions (Node >= 20.9.0, see .nvmrc)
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

API note: routes read the session from the `hopevia_session` cookie, or
from an `Authorization: Bearer <token>` header for API testing. If both
are sent, the Bearer token wins — a stale/wrong Bearer header therefore
reads as signed out even with a valid cookie, so API clients should send
only one of the two.

### Connect Supabase (real database)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New query**, paste [`supabase/schema.sql`](supabase/schema.sql),
   and run it. This creates all tables, checks, RLS policies, the signup
   profile trigger and the seed categories. The file is safe to re-run
   on an existing project (Loop 198): pasting a newer copy over an older
   database applies only what is new and never deletes data.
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
   (see `.env.example`): `CRON_SECRET` (a long random value you invent — at least 32
   characters, no spaces around it; the route trims stray spaces and
   throttles repeated wrong secrets, but a short secret is still
   guessable);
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

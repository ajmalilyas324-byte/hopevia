-- Hopevia database schema (Supabase / PostgreSQL)
-- Run in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to re-run on an existing project (Loop 198): every table,
-- index, trigger, function and policy is guarded (if not exists /
-- drop-if-exists / create-or-replace), so pasting a newer copy of
-- this file over an older project applies only what is new.
-- Design: research report Sections 4, 6.1, 8, 10.
-- Roles: only 'user' and 'admin'. "Creator" = campaign owner, not a role.
-- Currency: USD only in the demo (currency field kept for future).
-- Totals are DERIVED from contributions, never stored on campaigns.

create extension if not exists pgcrypto;

-- ---------- Tables ----------
-- WARNING (Loop 161): NEVER delete a user in the Supabase Auth
-- dashboard. profiles -> campaigns -> contributions all cascade, so
-- one dashboard delete wipes that creator's campaigns AND other
-- people's contributions/totals. Account deletion in the app
-- anonymises the profile instead (name 'Deleted user', drafts
-- deleted, other campaigns archived, account deactivated/banned).
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 640), -- 80 graphemes (Loop 146)
  role text not null default 'user' check (role in ('user', 'admin')),
  is_verified boolean not null default false,
  verified_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique
);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  category_id uuid not null references public.categories (id),
  title text not null check (char_length(title) between 5 and 960), -- 5-120 graphemes
  story text not null check (char_length(story) between 40 and 80000), -- 40-10000 graphemes
  image_url text check (image_url is null or image_url ~ '^https://[^/@\s]+(/\S*)?$'),
  goal_amount numeric(12, 2) not null check (goal_amount >= 10),
  currency text not null default 'USD' check (currency = 'USD'),
  -- 'pending' means Pending Review. Drafts are hard-deleted: no 'deleted' status.
  status text not null default 'draft'
    check (status in ('draft','pending','live','funded','closed','rejected','archived')),
  rejection_reason text,
  -- Client-generated per create attempt; unique per creator so a
  -- retry/double-submit never duplicates the campaign (Loop 132).
  idempotency_key text check (idempotency_key is null
    or char_length(idempotency_key) <= 128),
  end_date timestamptz not null,
  -- NOTE: "end date in the future" is server-side validation at submission
  -- time only, deliberately NOT a permanent check, so closing a campaign
  -- after its end date has passed is never blocked.
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Loop 164: stamped when title/story/image changes AFTER launch
  -- (live/funded/closed). Draft/rejected edits never set it. Shown
  -- as "Edited after launch" + date; supporters/admins are notified.
  content_edited_at timestamptz
);

create table if not exists public.contributions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  supporter_name text not null default 'Supporter'
    check (char_length(supporter_name) <= 640), -- 80 graphemes
  amount numeric(12, 2) not null check (amount > 0),
  message text check (message is null or char_length(message) <= 2240), -- 280 graphemes
  is_anonymous boolean not null default false,
  status text not null default 'completed'
    check (status in ('completed','failed','refunded')),
  provider text not null default 'demo',
  -- Set by the payment provider (demo intent id now, Stripe id later).
  -- Authenticated direct inserts cannot set it (guard trigger below);
  -- a future Stripe flow inserts via the service role after webhook
  -- confirmation, which is exempt from that guard.
  provider_intent_id text,
  -- Client-generated per attempt; unique per user so retries never
  -- double-record (Loop 03). The app binds the key to campaign/amount/
  -- message and 409s on mismatch (Loop 176); over-long keys are
  -- rejected, never truncated.
  idempotency_key text check (idempotency_key is null
    or char_length(idempotency_key) <= 128),
  created_at timestamptz not null default now()
);

create table if not exists public.campaign_updates (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 960), -- 3-120 graphemes
  body text not null check (char_length(body) between 10 and 40000), -- 10-5000 graphemes
  created_at timestamptz not null default now(),
  updated_at timestamptz -- set when the owner edits an update (Week 3)
);
-- For projects created from the Week 2 schema:
alter table public.campaign_updates add column if not exists updated_at timestamptz;
-- Week 4 length checks for projects created from an earlier schema:
do $$ begin
  alter table public.profiles
    add constraint profiles_name_len check (char_length(name) <= 640);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.contributions
    add constraint contributions_message_len
    check (message is null or char_length(message) <= 2240);
exception when duplicate_object then null; end $$;

-- Loop fixes (19 Dec 2026) for projects created from an earlier schema:
alter table public.contributions add column if not exists provider text not null default 'demo';
alter table public.contributions add column if not exists idempotency_key text;
-- Loop 132: campaign-create idempotency for existing projects.
alter table public.campaigns add column if not exists idempotency_key text;
-- Loop 164: "edited after launch" marker for existing projects.
alter table public.campaigns add column if not exists content_edited_at timestamptz;
do $$ begin
  alter table public.campaigns
    add constraint campaigns_idempotency_key_len
    check (idempotency_key is null or char_length(idempotency_key) <= 128);
exception when duplicate_object then null; end $$;
-- Loop 176: same length cap on contribution keys for existing projects.
do $$ begin
  alter table public.contributions
    add constraint contributions_idempotency_key_len
    check (idempotency_key is null or char_length(idempotency_key) <= 128);
exception when duplicate_object then null; end $$;
-- Loop 117: image URLs are rendered publicly — https only, no
-- user:pass@ credentials. Clear any older unsafe value, then (re)add
-- the strict check (replaces the earlier http(s) version).
update public.campaigns set image_url = null
  where image_url is not null
    and image_url !~ '^https://[^/@\s]+(/\S*)?$';
alter table public.campaigns
  drop constraint if exists campaigns_image_url_http;
alter table public.campaigns
  add constraint campaigns_image_url_http
  check (image_url is null or image_url ~ '^https://[^/@\s]+(/\S*)?$');
do $$ begin
  alter table public.campaigns
    add constraint campaigns_goal_min check (goal_amount >= 10);
exception when duplicate_object then null; end $$;
-- Loop 121: goals are whole dollars (like contributions), so the
-- amount shown can never round to a different number. Existing
-- decimal goals are rounded to the nearest dollar first.
update public.campaigns set goal_amount = round(goal_amount)
  where goal_amount <> trunc(goal_amount);
do $$ begin
  alter table public.campaigns
    add constraint campaigns_goal_whole check (goal_amount = trunc(goal_amount));
exception when duplicate_object then null; end $$;

create table if not exists public.campaign_status_history (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  contribution_id uuid references public.contributions (id) on delete set null,
  old_status text check (old_status is null or old_status in
    ('draft','pending','live','funded','closed','rejected','archived')),
  new_status text not null check (new_status in
    ('draft','pending','live','funded','closed','rejected','archived')),
  changed_by uuid references public.profiles (id) on delete set null, -- null = system
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  type text not null,
  title text not null check (char_length(title) <= 200),
  body text not null default '' check (char_length(body) <= 2000),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists campaigns_status_idx on public.campaigns (status);
create index if not exists campaigns_category_idx on public.campaigns (category_id);
-- Loop 198: My Campaigns (creator + newest first), expiry cron
-- (live/funded past end_date), and per-campaign status history.
create index if not exists campaigns_creator_idx
  on public.campaigns (creator_id, created_at desc);
create index if not exists campaigns_status_end_idx
  on public.campaigns (status, end_date);
create index if not exists history_campaign_idx
  on public.campaign_status_history (campaign_id, created_at desc);
create index if not exists contributions_campaign_idx on public.contributions (campaign_id, status);
create index if not exists notifications_user_idx on public.notifications (user_id, is_read);
create index if not exists contributions_user_idx on public.contributions (user_id, created_at desc);
create index if not exists updates_campaign_idx on public.campaign_updates (campaign_id, created_at desc);
create unique index if not exists contributions_idempotency_idx
  on public.contributions (user_id, idempotency_key)
  where idempotency_key is not null;
create unique index if not exists campaigns_idempotency_idx
  on public.campaigns (creator_id, idempotency_key)
  where idempotency_key is not null;
-- The key is internal: anon (public read) must never see it. The app
-- selects explicit campaign columns everywhere (never select=*), and
-- authenticated filtering by the key stays creator-scoped in the app.
revoke select (idempotency_key) on public.campaigns from anon;
-- Loop fixes for existing projects: history/notification length+status checks
do $$ begin
  alter table public.campaign_status_history
    add constraint history_old_status_check check (old_status is null or old_status in
      ('draft','pending','live','funded','closed','rejected','archived'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.campaign_status_history
    add constraint history_new_status_check check (new_status in
      ('draft','pending','live','funded','closed','rejected','archived'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.notifications
    add constraint notifications_title_len check (char_length(title) <= 200);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.notifications
    add constraint notifications_body_len check (char_length(body) <= 2000);
exception when duplicate_object then null; end $$;

-- ---------- Helper: is the signed-in user an active admin? ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active
  );
$$;

-- Loop 138: reserved display names (mirrors lib/validation.ts).
create or replace function public.is_reserved_name(n text)
returns boolean language sql immutable as $$
  select coalesce(
    trim(regexp_replace(lower(coalesce(n, '')), '[^a-z0-9]+', ' ', 'g'))
      in ('anonymous','admin','administrator','moderator','support',
          'team','staff','official','system','supporter','hopevia',
          'hopevia member','verified','deleted user')
    or trim(regexp_replace(lower(coalesce(n, '')), '[^a-z0-9]+', ' ', 'g'))
      ~ '(^| )anonymous( |$)'
    or regexp_replace(lower(coalesce(n, '')), '[^a-z0-9]', '', 'g')
      like '%hopevia%', false);
$$;

-- Loop 139: invisible / bidi-control characters in user text
-- (mirrors lib/validation.ts cleanVisibleText/visibleLength).
-- strip_invisible_text removes the dangerous set (zero-width space,
-- LRM/RLM, bidi embedding/override/isolate controls, word joiner,
-- BOM, soft hyphen); ZWNJ/ZWJ are kept (real Urdu/Arabic letters
-- and emoji joiners). visible_text_len also excludes the joiners,
-- so a title/name of only invisible characters measures 0.
create or replace function public.strip_invisible_text(t text)
returns text language sql immutable as $$
  -- Loop 192: also strip C0/C1 control characters (ESC, BEL, …; NUL
  -- cannot be stored in Postgres text at all). chr(9) tab and chr(10)
  -- newline survive for multi-line story/message/body; single-line
  -- columns get the extra no-line-break constraints below.
  select translate(coalesce(t, ''),
    chr(1) || chr(2) || chr(3) || chr(4) || chr(5) || chr(6) || chr(7)
    || chr(8) || chr(11) || chr(12) || chr(13) || chr(14) || chr(15)
    || chr(16) || chr(17) || chr(18) || chr(19) || chr(20) || chr(21)
    || chr(22) || chr(23) || chr(24) || chr(25) || chr(26) || chr(27)
    || chr(28) || chr(29) || chr(30) || chr(31) || chr(127)
    || chr(128) || chr(129) || chr(130) || chr(131) || chr(132)
    || chr(133) || chr(134) || chr(135) || chr(136) || chr(137)
    || chr(138) || chr(139) || chr(140) || chr(141) || chr(142)
    || chr(143) || chr(144) || chr(145) || chr(146) || chr(147)
    || chr(148) || chr(149) || chr(150) || chr(151) || chr(152)
    || chr(153) || chr(154) || chr(155) || chr(156) || chr(157)
    || chr(158) || chr(159)
    || chr(173) || chr(8203) || chr(8206) || chr(8207)
    || chr(8234) || chr(8235) || chr(8236) || chr(8237) || chr(8238)
    || chr(8288) || chr(8289) || chr(8290) || chr(8291) || chr(8292)
    || chr(8294) || chr(8295) || chr(8296) || chr(8297)
    || chr(65279), '');
$$;
create or replace function public.visible_text_len(t text)
returns integer language sql immutable as $$
  select char_length(translate(coalesce(t, ''),
    chr(173) || chr(8203) || chr(8204) || chr(8205) || chr(8206) || chr(8207)
    || chr(8234) || chr(8235) || chr(8236) || chr(8237) || chr(8238)
    || chr(8288) || chr(8289) || chr(8290) || chr(8291) || chr(8292)
    || chr(8294) || chr(8295) || chr(8296) || chr(8297)
    || chr(65279), ''));
$$;

-- Loop 139: clean rows stored before the rule, then enforce it.
-- NOT VALID: a pre-existing row that is still blank after cleaning
-- (invisible-only title/story) does not block this script; every
-- new or updated row is checked, and the app re-validates (and
-- cleans) on approve/submit, so such a row must be fixed before it
-- can move. Re-running this block is idempotent.
update public.campaigns
   set title = public.strip_invisible_text(title),
       story = public.strip_invisible_text(story)
 where title <> public.strip_invisible_text(title)
    or story <> public.strip_invisible_text(story);
update public.profiles
   set name = public.strip_invisible_text(name)
 where name <> public.strip_invisible_text(name);
update public.contributions
   set supporter_name = public.strip_invisible_text(supporter_name),
       message = case when message is null then null
                      else public.strip_invisible_text(message) end
 where supporter_name <> public.strip_invisible_text(supporter_name)
    or (message is not null
        and message <> public.strip_invisible_text(message));
update public.campaign_updates
   set title = public.strip_invisible_text(title),
       body = public.strip_invisible_text(body)
 where title <> public.strip_invisible_text(title)
    or body <> public.strip_invisible_text(body);
alter table public.campaigns
  drop constraint if exists campaigns_title_visible;
alter table public.campaigns
  add constraint campaigns_title_visible check (
    public.visible_text_len(title) >= 5
    and title = public.strip_invisible_text(title)) not valid;
alter table public.campaigns
  drop constraint if exists campaigns_story_visible;
alter table public.campaigns
  add constraint campaigns_story_visible check (
    public.visible_text_len(story) >= 40
    and story = public.strip_invisible_text(story)) not valid;
alter table public.profiles
  drop constraint if exists profiles_name_visible;
alter table public.profiles
  add constraint profiles_name_visible check (
    name = public.strip_invisible_text(name)) not valid;
alter table public.contributions
  drop constraint if exists contributions_supporter_name_visible;
alter table public.contributions
  add constraint contributions_supporter_name_visible check (
    public.visible_text_len(supporter_name) >= 1
    and supporter_name = public.strip_invisible_text(supporter_name)) not valid;
alter table public.contributions
  drop constraint if exists contributions_message_visible;
alter table public.contributions
  add constraint contributions_message_visible check (
    message is null
    or message = public.strip_invisible_text(message)) not valid;
alter table public.campaign_updates
  drop constraint if exists updates_title_visible;
alter table public.campaign_updates
  add constraint updates_title_visible check (
    public.visible_text_len(title) >= 3
    and title = public.strip_invisible_text(title)) not valid;
alter table public.campaign_updates
  drop constraint if exists updates_body_visible;
alter table public.campaign_updates
  add constraint updates_body_visible check (
    public.visible_text_len(body) >= 10
    and body = public.strip_invisible_text(body)) not valid;

-- Loop 192: single-line columns may not contain line breaks or tabs
-- either (the app collapses them to a space before saving; this stops
-- a direct-API write from breaking cards/notifications/admin lists).
alter table public.campaigns
  drop constraint if exists campaigns_title_single_line;
alter table public.campaigns
  add constraint campaigns_title_single_line check (
    position(chr(10) in title) = 0 and position(chr(9) in title) = 0)
    not valid;
alter table public.profiles
  drop constraint if exists profiles_name_single_line;
alter table public.profiles
  add constraint profiles_name_single_line check (
    position(chr(10) in name) = 0 and position(chr(9) in name) = 0)
    not valid;
alter table public.contributions
  drop constraint if exists contributions_supporter_name_single_line;
alter table public.contributions
  add constraint contributions_supporter_name_single_line check (
    position(chr(10) in supporter_name) = 0
    and position(chr(9) in supporter_name) = 0) not valid;
alter table public.campaign_updates
  drop constraint if exists updates_title_single_line;
alter table public.campaign_updates
  add constraint updates_title_single_line check (
    position(chr(10) in title) = 0 and position(chr(9) in title) = 0)
    not valid;

-- ---------- Auto-create a profile on signup ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Loop 138: a reserved name sent straight to Auth signup is dropped.
  -- Loop 139: invisible/bidi characters are stripped the same way.
  insert into public.profiles (id, name)
  values (new.id, case when public.is_reserved_name(
      public.strip_invisible_text(
        coalesce(new.raw_user_meta_data ->> 'name', ''))) then ''
    else left(public.strip_invisible_text(
      coalesce(new.raw_user_meta_data ->> 'name', '')), 80) end)
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.campaigns enable row level security;
alter table public.contributions enable row level security;
alter table public.campaign_updates enable row level security;
alter table public.campaign_status_history enable row level security;
alter table public.notifications enable row level security;

-- Profiles: public read (creator name/verified label), own update, admin full.
-- Own update may change only the name: role / is_verified / verified_at /
-- is_active are locked by the guard_profile_update trigger below, so an
-- admin can also update their own profile (second-Muse review, 19 Dec 2026).
drop policy if exists "profiles public read" on public.profiles;
create policy "profiles public read" on public.profiles for select using (true);
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update
  using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists "profiles admin all" on public.profiles;
create policy "profiles admin all" on public.profiles for all
  using (public.is_admin()) with check (public.is_admin());

-- Categories: public read, admin writes.
drop policy if exists "categories public read" on public.categories;
create policy "categories public read" on public.categories for select using (true);
drop policy if exists "categories admin write" on public.categories;
create policy "categories admin write" on public.categories for all
  using (public.is_admin()) with check (public.is_admin());

-- Campaigns: public sees live/funded/closed; owner sees + manages own
-- (incl. drafts); admin update + draft-only delete (Loop 173).
-- Archived = hidden from public, no contributions.
drop policy if exists "campaigns public read" on public.campaigns;
create policy "campaigns public read" on public.campaigns for select
  using (status in ('live','funded','closed') or creator_id = auth.uid() or public.is_admin());
drop policy if exists "campaigns owner insert" on public.campaigns;
create policy "campaigns owner insert" on public.campaigns for insert
  with check (creator_id = auth.uid() and status in ('draft','pending'));
drop policy if exists "campaigns owner update" on public.campaigns;
create policy "campaigns owner update" on public.campaigns for update
  using (creator_id = auth.uid()) with check (creator_id = auth.uid());
drop policy if exists "campaigns owner delete draft" on public.campaigns;
create policy "campaigns owner delete draft" on public.campaigns for delete
  using (creator_id = auth.uid() and status = 'draft');
-- Loop 173: admin rights are split, NOT "for all". The app never
-- lets an admin delete a campaign (only the owner deletes their own
-- draft), so a direct-API DELETE with an admin token must not be
-- able to wipe a live/funded campaign and cascade away its
-- contributions, updates and history. Admin delete is draft-only,
-- which the account-deletion anonymise flow needs (an admin
-- deleting another account removes that account's drafts with the
-- admin token). Admin select is already covered by the public-read
-- policy above (is_admin()), and admin insert is not needed (an
-- admin creating a campaign is its owner, covered by owner insert).
-- Drops first so re-running this file replaces the old policy.
drop policy if exists "campaigns admin all" on public.campaigns;
drop policy if exists "campaigns admin update" on public.campaigns;
drop policy if exists "campaigns admin delete draft" on public.campaigns;
create policy "campaigns admin update" on public.campaigns for update
  using (public.is_admin()) with check (public.is_admin());
create policy "campaigns admin delete draft" on public.campaigns for delete
  using (public.is_admin() and status = 'draft');
-- The contributor whose demo contribution reaches the goal flips Live ->
-- Funded with their own token (not the owner's). This policy only opens
-- that one transition; guard_campaign_update below verifies the goal is
-- really reached and that no other column changes.
drop policy if exists "campaigns funded transition" on public.campaigns;
create policy "campaigns funded transition" on public.campaigns for update
  using (status = 'live' and auth.uid() is not null)
  with check (status = 'funded');

-- ---------- Update guards (second-Muse Week 1 review, 19 Dec 2026) ----------
-- RLS alone cannot compare OLD vs NEW, so without these triggers a campaign
-- owner could set their own campaign 'live' (admin-approval bypass), change
-- goal/end date after approval, or set is_verified on their own profile.
-- Admins and direct SQL (Supabase SQL Editor / service role, auth.uid()
-- null — e.g. the first-admin seed at the end of this file) are exempt.

create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Loop 161: the ONE self change of role/is_active allowed is
  -- deleting your own account — the exact anonymise transition
  -- (name 'Deleted user', role user, unverified, inactive). The app
  -- additionally requires the current password before it sends this.
  if old.id = auth.uid()
     and new.name = 'Deleted user' and new.role = 'user'
     and not new.is_verified and new.verified_at is null
     and not new.is_active then
    if old.role = 'admin' and old.is_active
       and not exists (select 1 from public.profiles
                       where role = 'admin' and is_active and id <> old.id) then
      raise exception 'This is the last active admin and cannot be deleted.';
    end if;
    return new;
  end if;
  -- Week 4: nobody (not even an admin) can demote or deactivate
  -- themselves, and the last active admin can never be demoted or
  -- deactivated — the platform must always keep an admin. Direct SQL
  -- (auth.uid() null, e.g. the first-admin seed) is exempt.
  if auth.uid() is not null
     and (new.role is distinct from old.role
          or new.is_active is distinct from old.is_active) then
    if old.id = auth.uid() then
      raise exception 'You cannot demote or deactivate your own account.';
    end if;
    if old.role = 'admin' and old.is_active
       and (new.role <> 'admin' or not new.is_active)
       and not exists (select 1 from public.profiles
                       where role = 'admin' and is_active and id <> old.id) then
      raise exception 'This is the last active admin and cannot be demoted or deactivated.';
    end if;
  end if;
  -- Loop 138: no reserved display name (admins exempt, except Anonymous).
  if auth.uid() is not null
     and new.name is distinct from old.name
     and public.is_reserved_name(new.name)
     -- Loop 161: an admin deleting an account sets the reserved
     -- 'Deleted user' label together with deactivation.
     and not (new.name = 'Deleted user' and not new.is_active)
     and (not public.is_admin()
          or trim(regexp_replace(lower(new.name), '[^a-z0-9]+', ' ', 'g'))
             ~ '(^| )anonymous( |$)') then
    raise exception 'This name is reserved. Please use your own name.';
  end if;
  -- Loop 170: nobody changes their OWN verified label, not even an
  -- admin — another admin must grant/remove it. (The delete-account
  -- transition above already returned; direct SQL seed has
  -- auth.uid() null and stays exempt.)
  if auth.uid() is not null and old.id = auth.uid()
     and (new.is_verified is distinct from old.is_verified
          or new.verified_at is distinct from old.verified_at) then
    raise exception 'You cannot change your own verified label. Ask another admin to do it.';
  end if;
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.role is distinct from old.role
     or new.is_verified is distinct from old.is_verified
     or new.verified_at is distinct from old.verified_at
     or new.is_active is distinct from old.is_active
     or new.created_at is distinct from old.created_at then
    raise exception 'Role, verified status and active status can only be changed by an admin.';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- Loop 138: renaming updates past non-anonymous contributions that
-- used the old profile name; a custom per-contribution name stays.
create or replace function public.sync_supporter_name()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name then
    update public.contributions
       set supporter_name = new.name
     where user_id = new.id and not is_anonymous
       and supporter_name = old.name;
    -- Loop 161: account deletion scrubs EVERY label/message the user
    -- left (custom per-contribution names too); amounts stay so other
    -- people's campaign totals never move.
    if new.name = 'Deleted user' and not new.is_active then
      update public.contributions
         set supporter_name = 'Deleted user', message = null
       where user_id = new.id;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists sync_supporter_name on public.profiles;
create trigger sync_supporter_name
  after update of name on public.profiles
  for each row execute function public.sync_supporter_name();

create or replace function public.guard_campaign_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  raised numeric;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  -- Loop 163: a refund that drops a Funded campaign below its goal
  -- before the end date returns it to Live (status only, totals must
  -- really be below goal). Closed/archived keep their status.
  if old.status = 'funded' and new.status = 'live' then
    if new.slug is distinct from old.slug
       or new.creator_id is distinct from old.creator_id
       or new.category_id is distinct from old.category_id
       or new.title is distinct from old.title
       or new.story is distinct from old.story
       or new.image_url is distinct from old.image_url
       or new.goal_amount is distinct from old.goal_amount
       or new.currency is distinct from old.currency
       or new.rejection_reason is distinct from old.rejection_reason
       or new.idempotency_key is distinct from old.idempotency_key
       or new.end_date is distinct from old.end_date
       or new.content_edited_at is distinct from old.content_edited_at
       or new.created_at is distinct from old.created_at then
      raise exception 'Only the status can change when a campaign returns to live.';
    end if;
    if old.end_date <= now() then
      raise exception 'An ended campaign cannot return to live.';
    end if;
    select coalesce(sum(amount), 0) into raised
      from public.contributions
      where campaign_id = old.id and status = 'completed';
    if raised >= old.goal_amount then
      raise exception 'A funded campaign returns to live only when a refund drops it below its goal.';
    end if;
    return new;
  end if;

  -- System transition Live -> Funded (owner or the contributor who reached
  -- the goal): status only, and completed contributions must cover the goal.
  if old.status = 'live' and new.status = 'funded' then
    if new.slug is distinct from old.slug
       or new.creator_id is distinct from old.creator_id
       or new.category_id is distinct from old.category_id
       or new.title is distinct from old.title
       or new.story is distinct from old.story
       or new.image_url is distinct from old.image_url
       or new.goal_amount is distinct from old.goal_amount
       or new.currency is distinct from old.currency
       or new.rejection_reason is distinct from old.rejection_reason
       or new.end_date is distinct from old.end_date
       or new.content_edited_at is distinct from old.content_edited_at
       or new.created_at is distinct from old.created_at then
      raise exception 'Only the status can change when a campaign becomes funded.';
    end if;
    select coalesce(sum(amount), 0) into raised
      from public.contributions
      where campaign_id = old.id and status = 'completed';
    if raised < old.goal_amount then
      raise exception 'A campaign becomes funded only when completed contributions reach its goal.';
    end if;
    return new;
  end if;

  if old.creator_id <> auth.uid() then
    raise exception 'Only the campaign owner or an admin can change this campaign.';
  end if;
  -- Loop 204: account-deletion scrub. The owner archives the campaign
  -- and replaces title/story with the exact deleted placeholders and
  -- clears image/rejection reason in ONE write (an already-archived
  -- campaign may be scrubbed in place). Pending/closed/archived owner
  -- edits are otherwise blocked below, so without this narrow branch
  -- a self-delete could not remove the creator's own campaign text.
  -- Goal/end/category/slug/creator must stay untouched.
  if new.status = 'archived'
     and new.title = 'Deleted campaign'
     and new.story = 'This campaign was archived because the creator deleted their account. The personal details in its story and updates were removed.'
     and new.image_url is null
     and new.rejection_reason is null
     and new.slug is not distinct from old.slug
     and new.creator_id is not distinct from old.creator_id
     and new.category_id is not distinct from old.category_id
     and new.goal_amount is not distinct from old.goal_amount
     and new.end_date is not distinct from old.end_date
     and new.currency is not distinct from old.currency
     and new.idempotency_key is not distinct from old.idempotency_key
     and new.created_at is not distinct from old.created_at then
    return new;
  end if;
  if new.creator_id is distinct from old.creator_id
     or new.slug is distinct from old.slug
     or new.currency is distinct from old.currency
     or new.idempotency_key is distinct from old.idempotency_key
     or new.created_at is distinct from old.created_at then
    raise exception 'Creator, slug and currency cannot be changed.';
  end if;
  -- Loop 164: the "edited after launch" marker is stamped by this
  -- trigger (live/funded/closed branch below), never set or cleared
  -- by the owner directly — pre-launch edits leave it untouched.
  if old.status in ('draft', 'rejected', 'pending')
     and new.content_edited_at is distinct from old.content_edited_at then
    raise exception 'The edited-after-launch marker cannot be set before launch.';
  end if;

  -- Draft: owner edits freely and may submit for review (drafts are
  -- deleted, never archived). Rejected: same, plus archive — the spec
  -- allows archiving any non-draft campaign (Loop 02).
  -- Going 'live' directly is admin approval only — never the owner.
  if old.status = 'draft' then
    if new.status not in ('draft', 'pending') then
      raise exception 'A draft campaign can only be saved or submitted for review.';
    end if;
    return new;
  end if;
  if old.status = 'rejected' then
    if new.status not in ('rejected', 'pending', 'archived') then
      raise exception 'A rejected campaign can only be saved, resubmitted or archived.';
    end if;
    return new;
  end if;
  -- Pending: no owner edits while waiting for review, but the owner may
  -- withdraw it by archiving (status change only).
  if old.status = 'pending' then
    if new.status = 'archived'
       and new.title is not distinct from old.title
       and new.story is not distinct from old.story
       and new.category_id is not distinct from old.category_id
       and new.goal_amount is not distinct from old.goal_amount
       and new.end_date is not distinct from old.end_date
       and new.image_url is not distinct from old.image_url
       and new.rejection_reason is not distinct from old.rejection_reason then
      return new;
    end if;
    raise exception 'A pending campaign cannot be edited by its owner.';
  end if;

  -- Live / Funded / Closed: title/story/image edits and archiving only.
  -- Goal, end date and category locked at approval (locked decision).
  -- Loop 164: a content edit here stamps content_edited_at (the
  -- public "Edited after launch" marker); the app notifies completed
  -- supporters + admins. It does NOT go back to pending review —
  -- re-review on big changes is an owner decision still pending.
  if old.status in ('live', 'funded', 'closed') then
    -- Loop 174 Note: closed stays visible as the supporters' record;
    -- the owner cannot archive it away (admins are exempt above and
    -- can still archive from the admin route).
    if old.status = 'closed' and new.status <> 'closed' then
      raise exception 'A closed campaign cannot be archived by its creator.';
    end if;
    if new.status not in (old.status, 'archived') then
      raise exception 'A % campaign can only be edited or archived by its owner.', old.status;
    end if;
    if new.goal_amount is distinct from old.goal_amount
       or new.end_date is distinct from old.end_date
       or new.category_id is distinct from old.category_id
       or new.rejection_reason is distinct from old.rejection_reason then
      raise exception 'Goal amount, end date and category are locked after admin approval.';
    end if;
    if new.title is distinct from old.title
       or new.story is distinct from old.story
       or new.image_url is distinct from old.image_url then
      new.content_edited_at := now();
    else
      new.content_edited_at := old.content_edited_at;
    end if;
    return new;
  end if;

  -- Archived: owner edits blocked, matching lib/server/service.ts.
  raise exception 'A % campaign cannot be edited by its owner.', old.status;
end;
$$;
drop trigger if exists guard_campaign_update on public.campaigns;
create trigger guard_campaign_update
  before update on public.campaigns
  for each row execute function public.guard_campaign_update();

-- Contributions (Loop 07): the TABLE is own/admin/campaign-creator read
-- only — anonymous givers' user_id must never be public. Public totals
-- and supporter lists read the public_contributions VIEW below instead.
-- A signed-in active user inserts own contribution only to live/funded
-- campaigns whose creator is active (deactivated creator = paused),
-- whole dollars $1-$100,000, status 'completed' only; the guard trigger
-- below forces created_at/provider and clears provider_intent_id, so a
-- direct PostgREST insert cannot bypass the app/payment rules.
drop policy if exists "contributions public read" on public.contributions;
drop policy if exists "contributions own admin creator read" on public.contributions;
create policy "contributions own admin creator read" on public.contributions for select
  using (user_id = auth.uid() or public.is_admin()
         or exists (select 1 from public.campaigns c
                    where c.id = campaign_id and c.creator_id = auth.uid()));
drop policy if exists "contributions own insert" on public.contributions;
create policy "contributions own insert" on public.contributions for insert
  with check (
    user_id = auth.uid()
    and status = 'completed'
    and amount >= 1 and amount <= 100000 and amount = trunc(amount)
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active)
    and exists (select 1 from public.campaigns c
                join public.profiles cp on cp.id = c.creator_id
                where c.id = campaign_id and c.status in ('live','funded')
                  and c.end_date > now() and cp.is_active)
  );

create or replace function public.guard_contribution_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Service role / direct SQL (auth.uid() null) is exempt: a future
  -- Stripe webhook flow inserts there with the real provider intent id.
  if auth.uid() is not null then
    new.created_at := now();
    new.provider := 'demo';
    new.provider_intent_id := null;
    if new.is_anonymous then
      -- Organizer self-contribution is allowed but never anonymous
      -- (owner decision 19 Dec 2026; labelled "Organizer" publicly).
      if exists (select 1 from public.campaigns c
                 where c.id = new.campaign_id and c.creator_id = new.user_id) then
        raise exception 'As the organizer, your contribution to your own campaign cannot be anonymous.';
      end if;
      new.supporter_name := 'Anonymous';
    elsif public.is_reserved_name(new.supporter_name)
      and (not public.is_admin()
           or trim(regexp_replace(lower(new.supporter_name),
                '[^a-z0-9]+', ' ', 'g')) ~ '(^| )anonymous( |$)') then
      raise exception 'This name is reserved. Please use your own name.';
    elsif exists (select 1 from public.campaigns c
                  join public.profiles cp on cp.id = c.creator_id
                  where c.id = new.campaign_id
                    and c.creator_id <> new.user_id
                    and trim(regexp_replace(lower(new.supporter_name),
                          '[^a-z0-9]+', ' ', 'g')) <> ''
                    and trim(regexp_replace(lower(new.supporter_name),
                          '[^a-z0-9]+', ' ', 'g'))
                        = trim(regexp_replace(lower(cp.name),
                          '[^a-z0-9]+', ' ', 'g'))) then
      -- Loop 202: no borrowing the organizer's exact name for the wall.
      raise exception 'That is the organizer''s name. Please use your own name.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists guard_contribution_insert on public.contributions;
create trigger guard_contribution_insert
  before insert on public.contributions
  for each row execute function public.guard_contribution_insert();

-- Campaign direct-insert guard (Loop 07): no preset rejection_reason,
-- no backdated created_at, pending only with a future end date.
-- (image_url https-only and goal >= $10 are table checks above.)
create or replace function public.guard_campaign_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.rejection_reason := null;
    new.created_at := now();
    new.updated_at := now();
    new.content_edited_at := null; -- Loop 164: never preset the marker
    if new.status = 'pending' and new.end_date <= now() then
      raise exception 'End date must be in the future when you submit for review.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists guard_campaign_insert on public.campaigns;
create trigger guard_campaign_insert
  before insert on public.campaigns
  for each row execute function public.guard_campaign_insert();

-- WARNING (Live Verify Note 2): this view runs as owner and anon can
-- read it, so ANY column added here becomes public. Add masked fields only.
-- Public supporter/totals view: completed only, anonymous user_id masked
-- (supporter_key keeps anonymous supporters distinct for counting
-- without identifying them). Runs as the view owner, so it can read the
-- table while the table itself stays private (Loop 07).
create or replace view public.public_contributions as
  select contributions.id, contributions.campaign_id,
         case when contributions.is_anonymous then null
              else contributions.user_id end as user_id,
         case when contributions.is_anonymous
              then 'anon:' || contributions.id::text
              else contributions.user_id::text end as supporter_key,
         case when contributions.is_anonymous then 'Anonymous'
              else contributions.supporter_name end as supporter_name,
         contributions.amount, contributions.message,
         contributions.is_anonymous, contributions.status,
         contributions.created_at,
         (contributions.user_id = campaigns.creator_id) as is_organizer
  from public.contributions
  join public.campaigns on campaigns.id = contributions.campaign_id
  where contributions.status = 'completed'
    -- Loop 141: archived (and draft/pending/rejected) campaigns'
    -- supporter names/messages must leave the public surface too,
    -- not just the campaign page. Creator/admin still read the
    -- contributions table itself under its RLS policy.
    and campaigns.status in ('live','funded','closed');
grant select on public.public_contributions to anon, authenticated;
-- Live fix 19 Dec 2026: new Supabase projects default views to
-- security_invoker, which made public totals read $0 (RLS hid the rows).
-- The view must run as owner so masked public totals/supporters work
-- while the contributions table itself stays private.
alter view public.public_contributions set (security_invoker = false);
drop policy if exists "contributions admin update" on public.contributions;
create policy "contributions admin update" on public.contributions for update
  using (public.is_admin()) with check (public.is_admin());

-- Updates: public read only on public (live/funded/closed) campaigns —
-- updates on draft/pending/rejected/archived campaigns stay private to
-- the owner and admins (second-Muse Week 2 review, 19 Dec 2026).
-- Owner posts on own campaign.
drop policy if exists "updates public read" on public.campaign_updates;
create policy "updates public read" on public.campaign_updates for select
  using (exists (select 1 from public.campaigns c
                 where c.id = campaign_id
                   and (c.status in ('live','funded','closed')
                        or c.creator_id = auth.uid()))
         or public.is_admin());
drop policy if exists "updates owner insert" on public.campaign_updates;
create policy "updates owner insert" on public.campaign_updates for insert
  with check (exists (select 1 from public.campaigns c
                      where c.id = campaign_id and c.creator_id = auth.uid()));
-- Owner deletes own updates; admin may also delete (moderation) but
-- never edit — editing would put words in the creator's mouth.
drop policy if exists "updates owner delete" on public.campaign_updates;
create policy "updates owner delete" on public.campaign_updates for delete
  using (public.is_admin()
         or exists (select 1 from public.campaigns c
                    where c.id = campaign_id and c.creator_id = auth.uid()));
drop policy if exists "updates owner update" on public.campaign_updates;
create policy "updates owner update" on public.campaign_updates for update
  using (exists (select 1 from public.campaigns c
                 where c.id = campaign_id and c.creator_id = auth.uid()))
  with check (exists (select 1 from public.campaigns c
                      where c.id = campaign_id and c.creator_id = auth.uid()));

-- History: owner + admin read; writes happen via server/admin actions.
drop policy if exists "history owner admin read" on public.campaign_status_history;
create policy "history owner admin read" on public.campaign_status_history for select
  using (public.is_admin() or exists (
    select 1 from public.campaigns c
    where c.id = campaign_id and c.creator_id = auth.uid()));
-- History writes: an admin, the campaign owner (create/submit/archive),
-- or the contributor whose completed contribution flipped Live -> Funded
-- (contribution_id must be their own completed contribution on that
-- campaign). Nobody can write history for someone else's campaign
-- (second-Muse Week 2 review, 19 Dec 2026). Cron writes use the
-- service-role key, which bypasses RLS.
drop policy if exists "history admin write" on public.campaign_status_history;
-- Owner rows must describe a transition the owner can really make, and
-- the campaign must already be in the new status (the app updates the
-- campaign first, then writes history) — no invented audit rows
-- (second-Muse Q1-Q5 review, 19 Dec 2026). Create is null->draft while
-- the campaign may already be pending (create+submit), so that one row
-- does not require status = 'draft'.
create policy "history admin write" on public.campaign_status_history for insert
  with check (
    public.is_admin()
    or (changed_by = auth.uid()
        and (exists (select 1 from public.campaigns c
                     where c.id = campaign_id and c.creator_id = auth.uid()
                       and ((old_status is null and new_status = 'draft')
                            or (old_status in ('draft', 'rejected')
                                and new_status = 'pending'
                                and c.status = 'pending')
                            or (old_status in ('pending', 'rejected', 'live',
                                               'funded', 'closed')
                                and new_status = 'archived'
                                and c.status = 'archived')))
             or (new_status = 'funded'
                 and exists (select 1 from public.contributions k
                             where k.id = contribution_id
                               and k.campaign_id = campaign_id
                               and k.user_id = auth.uid()
                               and k.status = 'completed'))
             -- Loop 163: the supporter whose refund dropped a funded
             -- campaign below its goal writes the funded -> live row
             -- (the app flips the campaign first, then history).
             or (old_status = 'funded' and new_status = 'live'
                 and exists (select 1 from public.campaigns c
                             where c.id = campaign_id and c.status = 'live')
                 and exists (select 1 from public.contributions k
                             where k.id = contribution_id
                               and k.campaign_id = campaign_id
                               and k.user_id = auth.uid()
                               and k.status = 'refunded'))))
  );

-- Notifications: each user reads/updates only their own.
drop policy if exists "notifications own read" on public.notifications;
create policy "notifications own read" on public.notifications for select
  using (user_id = auth.uid());
drop policy if exists "notifications own update" on public.notifications;
create policy "notifications own update" on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "notifications admin insert" on public.notifications;
create policy "notifications admin insert" on public.notifications for insert
  with check (public.is_admin());
-- Loop 161: account deletion removes the user's notifications
-- (own rows for self-delete, any rows for an admin delete).
drop policy if exists "notifications own/admin delete" on public.notifications;
create policy "notifications own/admin delete" on public.notifications for delete
  using (user_id = auth.uid() or public.is_admin());

-- Own update may change ONLY is_read (Loop 05): title/body/type/recipient
-- are locked by trigger, since RLS cannot compare OLD vs NEW. Admins and
-- the service role (auth.uid() null) are exempt.
create or replace function public.guard_notification_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.campaign_id is distinct from old.campaign_id
     or new.type is distinct from old.type
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.created_at is distinct from old.created_at then
    raise exception 'Only the read flag of a notification can be changed.';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_notification_update on public.notifications;
create trigger guard_notification_update
  before update on public.notifications
  for each row execute function public.guard_notification_update();


-- ---------- Notifications via security-definer RPC ----------
-- A creator must notify admins on submit, and a contributor must notify
-- the creator — neither can insert a notification row for someone else
-- under RLS. The server API calls this function instead; direct inserts
-- stay admin-only (policy above).
-- Hardened after the second-Muse Week 2 review (19 Dec 2026): the type
-- is whitelisted and the recipient must match the event, so a signed-in
-- user cannot spam arbitrary notifications to arbitrary people:
--   campaign_submitted   owner -> an active admin, campaign pending
--   campaign_approved    admin -> creator, campaign live/funded/closed;
--                        Loop 169: a self-approving admin creator ->
--                        the OTHER active admins instead
--   campaign_rejected    admin -> creator, campaign rejected;
--                        Loop 169: self-rejection -> other admins
--   campaign_update      creator -> a completed supporter (never the
--                        creator), campaign live/funded/closed; at most
--                        one per supporter per campaign per 24h (Loop 140);
--                        Loop 174: on a closed campaign also creator ->
--                        an active admin (same 24h cap)
--   campaign_archived    admin -> creator, or admin/creator -> a
--                        completed supporter, campaign archived;
--                        Loop 169: creator withdrawing a pending
--                        campaign -> the active admins
--   campaign_closed      admin -> creator or a completed supporter,
--                        campaign closed (policy close; expiry close
--                        notifies via service-role insert)
--   contribution_received contributor -> creator (completed contribution)
--   goal_reached         contributor or creator -> creator, goal met
--   contribution_recorded supporter -> themselves (completed contribution)
--   campaign_reported    reporter -> an active admin (Loop 162; the
--                        reporter must have a campaign_reports row)
--   contribution_refunded supporter/admin -> supporter or creator
--                        (Loop 163; a refunded contribution must exist)
--   support_message_hidden admin -> supporter (Loop 191; the
--                        supporter has a contribution on the campaign
--                        whose message is now removed)
--   contact_message      NOT here: guests have no session, so the
--                        submit_contact_message RPC below writes it
--   campaign_edited      creator -> a completed supporter or an
--                        active admin (never the creator), campaign
--                        live/funded/closed with content_edited_at
--                        stamped; at most one per recipient per
--                        campaign per 24h (Loop 164)
--   account_deactivated / account_reactivated / role_changed /
--   creator_verified / creator_unverified
--                        admin -> that user, no campaign attached
--                        (Loop 166: the deactivation notice is
--                        written even though the user cannot sign
--                        in yet — they read it after reactivation)
--   account_email_changed / account_password_changed
--                        the user -> themselves, no campaign
--                        attached (Loop 214: an email/password
--                        change must leave an in-app record the
--                        owner can see; self-only, so nobody can
--                        plant one in another inbox)
create or replace function public.create_notification(
  p_user_id uuid, p_campaign_id uuid, p_type text, p_title text, p_body text
) returns void language plpgsql security definer set search_path = public as $$
declare
  camp public.campaigns%rowtype;
  allowed boolean := false;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.profiles
                 where id = auth.uid() and is_active) then
    raise exception 'account is not active';
  end if;
  if char_length(coalesce(p_title, '')) > 200
     or char_length(coalesce(p_body, '')) > 2000 then
    raise exception 'notification text is too long';
  end if;

  if p_type in ('account_deactivated', 'account_reactivated',
                'role_changed', 'creator_verified',
                'creator_unverified') then
    allowed := public.is_admin() and p_campaign_id is null;
  elsif p_type in ('account_email_changed',
                   'account_password_changed') then
    -- Loop 214: self-notice only.
    allowed := p_user_id = auth.uid() and p_campaign_id is null;
  elsif p_campaign_id is not null then
    select * into camp from public.campaigns where id = p_campaign_id;
    if found then
      if p_type = 'campaign_submitted' then
        allowed := camp.creator_id = auth.uid()
          and camp.status = 'pending'
          and exists (select 1 from public.profiles
                      where id = p_user_id and role = 'admin' and is_active);
      elsif p_type = 'campaign_approved' then
        allowed := public.is_admin()
          and camp.status in ('live', 'funded', 'closed')
          and (p_user_id = camp.creator_id
               or (camp.creator_id = auth.uid()
                   and p_user_id <> auth.uid()
                   and exists (select 1 from public.profiles
                               where id = p_user_id and role = 'admin'
                                 and is_active)));
      elsif p_type = 'campaign_rejected' then
        allowed := public.is_admin() and camp.status = 'rejected'
          and (p_user_id = camp.creator_id
               or (camp.creator_id = auth.uid()
                   and p_user_id <> auth.uid()
                   and exists (select 1 from public.profiles
                               where id = p_user_id and role = 'admin'
                                 and is_active)));
      elsif p_type = 'campaign_update' then
        -- Loop 140: creator tells a completed supporter about an
        -- update; the creator never gets the supporter variant.
        -- Loop 174: on a CLOSED campaign the creator also tells the
        -- active admins (post/edit/delete of an update on the closed
        -- page is never silent past the admin who closed it).
        allowed := camp.creator_id = auth.uid()
          and camp.status in ('live', 'funded', 'closed')
          and p_user_id <> camp.creator_id
          and (exists (select 1 from public.contributions
                       where campaign_id = camp.id and user_id = p_user_id
                         and status = 'completed')
               or (camp.status = 'closed'
                   and exists (select 1 from public.profiles
                               where id = p_user_id and role = 'admin'
                                 and is_active)));
      elsif p_type = 'campaign_edited' then
        -- Loop 164: the creator tells completed supporters and
        -- active admins that title/story/image changed after
        -- launch. content_edited_at must really be stamped (the
        -- guard trigger stamps it on the edit itself), and the
        -- creator never gets their own notice.
        allowed := camp.creator_id = auth.uid()
          and camp.status in ('live', 'funded', 'closed')
          and camp.content_edited_at is not null
          and p_user_id <> camp.creator_id
          and (exists (select 1 from public.contributions
                       where campaign_id = camp.id
                         and user_id = p_user_id
                         and status = 'completed')
               or exists (select 1 from public.profiles
                          where id = p_user_id and role = 'admin'
                            and is_active));
      elsif p_type = 'campaign_archived' then
        allowed := camp.status = 'archived'
          and ((public.is_admin() and p_user_id = camp.creator_id)
               -- Loop 169: pending withdraw tells the admins.
               or (camp.creator_id = auth.uid()
                   and p_user_id <> auth.uid()
                   and exists (select 1 from public.profiles
                               where id = p_user_id and role = 'admin'
                                 and is_active))
               or ((public.is_admin() or camp.creator_id = auth.uid())
                   and p_user_id <> camp.creator_id
                   and exists (select 1 from public.contributions
                               where campaign_id = camp.id
                                 and user_id = p_user_id
                                 and status = 'completed')));
      elsif p_type = 'campaign_closed' then
        allowed := public.is_admin() and camp.status = 'closed'
          and (p_user_id = camp.creator_id
               or (p_user_id <> camp.creator_id
                   and exists (select 1 from public.contributions
                               where campaign_id = camp.id
                                 and user_id = p_user_id
                                 and status = 'completed')));
      elsif p_type = 'contribution_received' then
        allowed := p_user_id = camp.creator_id
          and exists (select 1 from public.contributions
                      where campaign_id = camp.id and user_id = auth.uid()
                        and status = 'completed');
      elsif p_type = 'goal_reached' then
        allowed := p_user_id = camp.creator_id
          and (camp.creator_id = auth.uid()
               or exists (select 1 from public.contributions
                          where campaign_id = camp.id
                            and user_id = auth.uid()
                            and status = 'completed'))
          and (select coalesce(sum(amount), 0) from public.contributions
               where campaign_id = camp.id and status = 'completed')
              >= camp.goal_amount;
      elsif p_type = 'contribution_recorded' then
        allowed := p_user_id = auth.uid()
          and exists (select 1 from public.contributions
                      where campaign_id = camp.id and user_id = auth.uid()
                        and status = 'completed');
      elsif p_type = 'campaign_reported' then
        -- Loop 162: the reporter tells an active admin; a real
        -- campaign_reports row by this reporter must exist.
        allowed := exists (select 1 from public.profiles
                           where id = p_user_id and role = 'admin'
                             and is_active)
          and exists (select 1 from public.campaign_reports
                      where campaign_id = camp.id
                        and reporter_id = auth.uid());
      elsif p_type = 'contribution_refunded' then
        -- Loop 163: supporter receipt + creator notice. A refunded
        -- contribution by the caller (or any, for an admin) must
        -- exist, and the recipient is its supporter or the creator.
        allowed := exists (select 1 from public.contributions k
                           where k.campaign_id = camp.id
                             and k.status = 'refunded'
                             and (k.user_id = auth.uid()
                                  or public.is_admin())
                             and p_user_id in (k.user_id, camp.creator_id));
      elsif p_type = 'support_message_hidden' then
        -- Loop 191: admin tells the supporter their public message
        -- was removed; a contribution by the recipient on this
        -- campaign with no message left must exist.
        allowed := public.is_admin()
          and exists (select 1 from public.contributions k
                      where k.campaign_id = camp.id
                        and k.user_id = p_user_id
                        and k.message is null);
      end if;
    end if;
  end if;

  if not allowed then
    raise exception 'notification not allowed';
  end if;
  -- Loop 140 update-spam guard: at most one campaign_update notice
  -- per supporter per campaign per 24 hours, however many updates
  -- the creator posts. Loop 164: the same cap for campaign_edited,
  -- so fixing three typos in a row does not flood inboxes (the
  -- detail-page marker date still moves on every edit). Returns
  -- quietly like the dedupe below.
  if p_type in ('campaign_update', 'campaign_edited')
     and exists (select 1 from public.notifications
                 where user_id = p_user_id
                   and campaign_id = p_campaign_id
                   and type = p_type
                   and created_at > now() - interval '24 hours') then
    return;
  end if;
  -- Repeat-spam guard (second-Muse Q1-Q5 review, 19 Dec 2026): the same
  -- notification to the same person is recorded at most once per
  -- 10 minutes, so a real event cannot be replayed as inbox spam.
  -- Returns quietly so the app flow that triggered it still succeeds.
  if exists (select 1 from public.notifications
             where user_id = p_user_id
               and campaign_id is not distinct from p_campaign_id
               and type = p_type and title = p_title and body = p_body
               and created_at > now() - interval '10 minutes') then
    return;
  end if;
  insert into public.notifications (user_id, campaign_id, type, title, body)
  values (p_user_id, p_campaign_id, p_type, p_title, p_body);
end;
$$;
revoke all on function public.create_notification(uuid, uuid, text, text, text) from public;
grant execute on function public.create_notification(uuid, uuid, text, text, text) to authenticated;

-- ---------- Admin user list RPC (Week 4) ----------
-- Emails live in auth.users, which PostgREST cannot read with a user
-- token. This security-definer function returns profiles + email to
-- ACTIVE ADMINS ONLY (it raises for everyone else), so emails are never
-- exposed by the public profiles read policy.
create or replace function public.admin_list_users()
returns table (
  id uuid, name text, email text, role text, is_verified boolean,
  verified_at timestamptz, is_active boolean, created_at timestamptz
) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Only an admin can list users.';
  end if;
  return query
    select p.id, p.name, u.email::text, p.role, p.is_verified,
           p.verified_at, p.is_active, p.created_at
    from public.profiles p
    join auth.users u on u.id = p.id
    order by p.created_at asc;
end;
$$;
revoke all on function public.admin_list_users() from public;
grant execute on function public.admin_list_users() to authenticated;

-- ---------- Site branding (Admin -> Branding) ----------
-- Single row (id = 1): site name, tagline, logo, primary colour,
-- editable by an admin from /admin/branding with no code change.
-- Public SELECT only; there are deliberately NO insert/update/delete
-- policies, so writes happen only through the server API after an
-- admin check, using the service-role key. This whole block is
-- idempotent: on an existing live database, run just this block.
create table if not exists public.site_settings (
  id integer primary key check (id = 1),
  site_name text not null default 'Hopevia'
    check (char_length(site_name) between 1 and 320), -- 1-40 graphemes
  tagline text not null default 'Small help. Big change.'
    check (char_length(tagline) <= 640), -- 80 graphemes
  -- https URL (<=500 chars, checked by the API) or an uploaded logo
  -- stored as a data URL (<=200 KB image, API-checked).
  logo_url text check (logo_url is null or char_length(logo_url) <= 280000),
  primary_color text not null default '#009688'
    check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
drop policy if exists "site settings public read" on public.site_settings;
create policy "site settings public read" on public.site_settings
  for select using (true);
grant select on public.site_settings to anon, authenticated;
revoke insert, update, delete on public.site_settings from anon, authenticated;
insert into public.site_settings (id, site_name, tagline, logo_url, primary_color)
values (1, 'Hopevia', 'Small help. Big change.', null, '#009688')
on conflict (id) do nothing;
-- Loop 139: branding text carries no invisible/bidi characters and
-- the site name is visibly non-empty (helpers defined above).
update public.site_settings
   set site_name = case
         when public.visible_text_len(
                public.strip_invisible_text(site_name)) >= 1
         then public.strip_invisible_text(site_name) else 'Hopevia' end,
       tagline = public.strip_invisible_text(tagline)
 where site_name <> public.strip_invisible_text(site_name)
    or tagline <> public.strip_invisible_text(tagline);
alter table public.site_settings
  drop constraint if exists site_settings_name_visible;
alter table public.site_settings
  add constraint site_settings_name_visible check (
    public.visible_text_len(site_name) >= 1
    and site_name = public.strip_invisible_text(site_name)) not valid;
alter table public.site_settings
  drop constraint if exists site_settings_tagline_visible;
alter table public.site_settings
  add constraint site_settings_tagline_visible check (
    tagline = public.strip_invisible_text(tagline)) not valid;

-- Loop 146: character limits count grapheme clusters in the app
-- (a family emoji is 1 character, not 11 UTF-16 units). PostgreSQL
-- char_length() counts code points, so the database caps below are
-- storage ceilings — 8 code points per grapheme, mirroring
-- exceedsCharLimit() in lib/validation.ts — wide enough that a
-- value the app accepts is never rejected here. Idempotent: drops
-- the older tighter caps (inline auto-named + named) and re-adds.
alter table public.profiles drop constraint if exists profiles_name_check;
alter table public.profiles drop constraint if exists profiles_name_len;
alter table public.profiles drop constraint if exists profiles_name_len_grapheme;
alter table public.profiles add constraint profiles_name_len_grapheme
  check (char_length(name) <= 640);
alter table public.campaigns drop constraint if exists campaigns_title_check;
alter table public.campaigns drop constraint if exists campaigns_title_len_grapheme;
alter table public.campaigns add constraint campaigns_title_len_grapheme
  check (char_length(title) between 5 and 960);
alter table public.campaigns drop constraint if exists campaigns_story_check;
alter table public.campaigns drop constraint if exists campaigns_story_len_grapheme;
alter table public.campaigns add constraint campaigns_story_len_grapheme
  check (char_length(story) between 40 and 80000);
alter table public.contributions drop constraint if exists contributions_supporter_name_check;
alter table public.contributions drop constraint if exists contributions_supporter_name_len_grapheme;
alter table public.contributions add constraint contributions_supporter_name_len_grapheme
  check (char_length(supporter_name) <= 640);
alter table public.contributions drop constraint if exists contributions_message_check;
alter table public.contributions drop constraint if exists contributions_message_len;
alter table public.contributions drop constraint if exists contributions_message_len_grapheme;
alter table public.contributions add constraint contributions_message_len_grapheme
  check (message is null or char_length(message) <= 2240);
alter table public.campaign_updates drop constraint if exists campaign_updates_title_check;
alter table public.campaign_updates drop constraint if exists campaign_updates_title_len_grapheme;
alter table public.campaign_updates add constraint campaign_updates_title_len_grapheme
  check (char_length(title) between 3 and 960);
alter table public.campaign_updates drop constraint if exists campaign_updates_body_check;
alter table public.campaign_updates drop constraint if exists campaign_updates_body_len_grapheme;
alter table public.campaign_updates add constraint campaign_updates_body_len_grapheme
  check (char_length(body) between 10 and 40000);
alter table public.site_settings drop constraint if exists site_settings_site_name_check;
alter table public.site_settings drop constraint if exists site_settings_site_name_len_grapheme;
alter table public.site_settings add constraint site_settings_site_name_len_grapheme
  check (char_length(site_name) between 1 and 320);
alter table public.site_settings drop constraint if exists site_settings_tagline_check;
alter table public.site_settings drop constraint if exists site_settings_tagline_len_grapheme;
alter table public.site_settings add constraint site_settings_tagline_len_grapheme
  check (char_length(tagline) <= 640);

-- ---------- Campaign reports, contact, refunds (Loops 162-163) ----------
-- Idempotent block: on an existing live database, run this block
-- (plus the updated guard_campaign_update / history policy /
-- create_notification above) once. Loop 162: users flag a public
-- campaign for admin review; the contact form works without an
-- account so a deactivated user can still reach the admin. Loop 163:
-- contribution refund (owner or admin, completed -> refunded only).
create table if not exists public.campaign_reports (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null
    check (reason in ('fraud','spam','inappropriate','other')),
  detail text check (detail is null or char_length(detail) <= 4000), -- 500 graphemes
  status text not null default 'open'
    check (status in ('open','resolved','dismissed')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
  -- Loop 203: no table-wide unique here — see the partial unique
  -- index below (one OPEN report per user per campaign).
);
create index if not exists campaign_reports_status_idx
  on public.campaign_reports (status, created_at desc);
-- Loop 203 Minor 1: the old unique (reporter_id, campaign_id) meant
-- a dismissed/resolved report silenced that reporter forever. Drop
-- it (Postgres default constraint name; drop-if-exists keeps
-- re-runs safe) and guard only OPEN reports instead, so fresh
-- abuse after a closed report can be reported again.
alter table public.campaign_reports
  drop constraint if exists campaign_reports_reporter_id_campaign_id_key;
create unique index if not exists campaign_reports_open_unique
  on public.campaign_reports (reporter_id, campaign_id)
  where status = 'open';
alter table public.campaign_reports enable row level security;
-- Insert: own report, active account, public campaign, never your own.
drop policy if exists "campaign reports own insert" on public.campaign_reports;
create policy "campaign reports own insert" on public.campaign_reports
  for insert with check (
    reporter_id = auth.uid() and status = 'open'
    and reviewed_by is null and reviewed_at is null
    and exists (select 1 from public.profiles p
                where p.id = auth.uid() and p.is_active)
    and exists (select 1 from public.campaigns c
                where c.id = campaign_id and c.creator_id <> auth.uid()
                  and c.status in ('live','funded','closed'))
  );
drop policy if exists "campaign reports own/admin read" on public.campaign_reports;
create policy "campaign reports own/admin read" on public.campaign_reports
  for select using (reporter_id = auth.uid() or public.is_admin());
drop policy if exists "campaign reports admin update" on public.campaign_reports;
create policy "campaign reports admin update" on public.campaign_reports
  for update using (public.is_admin()) with check (public.is_admin());
-- No delete policy: reports are dismissed/resolved, never erased.

create or replace function public.guard_campaign_report()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return new; -- service role / direct SQL
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.status := 'open';
    new.reviewed_by := null;
    new.reviewed_at := null;
    return new;
  end if;
  -- Update: admin only, and only the review fields may change.
  if not public.is_admin() then
    raise exception 'Only an admin can review campaign reports.';
  end if;
  -- Loop 203 Note: a closed report is final — no dismiss<->resolve
  -- flipping at the database level either (service role / direct
  -- SQL above can still correct a row deliberately).
  if old.status <> 'open' then
    raise exception 'This report is already % and cannot be changed.', old.status;
  end if;
  if new.id is distinct from old.id
     or new.campaign_id is distinct from old.campaign_id
     or new.reporter_id is distinct from old.reporter_id
     or new.reason is distinct from old.reason
     or new.detail is distinct from old.detail
     or new.created_at is distinct from old.created_at then
    raise exception 'Only the review status of a report can be changed.';
  end if;
  if new.status is distinct from old.status
     and new.reviewed_by is distinct from auth.uid() then
    raise exception 'The reviewing admin must be recorded.';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_campaign_report_insert on public.campaign_reports;
create trigger guard_campaign_report_insert
  before insert on public.campaign_reports
  for each row execute function public.guard_campaign_report();
drop trigger if exists guard_campaign_report_update on public.campaign_reports;
create trigger guard_campaign_report_update
  before update on public.campaign_reports
  for each row execute function public.guard_campaign_report();

-- Loop 163 refund: the owner may flip own completed -> refunded
-- (admins already have an update policy); the guard trigger below
-- limits EVERY authenticated update to that one transition, or the
-- supporter-label sync the rename/delete triggers perform.
drop policy if exists "contributions owner refund update" on public.contributions;
create policy "contributions owner refund update" on public.contributions
  for update
  using (user_id = auth.uid() and status = 'completed')
  with check (user_id = auth.uid() and status = 'refunded');
-- Loop 191: the supporter may also remove ONLY their own public
-- message (admins use the admin update policy above). The guard
-- trigger below already limits a same-status update to message ->
-- null / label sync, so this policy cannot move money or ownership.
drop policy if exists "contributions owner message update" on public.contributions;
create policy "contributions owner message update" on public.contributions
  for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
create or replace function public.guard_contribution_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return new; -- service role / direct SQL (future Stripe webhook)
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'completed' or new.status <> 'refunded' then
      raise exception 'A contribution can only move from completed to refunded.';
    end if;
    if old.user_id <> auth.uid() and not public.is_admin() then
      raise exception 'Only the supporter or an admin can refund this contribution.';
    end if;
    if new.id is distinct from old.id
       or new.campaign_id is distinct from old.campaign_id
       or new.user_id is distinct from old.user_id
       or new.supporter_name is distinct from old.supporter_name
       or new.amount is distinct from old.amount
       or new.message is distinct from old.message
       or new.is_anonymous is distinct from old.is_anonymous
       or new.provider is distinct from old.provider
       or new.provider_intent_id is distinct from old.provider_intent_id
       or new.idempotency_key is distinct from old.idempotency_key
       or new.created_at is distinct from old.created_at then
      raise exception 'Only the status can change when a contribution is refunded.';
    end if;
    return new;
  end if;
  -- Same status: only the supporter label/message sync (profile
  -- rename or account-delete scrub, sync_supporter_name trigger).
  if old.user_id <> auth.uid() and not public.is_admin() then
    raise exception 'Only the supporter or an admin can change this contribution.';
  end if;
  if new.id is distinct from old.id
     or new.campaign_id is distinct from old.campaign_id
     or new.user_id is distinct from old.user_id
     or new.amount is distinct from old.amount
     or new.is_anonymous is distinct from old.is_anonymous
     or new.provider is distinct from old.provider
     or new.provider_intent_id is distinct from old.provider_intent_id
     or new.idempotency_key is distinct from old.idempotency_key
     or new.created_at is distinct from old.created_at then
    raise exception 'Contribution amount and ownership cannot be changed.';
  end if;
  if new.supporter_name is distinct from old.supporter_name
     and new.supporter_name <> 'Deleted user'
     and not exists (select 1 from public.profiles p
                     where p.id = old.user_id and p.name = new.supporter_name) then
    raise exception 'The supporter label can only follow the profile name.';
  end if;
  if new.message is distinct from old.message and new.message is not null then
    raise exception 'A support message can only be removed, not edited.';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_contribution_update on public.contributions;
create trigger guard_contribution_update
  before update on public.contributions
  for each row execute function public.guard_contribution_update();

-- Loop 163: the supporter/admin whose refund dropped a funded
-- campaign below its goal flips it back to Live with their own
-- token; guard_campaign_update verifies the totals and that only
-- the status changes.
drop policy if exists "campaigns funded revert transition" on public.campaigns;
create policy "campaigns funded revert transition" on public.campaigns
  for update
  using (status = 'funded' and auth.uid() is not null)
  with check (status = 'live');

-- Loop 162 contact form: public on purpose (a deactivated user
-- cannot sign in). This security-definer RPC validates the fields
-- and writes one notification per active admin; direct notification
-- inserts stay admin-only. A signed-in active sender is identified
-- from their profile/auth record — submitted name/email are ignored,
-- so nobody can impersonate another account. The app additionally
-- rate-limits per IP; the caps here stop direct-RPC inbox floods.
create or replace function public.submit_contact_message(
  p_name text, p_email text, p_message text
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_email text;
  v_message text;
  v_body text;
  v_guest boolean := true;
  v_norm text;
begin
  v_message := public.strip_invisible_text(coalesce(p_message, ''));
  if public.visible_text_len(v_message) < 10
     or char_length(v_message) > 8000 then
    raise exception 'Please write a short message (10-1000 characters).';
  end if;
  if auth.uid() is not null
     and exists (select 1 from public.profiles
                 where id = auth.uid() and is_active) then
    select name into v_name from public.profiles where id = auth.uid();
    select email::text into v_email from auth.users where id = auth.uid();
    v_name := coalesce(nullif(trim(v_name), ''), 'Hopevia member');
    v_guest := false;
  else
    v_name := public.strip_invisible_text(coalesce(p_name, ''));
    v_email := lower(trim(coalesce(p_email, '')));
    if public.visible_text_len(v_name) < 2
       or char_length(v_name) > 640 then
      raise exception 'Please enter your name (2-80 characters).';
    end if;
    if char_length(v_email) > 254
       or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'Please enter a valid email address so the admin can reply.';
    end if;
    -- Loop 203 Minor 3: a guest may not sign as the site team —
    -- same reserved labels as the app guard (Loops 138/202),
    -- normalised so case/punctuation cannot dodge it. Signed-in
    -- senders above keep their profile name untouched.
    v_norm := trim(regexp_replace(lower(v_name), '[^a-z0-9]+', ' ', 'g'));
    if v_norm in ('anonymous','admin','administrator','moderator',
                  'support','team','staff','official','system',
                  'supporter','hopevia','hopevia member','verified',
                  'deleted user')
       or (' ' || v_norm || ' ') like '% anonymous %'
       or replace(v_norm, ' ', '') like '%hopevia%' then
      raise exception 'This name is reserved. Please use your own name.';
    end if;
  end if;
  if (select count(*) from public.notifications
      where type = 'contact_message'
        and created_at > now() - interval '1 hour') >= 100 then
    raise exception 'Too many messages right now. Please try again later.';
  end if;
  -- Loop 203: guest senders are labelled unverified in the admin
  -- inbox; signed-in senders are identified from their profile.
  v_body := left('From ' || v_name
    || case when v_guest then ' (guest, unverified)' else '' end
    || ' (' || v_email || '): ' || v_message, 1900);
  if exists (select 1 from public.notifications
             where type = 'contact_message' and body = v_body
               and created_at > now() - interval '10 minutes') then
    return; -- identical repeat: recorded once
  end if;
  insert into public.notifications (user_id, campaign_id, type, title, body)
  select id, null, 'contact_message', 'Contact message', v_body
  from public.profiles
  where role = 'admin' and is_active;
end;
$$;
revoke all on function public.submit_contact_message(text, text, text) from public;
grant execute on function public.submit_contact_message(text, text, text)
  to anon, authenticated;

-- ---------- Admin audit log (Loop 166) ----------
-- Idempotent block: on an existing live database, run this block
-- (plus the Loop 164 content_edited_at column / guard triggers /
-- create_notification above) once. Every successful admin user
-- action (verify/unverify/promote/demote/deactivate/reactivate/
-- delete) and every branding save writes one row: who, what, whom,
-- old -> new detail, when. Campaign approve/reject/close/archive
-- already live in campaign_status_history. Labels are stored at
-- write time so the record stays readable after a rename/delete.
create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_label text not null check (char_length(actor_label) <= 640),
  action text not null check (action in
    ('verify','unverify','promote','demote','deactivate',
     'reactivate','delete','branding_update')),
  target_type text not null check (target_type in ('user','site_settings')),
  target_id text not null check (char_length(target_id) <= 128),
  target_label text not null check (char_length(target_label) <= 640),
  detail text not null default '' check (char_length(detail) <= 4000),
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_log_created_idx
  on public.admin_audit_log (created_at desc);
-- Loop 191: admin support-message removal joins the audit trail.
-- (Constraint names are the Postgres defaults from the create above;
-- drop-if-exists keeps schema re-runs on the live DB safe.)
alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_action_check;
alter table public.admin_audit_log
  add constraint admin_audit_log_action_check check (action in
    ('verify','unverify','promote','demote','deactivate',
     'reactivate','delete','branding_update','hide_message',
     -- Loop 203: refunds (admin/owner labels) + report decisions.
     'admin_refund','owner_refund',
     'report_dismiss','report_resolve','report_archive'));
alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_target_type_check;
alter table public.admin_audit_log
  add constraint admin_audit_log_target_type_check
  check (target_type in
    ('user','site_settings','contribution','campaign_report'));
alter table public.admin_audit_log enable row level security;
-- Read: active admins only (any admin can see what another did).
drop policy if exists "admin audit admin read" on public.admin_audit_log;
create policy "admin audit admin read" on public.admin_audit_log
  for select using (public.is_admin());
-- Insert: an active admin, only as themselves — nobody can forge
-- another admin's name. Branding saves insert via the service-role
-- key after the server-side admin check (no user token there).
-- Loop 203: a supporter refunding their OWN contribution also
-- leaves a row (owner_refund label) — allowed only as themselves,
-- only for a contribution that is theirs and already refunded,
-- so the trail cannot be used to invent refunds.
drop policy if exists "admin audit admin insert" on public.admin_audit_log;
create policy "admin audit admin insert" on public.admin_audit_log
  for insert with check (
    (public.is_admin() and actor_id = auth.uid())
    or (actor_id = auth.uid() and action = 'owner_refund'
        and target_type = 'contribution'
        and exists (select 1 from public.contributions c
                    where c.id::text = target_id
                      and c.user_id = auth.uid()
                      and c.status = 'refunded')));
-- No update/delete policy: audit rows cannot be rewritten or erased
-- through the API.

-- ---------- Seed categories ----------
insert into public.categories (name, slug) values
  ('Education','education'), ('Health','health'), ('Community','community'),
  ('Business','business'), ('Emergency','emergency'), ('Environment','environment')
on conflict (slug) do nothing;

-- ---------- Seed sample campaigns ----------
-- Sample campaigns need a creator profile, which needs an Auth user.
-- After creating the first admin (below), uncomment and run this block,
-- replacing the email. Amounts/names are fictional demo data.
/*
insert into public.campaigns
  (slug, creator_id, category_id, title, story, goal_amount, status, end_date)
select v.slug, p.id, c.id, v.title, v.story, v.goal, 'live', now() + v.days * interval '1 day'
from (values
  ('help-maya-nursing-degree','education','Help Maya complete her nursing degree',
   'Maya is in her final year of nursing. Her family lost its main income, and one semester fee is still unpaid. Your support keeps her dream alive.',10000,12),
  ('clean-water-wells','community','Clean water wells for 3 villages',
   'Three villages share one hand pump that runs dry every summer. We are drilling two deep wells so 900 people get clean water all year.',30000,21),
  ('heart-surgery-noah','health','Heart surgery support for little Noah',
   'Noah is four years old and needs heart surgery next month. His parents covered part of the bill; this campaign covers the rest.',20000,6)
) as v(slug, cat, title, story, goal, days)
join public.categories c on c.slug = v.cat
join public.profiles p on p.id = (select id from auth.users where email = 'YOUR-ADMIN-EMAIL')
on conflict (slug) do nothing;
*/

-- ---------- First admin (seed manually, once) ----------
-- 1. Supabase Dashboard -> Authentication -> Users -> Add user
--    (your email + a strong password you type yourself).
-- 2. Then run, with your email:
--    update public.profiles set role = 'admin', is_verified = true, verified_at = now()
--    where id = (select id from auth.users where email = 'YOUR-ADMIN-EMAIL');
-- After that, admins promote/deactivate/verify others from the
-- Admin Users page (/admin/users).
-- Cron expiry (Week 4): Vercel Cron calls /api/cron/expire daily
-- (vercel.json). Set CRON_SECRET + SUPABASE_SERVICE_ROLE_KEY in Vercel
-- env vars so the job can persist Live/Funded -> Closed here; without
-- the service-role key, expiry stays lazy (correct on every read).

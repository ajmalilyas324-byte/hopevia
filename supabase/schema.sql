-- Hopevia database schema (Supabase / PostgreSQL)
-- Run this once in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Design: research report Sections 4, 6.1, 8, 10.
-- Roles: only 'user' and 'admin'. "Creator" = campaign owner, not a role.
-- Currency: USD only in the demo (currency field kept for future).
-- Totals are DERIVED from contributions, never stored on campaigns.

create extension if not exists pgcrypto;

-- ---------- Tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 80),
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
  title text not null check (char_length(title) between 5 and 120),
  story text not null check (char_length(story) >= 40),
  image_url text check (image_url is null or image_url ~ '^https?://\S+$'),
  goal_amount numeric(12, 2) not null check (goal_amount >= 10),
  currency text not null default 'USD' check (currency = 'USD'),
  -- 'pending' means Pending Review. Drafts are hard-deleted: no 'deleted' status.
  status text not null default 'draft'
    check (status in ('draft','pending','live','funded','closed','rejected','archived')),
  rejection_reason text,
  end_date timestamptz not null,
  -- NOTE: "end date in the future" is server-side validation at submission
  -- time only, deliberately NOT a permanent check, so closing a campaign
  -- after its end date has passed is never blocked.
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contributions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  supporter_name text not null default 'Supporter'
    check (char_length(supporter_name) <= 80),
  amount numeric(12, 2) not null check (amount > 0),
  message text check (message is null or char_length(message) <= 280),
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
  -- double-record (Loop 03).
  idempotency_key text,
  created_at timestamptz not null default now()
);

create table if not exists public.campaign_updates (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 120),
  body text not null check (char_length(body) between 10 and 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz -- set when the owner edits an update (Week 3)
);
-- For projects created from the Week 2 schema:
alter table public.campaign_updates add column if not exists updated_at timestamptz;
-- Week 4 length checks for projects created from an earlier schema:
do $$ begin
  alter table public.profiles
    add constraint profiles_name_len check (char_length(name) <= 80);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.contributions
    add constraint contributions_message_len
    check (message is null or char_length(message) <= 280);
exception when duplicate_object then null; end $$;

-- Loop fixes (19 Dec 2026) for projects created from an earlier schema:
alter table public.contributions add column if not exists provider text not null default 'demo';
alter table public.contributions add column if not exists idempotency_key text;
do $$ begin
  alter table public.campaigns
    add constraint campaigns_image_url_http
    check (image_url is null or image_url ~ '^https?://\S+$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.campaigns
    add constraint campaigns_goal_min check (goal_amount >= 10);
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
create index if not exists contributions_campaign_idx on public.contributions (campaign_id, status);
create index if not exists notifications_user_idx on public.notifications (user_id, is_read);
create index if not exists contributions_user_idx on public.contributions (user_id, created_at desc);
create index if not exists updates_campaign_idx on public.campaign_updates (campaign_id, created_at desc);
create unique index if not exists contributions_idempotency_idx
  on public.contributions (user_id, idempotency_key)
  where idempotency_key is not null;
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

-- ---------- Auto-create a profile on signup ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'name', ''), 80))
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
create policy "profiles public read" on public.profiles for select using (true);
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update
  using (auth.uid() = id) with check (auth.uid() = id);
create policy "profiles admin all" on public.profiles for all
  using (public.is_admin()) with check (public.is_admin());

-- Categories: public read, admin writes.
create policy "categories public read" on public.categories for select using (true);
create policy "categories admin write" on public.categories for all
  using (public.is_admin()) with check (public.is_admin());

-- Campaigns: public sees live/funded/closed; owner sees + manages own
-- (incl. drafts); admin full. Archived = hidden from public, no contributions.
create policy "campaigns public read" on public.campaigns for select
  using (status in ('live','funded','closed') or creator_id = auth.uid() or public.is_admin());
create policy "campaigns owner insert" on public.campaigns for insert
  with check (creator_id = auth.uid() and status in ('draft','pending'));
create policy "campaigns owner update" on public.campaigns for update
  using (creator_id = auth.uid()) with check (creator_id = auth.uid());
create policy "campaigns owner delete draft" on public.campaigns for delete
  using (creator_id = auth.uid() and status = 'draft');
create policy "campaigns admin all" on public.campaigns for all
  using (public.is_admin()) with check (public.is_admin());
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

create or replace function public.guard_campaign_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  raised numeric;
begin
  if auth.uid() is null or public.is_admin() then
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
  if new.creator_id is distinct from old.creator_id
     or new.slug is distinct from old.slug
     or new.currency is distinct from old.currency
     or new.created_at is distinct from old.created_at then
    raise exception 'Creator, slug and currency cannot be changed.';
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
  if old.status in ('live', 'funded', 'closed') then
    if new.status not in (old.status, 'archived') then
      raise exception 'A % campaign can only be edited or archived by its owner.', old.status;
    end if;
    if new.goal_amount is distinct from old.goal_amount
       or new.end_date is distinct from old.end_date
       or new.category_id is distinct from old.category_id
       or new.rejection_reason is distinct from old.rejection_reason then
      raise exception 'Goal amount, end date and category are locked after admin approval.';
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
-- (image_url http(s) and goal >= $10 are table checks above.)
create or replace function public.guard_campaign_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.rejection_reason := null;
    new.created_at := now();
    new.updated_at := now();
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
  where contributions.status = 'completed';
grant select on public.public_contributions to anon, authenticated;
-- Live fix 19 Dec 2026: new Supabase projects default views to
-- security_invoker, which made public totals read $0 (RLS hid the rows).
-- The view must run as owner so masked public totals/supporters work
-- while the contributions table itself stays private.
alter view public.public_contributions set (security_invoker = false);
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
create policy "updates owner insert" on public.campaign_updates for insert
  with check (exists (select 1 from public.campaigns c
                      where c.id = campaign_id and c.creator_id = auth.uid()));
-- Owner deletes own updates; admin may also delete (moderation) but
-- never edit — editing would put words in the creator's mouth.
create policy "updates owner delete" on public.campaign_updates for delete
  using (public.is_admin()
         or exists (select 1 from public.campaigns c
                    where c.id = campaign_id and c.creator_id = auth.uid()));
create policy "updates owner update" on public.campaign_updates for update
  using (exists (select 1 from public.campaigns c
                 where c.id = campaign_id and c.creator_id = auth.uid()))
  with check (exists (select 1 from public.campaigns c
                      where c.id = campaign_id and c.creator_id = auth.uid()));

-- History: owner + admin read; writes happen via server/admin actions.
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
                               and k.status = 'completed'))))
  );

-- Notifications: each user reads/updates only their own.
create policy "notifications own read" on public.notifications for select
  using (user_id = auth.uid());
create policy "notifications own update" on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "notifications admin insert" on public.notifications for insert
  with check (public.is_admin());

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
--   campaign_approved    admin -> creator, campaign live/funded/closed
--   campaign_rejected    admin -> creator, campaign rejected
--   campaign_archived    admin -> creator, campaign archived
--   campaign_closed      admin -> creator, campaign closed (policy close;
--                        expiry close notifies via service-role insert)
--   contribution_received contributor -> creator (completed contribution)
--   goal_reached         contributor or creator -> creator, goal met
--   contribution_recorded supporter -> themselves (completed contribution)
--   account_reactivated / role_changed / creator_verified /
--   creator_unverified   admin -> that user, no campaign attached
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

  if p_type in ('account_reactivated', 'role_changed',
                'creator_verified', 'creator_unverified') then
    allowed := public.is_admin() and p_campaign_id is null;
  elsif p_campaign_id is not null then
    select * into camp from public.campaigns where id = p_campaign_id;
    if found then
      if p_type = 'campaign_submitted' then
        allowed := camp.creator_id = auth.uid()
          and camp.status = 'pending'
          and exists (select 1 from public.profiles
                      where id = p_user_id and role = 'admin' and is_active);
      elsif p_type = 'campaign_approved' then
        allowed := public.is_admin() and p_user_id = camp.creator_id
          and camp.status in ('live', 'funded', 'closed');
      elsif p_type = 'campaign_rejected' then
        allowed := public.is_admin() and p_user_id = camp.creator_id
          and camp.status = 'rejected';
      elsif p_type = 'campaign_archived' then
        allowed := public.is_admin() and p_user_id = camp.creator_id
          and camp.status = 'archived';
      elsif p_type = 'campaign_closed' then
        allowed := public.is_admin() and p_user_id = camp.creator_id
          and camp.status = 'closed';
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
      end if;
    end if;
  end if;

  if not allowed then
    raise exception 'notification not allowed';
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
    check (char_length(site_name) between 1 and 40),
  tagline text not null default 'Small help. Big change.'
    check (char_length(tagline) <= 80),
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

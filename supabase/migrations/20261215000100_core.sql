-- =============================================================================
-- 0100 core: locations, hours, staff, authorization helpers, audit, rate limits
-- =============================================================================
-- Conventions
--   * money is integer cents, rates are basis points (825 = 8.25%)
--   * every business row carries location_id (single restaurant today,
--     multi-location ready)
--   * RLS is enabled on every table; nothing is readable unless a policy says so
--   * helper functions live in the private `app` schema (not exposed by the API)
-- =============================================================================

create extension if not exists citext with schema extensions;
create extension if not exists btree_gist with schema extensions;

create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ---------------------------------------------------------------------------
create or replace function app.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.staff_role as enum ('owner', 'manager', 'chef', 'waiter', 'cashier');

-- ---------------------------------------------------------------------------
-- Locations (the restaurant itself; one row today)
-- ---------------------------------------------------------------------------
create table public.locations (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (char_length(name) between 1 and 120),
  slug               text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  phone              text check (phone ~ '^\+1[2-9][0-9]{9}$'),          -- E.164, US
  email              extensions.citext,
  address_line1      text,
  address_line2      text,
  city               text,
  region             text check (region ~ '^[A-Z]{2}$'),               -- US state code
  postal_code        text check (postal_code ~ '^[0-9]{5}(-[0-9]{4})?$'),
  country            text not null default 'US',
  latitude           numeric(9, 6),
  longitude          numeric(9, 6),
  timezone           text not null default 'America/Chicago',
  currency           char(3) not null default 'USD',
  tax_rate_bps       integer not null default 0 check (tax_rate_bps between 0 and 2500),
  service_charge_bps integer not null default 0 check (service_charge_bps between 0 and 3000),
  -- turn times, slot interval, late-order threshold, etc. (validated in app code)
  settings           jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create trigger locations_updated_at before update on public.locations
  for each row execute function app.set_updated_at();

-- Regular weekly hours. Several rows per weekday allow split shifts
-- (lunch + dinner). closes_at <= opens_at means "closes after midnight".
create table public.opening_hours (
  id          uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id) on delete cascade,
  weekday     smallint not null check (weekday between 0 and 6),          -- 0 = Sunday
  opens_at    time not null,
  closes_at   time not null,
  check (opens_at <> closes_at)
);
create index opening_hours_location_idx on public.opening_hours (location_id, weekday);

-- Holidays / private events: closed all day.
create table public.closures (
  id          uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id) on delete cascade,
  closed_on   date not null,
  reason      text check (char_length(reason) <= 200),
  unique (location_id, closed_on)
);

-- ---------------------------------------------------------------------------
-- Staff. One profile per auth user; staff are invite-only (no public sign-up).
-- ---------------------------------------------------------------------------
create table public.staff_profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  location_id  uuid not null references public.locations (id) on delete cascade,
  role         public.staff_role not null,
  display_name text not null check (char_length(display_name) between 1 and 80),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index staff_profiles_location_idx on public.staff_profiles (location_id);
create trigger staff_profiles_updated_at before update on public.staff_profiles
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Authorization helpers
--
-- app.can(location, roles...) is the single permission check used by every
-- policy. It reads the *live* staff_profiles row (not a JWT claim), so a
-- deactivated or demoted staff member loses access immediately.
-- Owners and managers must also have completed MFA (JWT aal = 'aal2').
-- SECURITY DEFINER lets it read staff_profiles without recursing into RLS.
-- ---------------------------------------------------------------------------
create or replace function app.can(p_location uuid, variadic p_roles public.staff_role[])
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select sp.role = any (p_roles)
       and (sp.role not in ('owner', 'manager')
            or coalesce(auth.jwt() ->> 'aal', '') = 'aal2')
      from public.staff_profiles sp
     where sp.user_id = auth.uid()
       and sp.location_id = p_location
       and sp.is_active
  ), false)
$$;

-- Any active staff member at the location (any role, MFA rule still applies).
create or replace function app.is_staff(p_location uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can(p_location, 'owner', 'manager', 'chef', 'waiter', 'cashier')
$$;

revoke all on function app.can(uuid, public.staff_role[]) from public;
revoke all on function app.is_staff(uuid) from public;
grant execute on function app.can(uuid, public.staff_role[]) to anon, authenticated, service_role;
grant execute on function app.is_staff(uuid) to anon, authenticated, service_role;

-- Current user's own profile (used by the admin shell). Returns nothing for
-- non-staff. Does NOT apply the MFA rule, so the UI can route an owner
-- without MFA to the enrollment screen.
create or replace function public.current_staff()
returns table (user_id uuid, location_id uuid, role public.staff_role, display_name text, is_active boolean)
language sql stable security definer set search_path = '' as $$
  select sp.user_id, sp.location_id, sp.role, sp.display_name, sp.is_active
    from public.staff_profiles sp
   where sp.user_id = auth.uid()
$$;
revoke all on function public.current_staff() from public, anon;
grant execute on function public.current_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- Audit log (append-only, written by trigger, readable by owner/manager)
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  location_id uuid,
  actor_id    uuid,
  table_name  text not null,
  operation   text not null,
  row_id      text,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index audit_log_location_idx on public.audit_log (location_id, created_at desc);

create or replace function app.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.audit_log (location_id, actor_id, table_name, operation, row_id, old_data, new_data)
  values (
    nullif(v_row ->> 'location_id', '')::uuid,
    auth.uid(),
    tg_table_name,
    tg_op,
    coalesce(v_row ->> 'id', v_row ->> 'user_id'),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create trigger staff_profiles_audit after insert or update or delete on public.staff_profiles
  for each row execute function app.audit();
create trigger locations_audit after update on public.locations
  for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Rate limiting (fixed window, Postgres-backed: no extra paid service).
-- Called only from the server with the service-role key.
-- ---------------------------------------------------------------------------
create table app.rate_limits (
  key          text not null,
  window_start timestamptz not null,
  hits         integer not null default 0,
  primary key (key, window_start)
);

create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean           -- true = allowed, false = over the limit
language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits   integer;
begin
  insert into app.rate_limits as rl (key, window_start, hits)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set hits = rl.hits + 1
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

create or replace function public.rate_limit_cleanup()
returns void
language sql security definer set search_path = '' as $$
  delete from app.rate_limits where window_start < now() - interval '1 day'
$$;
revoke all on function public.rate_limit_cleanup() from public, anon, authenticated;
grant execute on function public.rate_limit_cleanup() to service_role;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.locations      enable row level security;
alter table public.opening_hours  enable row level security;
alter table public.closures       enable row level security;
alter table public.staff_profiles enable row level security;
alter table public.audit_log      enable row level security;

-- Restaurant info, hours and closures are public (they appear on the website).
create policy locations_public_read on public.locations for select using (true);
create policy locations_owner_write on public.locations for update
  using (app.can(id, 'owner')) with check (app.can(id, 'owner'));

create policy hours_public_read on public.opening_hours for select using (true);
create policy hours_manage on public.opening_hours for all
  using (app.can(location_id, 'owner', 'manager'))
  with check (app.can(location_id, 'owner', 'manager'));

create policy closures_public_read on public.closures for select using (true);
create policy closures_manage on public.closures for all
  using (app.can(location_id, 'owner', 'manager'))
  with check (app.can(location_id, 'owner', 'manager'));

-- Staff: everyone sees their own row; owner/manager see the team;
-- only the owner changes roles or deactivates people.
create policy staff_self_read on public.staff_profiles for select
  using (user_id = auth.uid() or app.can(location_id, 'owner', 'manager'));
create policy staff_owner_insert on public.staff_profiles for insert
  with check (app.can(location_id, 'owner'));
create policy staff_owner_update on public.staff_profiles for update
  using (app.can(location_id, 'owner')) with check (app.can(location_id, 'owner'));
create policy staff_owner_delete on public.staff_profiles for delete
  using (app.can(location_id, 'owner') and user_id <> auth.uid());

create policy audit_read on public.audit_log for select
  using (app.can(location_id, 'owner', 'manager'));

-- Table privileges (RLS still decides which rows).
grant select on public.locations, public.opening_hours, public.closures to anon, authenticated;
grant update on public.locations to authenticated;
grant insert, update, delete on public.opening_hours, public.closures to authenticated;
grant select, insert, update, delete on public.staff_profiles to authenticated;
grant select on public.audit_log to authenticated;
grant all on all tables in schema public to service_role;

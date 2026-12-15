-- Phase 4: tables, floor plan and reservations.
--
-- Double booking is impossible by construction: reservation_tables carries an
-- EXCLUDE constraint, so Postgres itself refuses two active bookings whose
-- times overlap on one table, whatever the app does and however many
-- requests arrive at once. The functions below add friendly errors and pick
-- the table; the constraint is the guarantee.

create type public.table_status as enum ('available', 'occupied', 'needs_cleaning');
create type public.reservation_status as enum ('pending', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show');
create type public.reservation_source as enum ('web', 'phone', 'walk_in');

-- ------------------------------------------------------------------ tables
-- Position and size are cells on a 24 x 16 grid. "Reserved" is not stored:
-- it is derived from the next booking, so it can never go stale.
create table public.dining_tables (
  id                uuid primary key default gen_random_uuid(),
  location_id       uuid not null references public.locations (id) on delete cascade,
  label             text not null check (char_length(label) between 1 and 12),
  area              text not null default 'Main room' check (char_length(area) between 1 and 40),
  seats_min         smallint not null default 1 check (seats_min between 1 and 40),
  seats_max         smallint not null check (seats_max between 1 and 40),
  shape             text not null default 'square' check (shape in ('square', 'round')),
  x                 smallint not null default 0 check (x >= 0),
  y                 smallint not null default 0 check (y >= 0),
  w                 smallint not null default 3 check (w between 2 and 12),
  h                 smallint not null default 3 check (h between 2 and 12),
  is_bookable       boolean not null default true,  -- offered online / auto-assigned
  is_active         boolean not null default true,  -- false = removed, kept for history
  status            public.table_status not null default 'available',
  status_changed_at timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (seats_min <= seats_max),
  check (x + w <= 24 and y + h <= 16)
);
create unique index dining_tables_label_key on public.dining_tables (location_id, lower(label)) where is_active;
create trigger dining_tables_updated_at before update on public.dining_tables
  for each row execute function app.set_updated_at();

-- ------------------------------------------------------------ reservations
create table public.reservations (
  id                uuid primary key default gen_random_uuid(),
  location_id       uuid not null references public.locations (id) on delete cascade,
  customer_id       uuid references public.customers (id) on delete set null,
  party_size        smallint not null check (party_size between 1 and 60),
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  status            public.reservation_status not null,
  source            public.reservation_source not null,
  guest_name        text not null check (char_length(guest_name) between 1 and 100),
  guest_email       extensions.citext check (char_length(guest_email) <= 254),
  guest_phone       text check (guest_phone ~ '^\+1[2-9][0-9]{9}$'),
  notes             text check (char_length(notes) <= 500),        -- from the guest
  staff_notes       text check (char_length(staff_notes) <= 500),  -- never shown to the guest
  -- SHA-256 of the guest's manage link token.
  manage_token_hash bytea unique check (octet_length(manage_token_hash) = 32),
  reminder_sent_at  timestamptz,
  seated_at         timestamptz,
  completed_at      timestamptz,
  cancelled_at      timestamptz,
  cancel_reason     text check (char_length(cancel_reason) <= 200),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '8 hours')
);
create index reservations_location_starts_idx on public.reservations (location_id, starts_at);
create trigger reservations_updated_at before update on public.reservations
  for each row execute function app.set_updated_at();
create trigger reservations_audit after insert or update on public.reservations
  for each row execute function app.audit();

create table public.reservation_tables (
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  table_id       uuid not null references public.dining_tables (id) on delete restrict,
  during         tstzrange not null,
  is_active      boolean not null default true, -- false once completed / cancelled / no-show
  primary key (reservation_id, table_id),
  constraint reservation_tables_no_overlap
    exclude using gist (table_id with =, during with &&) where (is_active)
);

-- --------------------------------------------------------------------- RLS
alter table public.dining_tables enable row level security;
alter table public.reservations enable row level security;
alter table public.reservation_tables enable row level security;

-- Front of house and managers. Chefs don't need guest contact details.
create or replace function app.is_front(p_location uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can(p_location, 'owner', 'manager', 'waiter', 'cashier')
$$;
revoke all on function app.is_front(uuid) from public;
grant execute on function app.is_front(uuid) to authenticated, service_role;

create policy dining_tables_staff_read on public.dining_tables for select to authenticated
  using (app.is_staff(location_id));
create policy reservations_front_read on public.reservations for select to authenticated
  using (app.is_front(location_id));
create policy reservation_tables_front_read on public.reservation_tables for select to authenticated
  using (exists (select 1 from public.reservations r where r.id = reservation_id)); -- applies the policy above

revoke all on public.dining_tables, public.reservations, public.reservation_tables from anon, authenticated;
grant select on public.dining_tables, public.reservations, public.reservation_tables to authenticated;
grant all on public.dining_tables, public.reservations, public.reservation_tables to service_role;

-- ------------------------------------------------------------ live updates
-- The floor has its own private channel, so bookings don't wake the kitchen.
create or replace function app.can_join_ops(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_topic ~ '^(ops|floor):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
              then app.is_staff(split_part(p_topic, ':', 2)::uuid) else false end
$$;

create or replace function app.floor_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.broadcast('floor:' || new.location_id, tg_table_name, '{}'::jsonb, true);
  return null;
end;
$$;
create trigger reservations_broadcast after insert or update on public.reservations
  for each row execute function app.floor_broadcast();
create trigger dining_tables_broadcast after insert or update on public.dining_tables
  for each row execute function app.floor_broadcast();

-- ----------------------------------------------------------------- helpers
-- settings.turnTimes = {"2": 90, "4": 105, "6": 120}: minutes by party size
-- (the smallest key that fits, else the largest). Mirrored in availability.ts.
create or replace function app.turn_minutes(p_location uuid, p_party integer) returns integer
language sql stable security definer set search_path = '' as $$
  with t as (
    select k.key::integer as size, (k.value #>> '{}')::integer as mins
      from public.locations l, jsonb_each(coalesce(l.settings -> 'turnTimes', '{}'::jsonb)) k
     where l.id = p_location and k.key ~ '^\d{1,2}$'
       and jsonb_typeof(k.value) = 'number'
  )
  select greatest(30, least(480, coalesce(
    (select mins from t where size >= p_party order by size limit 1),
    (select mins from t order by size desc limit 1), 90)))
$$;

-- One booking at a time per restaurant. Short transactions, so this costs
-- nothing in practice and makes "find a free table, then take it" race-free.
create or replace function app.lock_bookings(p_location uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('bookings:' || p_location, 0))
$$;

-- Smallest free bookable table that fits the party. VOLATILE on purpose: a
-- stable function would not see bookings committed while we waited for the lock.
create or replace function app.pick_table(p_location uuid, p_party integer, p_during tstzrange, p_ignore uuid)
returns uuid
language sql volatile security definer set search_path = '' as $$
  select t.id from public.dining_tables t
   where t.location_id = p_location and t.is_active and t.is_bookable
     and p_party between t.seats_min and t.seats_max
     and not exists (select 1 from public.reservation_tables rt
                      where rt.table_id = t.id and rt.is_active and rt.during && p_during
                        and rt.reservation_id is distinct from p_ignore)
   order by t.seats_max, t.seats_min desc, char_length(t.label), lower(t.label)
   limit 1
$$;

-- Put a reservation on tables, replacing what it had. p_tables null = choose.
create or replace function app.assign_tables(p_reservation uuid, p_tables uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations;
  v_during tstzrange;
  v_tables uuid[] := p_tables;
  v_pick uuid;
begin
  select * into r from public.reservations where id = p_reservation;
  v_during := tstzrange(r.starts_at, r.ends_at, '[)');

  if v_tables is null or cardinality(v_tables) = 0 then
    -- Keep the current table when it still works; otherwise find another.
    select array_agg(rt.table_id) into v_tables
      from public.reservation_tables rt join public.dining_tables t on t.id = rt.table_id
     where rt.reservation_id = r.id and t.is_active
    having sum(t.seats_max) >= r.party_size and min(t.seats_min) <= r.party_size
       and not exists (select 1 from public.reservation_tables o, public.reservation_tables mine
                        where mine.reservation_id = r.id and o.table_id = mine.table_id
                          and o.reservation_id <> r.id and o.is_active and o.during && v_during);
    if v_tables is null then
      v_pick := app.pick_table(r.location_id, r.party_size, v_during, r.id);
      if v_pick is null then
        raise exception 'no table free' using errcode = 'P0001', detail = 'no_table';
      end if;
      v_tables := array[v_pick];
    end if;
  elsif (select count(*) from public.dining_tables t
          where t.id = any (v_tables) and t.location_id = r.location_id and t.is_active)
        <> (select count(distinct u) from unnest(v_tables) u) then
    raise exception 'unknown table' using errcode = 'P0001', detail = 'bad_table';
  end if;

  delete from public.reservation_tables where reservation_id = r.id;
  insert into public.reservation_tables (reservation_id, table_id, during)
  select r.id, u, v_during from (select distinct unnest(v_tables) u) s;
exception when exclusion_violation then
  raise exception 'table already booked' using errcode = 'P0001', detail = 'table_taken';
end;
$$;

-- Insert or update the reservation row from JSON, then place it on tables.
create or replace function app.write_reservation(p_location uuid, p_id uuid, p_data jsonb, p_tables uuid[], p_insert boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_party    integer := (p_data ->> 'party_size')::integer;
  v_start    timestamptz := (p_data ->> 'starts_at')::timestamptz;
  v_end      timestamptz;
  v_email    text := nullif(btrim(p_data ->> 'guest_email'), '');
  v_phone    text := nullif(p_data ->> 'guest_phone', '');
  v_customer uuid;
begin
  v_end := v_start + make_interval(mins => coalesce((p_data ->> 'duration_minutes')::integer,
                                                    app.turn_minutes(p_location, v_party)));
  if v_email is not null then
    insert into public.customers as c (location_id, name, email, phone)
    values (p_location, p_data ->> 'guest_name', v_email, v_phone)
    on conflict (location_id, email) do update
       set name = excluded.name, phone = coalesce(excluded.phone, c.phone)
    returning c.id into v_customer;
  end if;

  if p_insert then
    insert into public.reservations (id, location_id, customer_id, party_size, starts_at, ends_at, status, source,
                                     guest_name, guest_email, guest_phone, notes, staff_notes)
    values (p_id, p_location, v_customer, v_party, v_start, v_end,
            (p_data ->> 'status')::public.reservation_status, (p_data ->> 'source')::public.reservation_source,
            p_data ->> 'guest_name', v_email, v_phone,
            nullif(p_data ->> 'notes', ''), nullif(p_data ->> 'staff_notes', ''));
  else
    update public.reservations
       set party_size = v_party, starts_at = v_start, ends_at = v_end, customer_id = coalesce(v_customer, customer_id),
           guest_name = p_data ->> 'guest_name', guest_email = v_email, guest_phone = v_phone,
           notes = nullif(p_data ->> 'notes', ''),
           staff_notes = nullif(p_data ->> 'staff_notes', ''),
           status = coalesce((p_data ->> 'status')::public.reservation_status, status),
           reminder_sent_at = case when starts_at = v_start then reminder_sent_at end
     where id = p_id;
  end if;
  perform app.assign_tables(p_id, p_tables);
end;
$$;

-- Pacing: at most N guests may arrive in the same slot (0 = no limit).
create or replace function app.check_pacing(p_location uuid, p_start timestamptz, p_party integer, p_max integer, p_ignore uuid)
returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_max > 0 and p_party + coalesce((
       select sum(party_size) from public.reservations
        where location_id = p_location and starts_at = p_start and id is distinct from p_ignore
          and status in ('pending', 'confirmed', 'seated')), 0) > p_max then
    raise exception 'slot full' using errcode = 'P0001', detail = 'slot_full';
  end if;
end;
$$;

revoke all on function app.floor_broadcast(), app.turn_minutes(uuid, integer), app.lock_bookings(uuid),
  app.pick_table(uuid, integer, tstzrange, uuid), app.assign_tables(uuid, uuid[]),
  app.write_reservation(uuid, uuid, jsonb, uuid[], boolean),
  app.check_pacing(uuid, timestamptz, integer, integer, uuid) from public;

-- --------------------------------------------------------- guest functions
-- Called by the server only (service_role), after it has checked opening
-- hours, lead time and rate limits.
create or replace function public.book_reservation(p_location uuid, p_id uuid, p_data jsonb, p_token_hash bytea, p_max_covers integer)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.lock_bookings(p_location);
  perform app.check_pacing(p_location, (p_data ->> 'starts_at')::timestamptz, (p_data ->> 'party_size')::integer, p_max_covers, null);
  perform app.write_reservation(p_location, p_id, p_data || '{"source": "web"}'::jsonb, null, true);
  update public.reservations set manage_token_hash = p_token_hash where id = p_id;
end;
$$;

-- Guests may move a booking that hasn't started. The new time can need
-- approval again (p_status), and may land on a different table.
create or replace function public.guest_change_reservation(p_token text, p_party integer, p_starts timestamptz, p_notes text,
                                                           p_status public.reservation_status, p_max_covers integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations;
begin
  select * into r from public.reservations where manage_token_hash = sha256(convert_to(p_token, 'UTF8'));
  if r.id is null then raise exception 'not found' using errcode = 'P0001', detail = 'not_found'; end if;
  perform app.lock_bookings(r.location_id);
  select * into r from public.reservations where id = r.id for update;
  if r.status not in ('pending', 'confirmed') or r.starts_at <= now() then
    raise exception 'closed' using errcode = 'P0001', detail = 'closed';
  end if;
  perform app.check_pacing(r.location_id, p_starts, p_party, p_max_covers, r.id);
  perform app.write_reservation(r.location_id, r.id, jsonb_build_object(
    'party_size', p_party, 'starts_at', p_starts, 'guest_name', r.guest_name, 'guest_email', r.guest_email,
    'guest_phone', r.guest_phone, 'notes', p_notes, 'staff_notes', r.staff_notes, 'status', p_status,
    -- A changed note keeps the length staff chose; a new time or party gets the standard one.
    'duration_minutes', case when p_party = r.party_size and p_starts = r.starts_at
                             then (extract(epoch from r.ends_at - r.starts_at) / 60)::integer end), null, false);
  return r.id;
end;
$$;

create or replace function public.guest_cancel_reservation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations;
begin
  select * into r from public.reservations where manage_token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
  if r.id is null then raise exception 'not found' using errcode = 'P0001', detail = 'not_found'; end if;
  if r.status = 'cancelled' then return null; end if; -- already done: no second email
  if r.status not in ('pending', 'confirmed') then
    raise exception 'closed' using errcode = 'P0001', detail = 'closed';
  end if;
  update public.reservation_tables set is_active = false where reservation_id = r.id;
  update public.reservations set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Cancelled by guest' where id = r.id;
  return r.id;
end;
$$;

-- What the guest sees behind the manage link. No staff notes, no table number.
create or replace function public.get_reservation(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'status', r.status, 'party_size', r.party_size, 'starts_at', r.starts_at,
    'guest_name', r.guest_name, 'notes', r.notes)
    from public.reservations r
   where r.manage_token_hash = sha256(convert_to(p_token, 'UTF8'))
$$;

-- Raw material for the availability engine: which tables exist, when each is
-- taken and how many guests arrive per slot. No guest data.
create or replace function public.get_booking_load(p_location uuid, p_from timestamptz, p_to timestamptz, p_ignore uuid default null)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tables', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'min', t.seats_min, 'max', t.seats_max))
                          from public.dining_tables t
                         where t.location_id = p_location and t.is_active and t.is_bookable), '[]'::jsonb),
    'busy', coalesce((select jsonb_agg(jsonb_build_object('table', rt.table_id, 'from', lower(rt.during), 'to', upper(rt.during)))
                        from public.reservation_tables rt join public.reservations r on r.id = rt.reservation_id
                       where r.location_id = p_location and rt.is_active and r.id is distinct from p_ignore
                         and rt.during && tstzrange(p_from, p_to)), '[]'::jsonb),
    'arrivals', coalesce((select jsonb_agg(jsonb_build_object('at', a.starts_at, 'covers', a.covers))
                            from (select starts_at, sum(party_size) covers from public.reservations
                                   where location_id = p_location and status in ('pending', 'confirmed', 'seated')
                                     and id is distinct from p_ignore and starts_at >= p_from and starts_at < p_to
                                   group by starts_at) a), '[]'::jsonb))
$$;

-- --------------------------------------------------------- staff functions
-- Create (p_id null) or edit. Staff may book outside the online rules (short
-- notice, any table, several tables) but never on top of another booking.
create or replace function public.staff_save_reservation(p_location uuid, p_id uuid, p_data jsonb, p_tables uuid[])
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_status public.reservation_status;
begin
  if not app.is_front(p_location) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform app.lock_bookings(p_location);
  if p_id is null then
    perform app.write_reservation(p_location, v_id, p_data || '{"source": "phone", "status": "confirmed"}'::jsonb, p_tables, true);
    return v_id;
  end if;
  select status into v_status from public.reservations where id = p_id and location_id = p_location for update;
  if v_status is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_status not in ('pending', 'confirmed') then
    raise exception 'closed' using errcode = 'P0001', detail = 'closed';
  end if;
  perform app.write_reservation(p_location, p_id, p_data - 'status' - 'source', p_tables, false);
  return p_id;
end;
$$;

--   pending -> confirmed | cancelled
--   confirmed -> seated | cancelled | no_show
--   seated -> completed | confirmed (seated by mistake)
--   no_show -> confirmed (they turned up late)
create or replace function public.set_reservation_status(p_id uuid, p_to public.reservation_status, p_reason text default null)
returns public.reservation_status
language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations;
  v_tables uuid[];
begin
  select * into r from public.reservations where id = p_id;
  if r.id is null or not app.is_front(r.location_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform app.lock_bookings(r.location_id);
  select * into r from public.reservations where id = p_id for update;
  if r.status = p_to then return p_to; end if; -- someone else was faster

  if not ((r.status = 'pending' and p_to in ('confirmed', 'cancelled'))
       or (r.status = 'confirmed' and p_to in ('seated', 'cancelled', 'no_show'))
       or (r.status = 'seated' and p_to in ('completed', 'confirmed'))
       or (r.status = 'no_show' and p_to = 'confirmed')) then
    raise exception 'illegal transition % -> %', r.status, p_to using errcode = 'P0001', detail = 'illegal_transition';
  end if;

  select array_agg(table_id) into v_tables from public.reservation_tables where reservation_id = r.id;

  if p_to = 'seated' then
    if exists (select 1 from public.dining_tables where id = any (v_tables) and status = 'occupied') then
      raise exception 'table occupied' using errcode = 'P0001', detail = 'table_occupied';
    end if;
    update public.dining_tables set status = 'occupied', status_changed_at = now() where id = any (v_tables);
  elsif r.status = 'seated' then
    update public.dining_tables
       set status = case when p_to = 'completed' then 'needs_cleaning' else 'available' end::public.table_status,
           status_changed_at = now()
     where id = any (v_tables);
  end if;

  begin
    update public.reservation_tables set is_active = p_to in ('pending', 'confirmed', 'seated')
     where reservation_id = r.id and is_active is distinct from (p_to in ('pending', 'confirmed', 'seated'));
  exception when exclusion_violation then
    raise exception 'table already booked' using errcode = 'P0001', detail = 'table_taken';
  end;

  update public.reservations
     set status = p_to,
         seated_at     = case when p_to = 'seated' then now() when p_to = 'confirmed' then null else seated_at end,
         completed_at  = case when p_to = 'completed' then now() end,
         cancelled_at  = case when p_to = 'cancelled' then now() end,
         cancel_reason = case when p_to = 'cancelled' then nullif(left(btrim(p_reason), 200), '') end
   where id = r.id;
  return p_to;
end;
$$;

create or replace function public.set_table_status(p_table uuid, p_status public.table_status) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.dining_tables;
begin
  select * into t from public.dining_tables where id = p_table and is_active for update;
  if t.id is null or not app.is_front(t.location_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status <> 'occupied' and exists (
       select 1 from public.reservation_tables rt join public.reservations r on r.id = rt.reservation_id
        where rt.table_id = t.id and r.status = 'seated') then
    raise exception 'guests are seated' using errcode = 'P0001', detail = 'guests_seated';
  end if;
  update public.dining_tables set status = p_status, status_changed_at = now() where id = t.id and status <> p_status;
end;
$$;

-- Save the whole floor plan at once. Tables missing from the list are
-- removed (kept as inactive rows so past reservations still make sense).
create or replace function public.save_floor_plan(p_location uuid, p_tables jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_keep uuid[];
  v_blocked text;
begin
  if not app.can(p_location, 'owner', 'manager') then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_tables) <> 'array' or jsonb_array_length(p_tables) > 150 then
    raise exception 'bad plan' using errcode = '23514';
  end if;
  perform app.lock_bookings(p_location);
  select coalesce(array_agg((e ->> 'id')::uuid), '{}') into v_keep from jsonb_array_elements(p_tables) e;

  select string_agg(distinct t.label, ', ') into v_blocked
    from public.dining_tables t
   where t.location_id = p_location and t.is_active and t.id <> all (v_keep)
     and (t.status = 'occupied' or exists (
           select 1 from public.reservation_tables rt where rt.table_id = t.id and rt.is_active and upper(rt.during) > now()));
  if v_blocked is not null then
    raise exception '%', v_blocked using errcode = 'P0001', detail = 'table_in_use';
  end if;

  update public.dining_tables set is_active = false
   where location_id = p_location and is_active and id <> all (v_keep);
  -- Two steps so that swapping two labels doesn't trip the unique index.
  update public.dining_tables set label = '~' || right(id::text, 11)
   where location_id = p_location and is_active and id = any (v_keep);

  insert into public.dining_tables as d (id, location_id, label, area, seats_min, seats_max, shape, x, y, w, h, is_bookable)
  select (e ->> 'id')::uuid, p_location, btrim(e ->> 'label'), btrim(e ->> 'area'), (e ->> 'seats_min')::smallint,
         (e ->> 'seats_max')::smallint, e ->> 'shape', (e ->> 'x')::smallint, (e ->> 'y')::smallint,
         (e ->> 'w')::smallint, (e ->> 'h')::smallint, (e ->> 'is_bookable')::boolean
    from jsonb_array_elements(p_tables) e
  on conflict (id) do update
     set label = excluded.label, area = excluded.area, seats_min = excluded.seats_min, seats_max = excluded.seats_max,
         shape = excluded.shape, x = excluded.x, y = excluded.y, w = excluded.w, h = excluded.h,
         is_bookable = excluded.is_bookable, is_active = true
   where d.location_id = p_location; -- never touch another restaurant's table
end;
$$;

-- Floor snapshot in one round trip; RLS applies (security invoker).
create or replace function public.get_floor(p_location uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'label', t.label, 'area', t.area, 'seats_min', t.seats_min, 'seats_max', t.seats_max, 'shape', t.shape,
           'x', t.x, 'y', t.y, 'w', t.w, 'h', t.h, 'is_bookable', t.is_bookable,
           'status', t.status, 'status_changed_at', t.status_changed_at,
           'bookings', (select coalesce(jsonb_agg(jsonb_build_object(
                                'id', r.id, 'status', r.status, 'guest_name', r.guest_name, 'party_size', r.party_size,
                                'starts_at', r.starts_at, 'ends_at', r.ends_at, 'seated_at', r.seated_at,
                                'notes', r.notes, 'staff_notes', r.staff_notes) order by r.starts_at), '[]'::jsonb)
                          from public.reservation_tables rt join public.reservations r on r.id = rt.reservation_id
                         where rt.table_id = t.id and rt.is_active
                           and (r.status = 'seated' or (upper(rt.during) > now() and lower(rt.during) < now() + interval '18 hours'))))
         order by t.area, char_length(t.label), t.label), '[]'::jsonb)
    from public.dining_tables t
   where t.location_id = p_location and t.is_active
$$;

-- -------------------------------------------------------------------- jobs
-- Claim due reminders: each is returned once, so a retry never emails twice.
-- Due = confirmed, for tomorrow (local date), booked over 12 hours ago, and
-- it is daytime at the restaurant.
create or replace function public.claim_reservation_reminders(p_limit integer default 50, p_now timestamptz default now())
returns setof uuid
language sql security definer set search_path = '' as $$
  update public.reservations set reminder_sent_at = p_now
   where id in (
     select r.id from public.reservations r join public.locations l on l.id = r.location_id
      where r.status = 'confirmed' and r.reminder_sent_at is null and r.guest_email is not null
        and r.created_at < p_now - interval '12 hours'
        and (r.starts_at at time zone l.timezone)::date = (p_now at time zone l.timezone)::date + 1
        and extract(hour from p_now at time zone l.timezone) between 9 and 20
      order by r.starts_at limit p_limit for update of r skip locked)
  returning id
$$;

-- Tidy up what nobody closed: no-shows, unanswered requests, forgotten tables.
create or replace function public.close_stale_reservations() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  with gone as (
    update public.reservations
       set status = case status when 'confirmed' then 'no_show' when 'pending' then 'cancelled' else 'completed' end::public.reservation_status,
           cancel_reason = case when status = 'pending' then 'Not confirmed in time' else cancel_reason end,
           cancelled_at = case when status = 'pending' then now() else cancelled_at end,
           completed_at = case when status = 'seated' then now() else completed_at end
     where (status in ('pending', 'confirmed') and ends_at < now())
        or (status = 'seated' and ends_at < now() - interval '6 hours')
    returning id, status
  ), freed as (
    update public.reservation_tables rt set is_active = false from gone where rt.reservation_id = gone.id
    returning rt.table_id, gone.status
  ), tables as (
    update public.dining_tables t set status = 'available', status_changed_at = now()
      from freed where t.id = freed.table_id and freed.status = 'completed' and t.status = 'occupied'
  )
  select count(*) into v_count from gone;
  return v_count;
end;
$$;

-- ------------------------------------------------------------------ grants
revoke all on function
  public.book_reservation(uuid, uuid, jsonb, bytea, integer),
  public.guest_change_reservation(text, integer, timestamptz, text, public.reservation_status, integer),
  public.guest_cancel_reservation(text),
  public.get_booking_load(uuid, timestamptz, timestamptz, uuid),
  public.claim_reservation_reminders(integer, timestamptz),
  public.close_stale_reservations() from public, anon, authenticated;
grant execute on function
  public.book_reservation(uuid, uuid, jsonb, bytea, integer),
  public.guest_change_reservation(text, integer, timestamptz, text, public.reservation_status, integer),
  public.guest_cancel_reservation(text),
  public.get_booking_load(uuid, timestamptz, timestamptz, uuid),
  public.claim_reservation_reminders(integer, timestamptz),
  public.close_stale_reservations() to service_role;

revoke all on function public.get_reservation(text) from public;
grant execute on function public.get_reservation(text) to anon, authenticated, service_role;

revoke all on function
  public.staff_save_reservation(uuid, uuid, jsonb, uuid[]),
  public.set_reservation_status(uuid, public.reservation_status, text),
  public.set_table_status(uuid, public.table_status),
  public.save_floor_plan(uuid, jsonb),
  public.get_floor(uuid) from public, anon;
grant execute on function
  public.staff_save_reservation(uuid, uuid, jsonb, uuid[]),
  public.set_reservation_status(uuid, public.reservation_status, text),
  public.set_table_status(uuid, public.table_status),
  public.save_floor_plan(uuid, jsonb),
  public.get_floor(uuid) to authenticated;

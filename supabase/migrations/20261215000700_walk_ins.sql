-- Phase 5: walk-ins, ordering from the table (QR), one bill per visit, waitlist,
-- and food pre-ordered with a reservation.
--
-- A "visit" is a reservation row with status 'seated'. A walk-in is the same
-- row with source 'walk_in', created already seated. So walk-ins get the
-- same no-double-booking constraint, floor view and history as bookings, and
-- orders only ever link to one thing: orders.reservation_id.

-- ------------------------------------------------------------------ tables
-- Printed on the table. 122 random bits; a manager can replace it at any time.
alter table public.dining_tables add column qr_token text not null unique
  default replace(gen_random_uuid()::text, '-', '') check (qr_token ~ '^[0-9a-f]{32}$');

-- Postgres itself guarantees one seated party per table, even when a party
-- stays past its planned end. Kept in step by the triggers below.
alter table public.reservation_tables add column is_seated boolean not null default false;
create unique index reservation_tables_one_party on public.reservation_tables (table_id) where is_seated;
update public.reservation_tables rt set is_seated = true
  from public.reservations r where r.id = rt.reservation_id and r.status = 'seated';

alter table public.orders
  add column reservation_id uuid references public.reservations (id) on delete set null,
  add column table_label text check (char_length(table_label) <= 60), -- snapshot for the ticket
  -- Pre-ordered food waits here until the guests sit down.
  add column is_held boolean not null default false,
  alter column customer_email drop not null,
  add constraint orders_email_check check (type = 'dine_in' or customer_email is not null),
  add constraint orders_visit_check check (reservation_id is null or type = 'dine_in'),
  -- Nobody cooks or pays for food before the guests are here.
  add constraint orders_held_check check (not is_held or (status in ('received', 'cancelled') and payment_status = 'unpaid'));
create index orders_reservation_idx on public.orders (reservation_id) where reservation_id is not null;

create type public.waitlist_status as enum ('waiting', 'notified', 'seated', 'left');
create table public.waitlist_entries (
  id             uuid primary key default gen_random_uuid(),
  location_id    uuid not null references public.locations (id) on delete cascade,
  guest_name     text not null check (char_length(guest_name) between 1 and 100),
  guest_phone    text check (guest_phone ~ '^\+1[2-9][0-9]{9}$'),
  guest_email    extensions.citext check (char_length(guest_email) <= 254),
  party_size     smallint not null check (party_size between 1 and 60),
  quoted_minutes smallint check (quoted_minutes between 0 and 600),
  notes          text check (char_length(notes) <= 200),
  status         public.waitlist_status not null default 'waiting',
  is_online      boolean not null default false, -- joined from their own phone
  token_hash     bytea not null unique check (octet_length(token_hash) = 32),
  notified_at    timestamptz,
  closed_at      timestamptz,
  reservation_id uuid references public.reservations (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index waitlist_active_idx on public.waitlist_entries (location_id, created_at) where status in ('waiting', 'notified');
create trigger waitlist_updated_at before update on public.waitlist_entries
  for each row execute function app.set_updated_at();

alter table public.waitlist_entries enable row level security;
create policy waitlist_front_read on public.waitlist_entries for select to authenticated using (app.is_front(location_id));
revoke all on public.waitlist_entries from anon, authenticated;
grant select on public.waitlist_entries to authenticated;
grant all on public.waitlist_entries to service_role;

-- ---------------------------------------------------------------- triggers
create or replace function app.reservation_tables_seated() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.is_seated := exists (select 1 from public.reservations where id = new.reservation_id and status = 'seated');
  return new;
end;
$$;
create trigger reservation_tables_seated before insert on public.reservation_tables
  for each row execute function app.reservation_tables_seated();

-- What a reservation's change means for its tables and its food.
create or replace function app.reservation_follow_up() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_lead integer;
begin
  if new.status is distinct from old.status then
    update public.reservation_tables set is_seated = (new.status = 'seated')
     where reservation_id = new.id and is_seated is distinct from (new.status = 'seated');
  end if;

  if new.status = 'seated' and old.status <> 'seated' then
    -- Guests are here: release the pre-ordered food. The kitchen clock starts
    -- at pickup_at minus the lead time, which is now.
    select greatest(5, least(180, case when jsonb_typeof(settings -> 'pickupLeadMinutes') = 'number'
                                       then (settings ->> 'pickupLeadMinutes')::numeric::integer else 20 end))
      into v_lead from public.locations where id = new.location_id;
    update public.orders o
       set is_held = false, pickup_at = now() + make_interval(mins => v_lead),
           table_label = app.visit_label(new.id)
     where o.reservation_id = new.id and o.is_held and o.status <> 'cancelled';
  elsif new.status = 'confirmed' and old.status = 'seated' then
    update public.orders set is_held = true, pickup_at = new.starts_at
     where reservation_id = new.id and status = 'received' and payment_method = 'counter';
  elsif new.status in ('cancelled', 'no_show') and old.status is distinct from new.status then
    with gone as (
      update public.orders
         set status = 'cancelled', is_held = false, cancelled_at = now(),
             cancel_reason = case new.status when 'no_show' then 'Guests did not arrive' else 'Reservation cancelled' end
       where reservation_id = new.id and is_held and status = 'received'
      returning id)
    insert into public.order_status_events (order_id, from_status, to_status, actor_id)
    select id, 'received', 'cancelled', auth.uid() from gone;
  elsif new.starts_at is distinct from old.starts_at then
    update public.orders set pickup_at = new.starts_at where reservation_id = new.id and is_held;
  end if;
  return null;
end;
$$;
create trigger reservations_follow_up after update of status, starts_at on public.reservations
  for each row execute function app.reservation_follow_up();

-- "Table 4" / "Tables 7 + 8"
create or replace function app.visit_label(p_reservation uuid) returns text
language sql stable security definer set search_path = '' as $$
  select left(case when count(*) > 1 then 'Tables ' else 'Table ' end
              || string_agg(t.label, ' + ' order by char_length(t.label), t.label), 60)
    from public.reservation_tables rt join public.dining_tables t on t.id = rt.table_id
   where rt.reservation_id = p_reservation
$$;

-- ------------------------------------------------------------ live updates
-- Guests at a table listen on an unguessable topic derived from the QR token.
create or replace function app.table_topic(p_token text) returns text
language sql immutable set search_path = '' as $$
  select 'table:' || encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

-- Replaces the Phase 3 version: also tells the floor and the table, and
-- counts releasing held food as a change.
create or replace function app.orders_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_payload jsonb := jsonb_build_object('order_number', new.order_number, 'status', new.status);
begin
  if tg_op = 'UPDATE' and new.status = old.status and new.payment_status = old.payment_status and new.is_held = old.is_held then
    return null;
  end if;
  -- Staff screens ignore card orders until they are paid.
  if new.payment_method = 'counter' or new.payment_status not in ('pending', 'failed') or new.status = 'cancelled' then
    perform app.broadcast('ops:' || new.location_id, 'order', v_payload, true);
    if new.reservation_id is not null then
      perform app.broadcast('floor:' || new.location_id, 'order', '{}'::jsonb, true);
      perform app.broadcast(app.table_topic(t.qr_token), 'order', '{}'::jsonb, false)
         from public.reservation_tables rt join public.dining_tables t on t.id = rt.table_id
        where rt.reservation_id = new.reservation_id and rt.is_seated;
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if new.type = 'pickup' and new.status <> old.status
       and (new.status in ('preparing', 'ready') or old.status in ('preparing', 'ready')) then
      perform app.broadcast('board:' || new.location_id, 'order', v_payload, false);
    end if;
    perform app.broadcast('order:' || encode(new.tracking_token_hash, 'hex'), 'order',
                          jsonb_build_object('status', new.status), false);
  end if;
  return null;
end;
$$;

create or replace function app.table_guest_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.broadcast(app.table_topic(new.qr_token), 'table', '{}'::jsonb, false);
  return null;
end;
$$;
create trigger dining_tables_guest_broadcast after update of status on public.dining_tables
  for each row when (old.status is distinct from new.status) execute function app.table_guest_broadcast();

-- Anyone's move changes everyone's place in line, so all waiting guests refresh.
create or replace function app.waitlist_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.broadcast('floor:' || new.location_id, 'waitlist', '{}'::jsonb, true);
  perform app.broadcast('wait:' || encode(w.token_hash, 'hex'), 'waitlist', '{}'::jsonb, false)
     from public.waitlist_entries w
    where w.location_id = new.location_id
      and (w.id = new.id or (w.status in ('waiting', 'notified') and w.created_at > now() - interval '12 hours'));
  return null;
end;
$$;
create trigger waitlist_broadcast after insert or update on public.waitlist_entries
  for each row execute function app.waitlist_broadcast();

-- -------------------------------------------------------------- walk-ins
-- Seat guests who walked in. Their turn is cut short when the table is booked
-- later, so seating them can never push out a reservation.
create or replace function public.seat_walk_in(p_location uuid, p_tables uuid[], p_party integer,
                                               p_name text default null, p_waitlist uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid := gen_random_uuid();
  v_name  text := nullif(btrim(p_name), '');
  v_phone text;
  v_next  timestamptz;
  v_count integer;
  v_bad   public.table_status;
begin
  if not app.is_front(p_location) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform app.lock_bookings(p_location);

  perform 1 from public.dining_tables where id = any (p_tables) order by id for update;
  select count(*), max(status) filter (where status <> 'available') into v_count, v_bad
    from public.dining_tables where id = any (p_tables) and location_id = p_location and is_active;
  if v_count = 0 or v_count <> cardinality(p_tables) then
    raise exception 'unknown table' using errcode = 'P0001', detail = 'bad_table';
  elsif v_bad = 'needs_cleaning' then
    raise exception 'not clean' using errcode = 'P0001', detail = 'table_dirty';
  elsif v_bad is not null then
    raise exception 'occupied' using errcode = 'P0001', detail = 'table_occupied';
  end if;

  select min(lower(during)) into v_next from public.reservation_tables
   where table_id = any (p_tables) and is_active and upper(during) > now();
  if v_next <= now() then -- a booked party is due right now
    raise exception 'booked now' using errcode = 'P0001', detail = 'table_booked_now';
  end if;

  if p_waitlist is not null then
    update public.waitlist_entries
       set status = 'seated', closed_at = now(), reservation_id = null
     where id = p_waitlist and location_id = p_location and status in ('waiting', 'notified')
    returning coalesce(v_name, guest_name), guest_phone into v_name, v_phone;
    if not found then raise exception 'gone' using errcode = 'P0001', detail = 'waitlist_gone'; end if;
  end if;

  insert into public.reservations (id, location_id, party_size, starts_at, ends_at, status, source, guest_name, guest_phone, seated_at)
  values (v_id, p_location, p_party, now(),
          least(now() + make_interval(mins => app.turn_minutes(p_location, p_party)), v_next),
          'seated', 'walk_in', coalesce(v_name, 'Walk-in'), v_phone, now());
  perform app.assign_tables(v_id, p_tables);
  if p_waitlist is not null then
    update public.waitlist_entries set reservation_id = v_id where id = p_waitlist;
  end if;
  update public.dining_tables set status = 'occupied', status_changed_at = now() where id = any (p_tables);
  return v_id;
end;
$$;

-- Replaces the Phase 4 version. New:
--   seated -> completed   only once the bill is paid and nothing is cooking
--   seated -> confirmed   only while the kitchen hasn't started their food
--   seated -> cancelled   walk-ins only: seated by mistake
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
       or (r.status = 'seated' and p_to = 'completed')
       or (r.status = 'seated' and p_to = case when r.source = 'walk_in' then 'cancelled' else 'confirmed' end::public.reservation_status)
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
    if p_to = 'completed' then
      if exists (select 1 from public.orders where reservation_id = r.id and payment_method = 'counter'
                    and payment_status = 'unpaid' and status <> 'cancelled') then
        raise exception 'bill is open' using errcode = 'P0001', detail = 'unpaid_bill';
      elsif exists (select 1 from public.orders where reservation_id = r.id and status in ('received', 'accepted', 'preparing')
                       and (payment_method = 'counter' or payment_status = 'paid')) then
        raise exception 'food is cooking' using errcode = 'P0001', detail = 'orders_open';
      end if;
      -- Food that was brought out but never ticked off.
      with served as (
        update public.orders set status = 'served', completed_at = now()
         where reservation_id = r.id and status = 'ready' returning id)
      insert into public.order_status_events (order_id, from_status, to_status, actor_id)
      select id, 'ready', 'served', auth.uid() from served;
    elsif exists (select 1 from public.orders where reservation_id = r.id and status <> 'cancelled'
                     and (p_to = 'cancelled' or status <> 'received' or payment_status = 'paid')) then
      raise exception 'has orders' using errcode = 'P0001', detail = 'has_orders';
    end if;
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

-- One payment for everything on the visit's bill. The amount staff saw must
-- still be the amount due: an order sent in the meantime can't slip through.
create or replace function public.take_visit_payment(p_visit uuid, p_expected_cents integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_location uuid;
  v_due integer;
begin
  -- The row lock also makes new table orders wait (see place_table_order).
  select location_id into v_location from public.reservations where id = p_visit for update;
  if v_location is null or not app.is_front(v_location) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform 1 from public.orders where reservation_id = p_visit order by id for update;
  select coalesce(sum(total_cents), 0) into v_due from public.orders
   where reservation_id = p_visit and payment_method = 'counter' and payment_status = 'unpaid'
     and status <> 'cancelled' and not is_held;
  if v_due <> p_expected_cents then
    raise exception 'bill changed' using errcode = 'P0001', detail = 'bill_changed';
  end if;
  update public.orders set payment_status = 'paid'
   where reservation_id = p_visit and payment_method = 'counter' and payment_status = 'unpaid'
     and status <> 'cancelled' and not is_held;
  return v_due;
end;
$$;

-- A new code makes every printed or photographed copy of the old one useless.
create or replace function public.rotate_table_qr(p_table uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.dining_tables where id = p_table and app.can(location_id, 'owner', 'manager')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.dining_tables set qr_token = default where id = p_table;
end;
$$;

-- ------------------------------------------------------- orders at the table
-- Replaces the Phase 3 version of place_order. New: dine-in orders may have
-- no email (then no customer record), and carry their visit.
create or replace function public.place_order(p_location uuid, p_order jsonb, p_items jsonb, p_token_hash bytea)
returns table (order_id uuid, order_number integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_tz       text;
  v_date     date;
  v_number   integer;
  v_customer uuid;
  v_order    uuid;
  v_method   public.payment_method := (p_order ->> 'payment_method')::public.payment_method;
  v_email    text := nullif(p_order ->> 'customer_email', '');
  v_visit    uuid := (p_order ->> 'reservation_id')::uuid;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'order has no items' using errcode = '23514';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'too many lines' using errcode = '23514';
  end if;

  select l.timezone into v_tz from public.locations l where l.id = p_location;
  if v_tz is null then
    raise exception 'unknown location' using errcode = '23503';
  end if;
  v_date := ((p_order ->> 'pickup_at')::timestamptz at time zone v_tz)::date; -- pickup day

  insert into public.daily_counters as dc (location_id, business_date, last_value)
  values (p_location, v_date, 1)
  on conflict (location_id, business_date) do update set last_value = dc.last_value + 1
  returning dc.last_value into v_number;

  if v_email is not null then
    insert into public.customers as c (location_id, name, email, phone, marketing_opt_in, order_count, last_order_at)
    values (p_location, p_order ->> 'customer_name', v_email, nullif(p_order ->> 'customer_phone', ''),
            coalesce((p_order ->> 'marketing_opt_in')::boolean, false), 1, now())
    on conflict (location_id, email) do update
       set name = excluded.name,
           phone = coalesce(excluded.phone, c.phone),
           marketing_opt_in = c.marketing_opt_in or excluded.marketing_opt_in,
           order_count = c.order_count + 1,
           last_order_at = now()
    returning c.id into v_customer;
  elsif v_visit is not null then
    select r.customer_id into v_customer from public.reservations r where r.id = v_visit;
  end if;

  insert into public.orders (location_id, business_date, order_number, type, customer_id, customer_name,
                             customer_email, customer_phone, pickup_at, is_asap, notes, subtotal_cents,
                             service_charge_cents, tax_cents, tip_cents, total_cents, payment_method,
                             payment_status, tracking_token_hash, reservation_id, table_label, is_held)
  values (p_location, v_date, v_number, coalesce((p_order ->> 'type')::public.order_type, 'pickup'), v_customer,
          p_order ->> 'customer_name', v_email, nullif(p_order ->> 'customer_phone', ''),
          (p_order ->> 'pickup_at')::timestamptz, coalesce((p_order ->> 'is_asap')::boolean, true),
          nullif(p_order ->> 'notes', ''),
          (p_order ->> 'subtotal_cents')::integer, coalesce((p_order ->> 'service_charge_cents')::integer, 0),
          (p_order ->> 'tax_cents')::integer, coalesce((p_order ->> 'tip_cents')::integer, 0),
          (p_order ->> 'total_cents')::integer, v_method,
          case v_method when 'card' then 'pending'::public.payment_status else 'unpaid'::public.payment_status end,
          p_token_hash, v_visit, p_order ->> 'table_label', coalesce((p_order ->> 'is_held')::boolean, false))
  returning id into v_order;

  insert into public.order_items (order_id, menu_item_id, name, unit_price_cents, quantity, line_total_cents,
                                  modifiers, notes, prep_station, tax_exempt, sort)
  select v_order, (e ->> 'menu_item_id')::uuid, e ->> 'name', (e ->> 'unit_price_cents')::integer,
         (e ->> 'quantity')::integer, (e ->> 'unit_price_cents')::integer * (e ->> 'quantity')::integer,
         coalesce(e -> 'modifiers', '[]'::jsonb), nullif(e ->> 'notes', ''),
         coalesce(e ->> 'prep_station', 'kitchen'), coalesce((e ->> 'tax_exempt')::boolean, false), (i - 1)::integer
    from jsonb_array_elements(p_items) with ordinality as t(e, i);

  -- Defence in depth: the subtotal must equal the sum of the lines.
  if (select sum(line_total_cents) from public.order_items where order_items.order_id = v_order)
     <> (p_order ->> 'subtotal_cents')::integer then
    raise exception 'subtotal does not match lines' using errcode = '23514';
  end if;

  insert into public.order_status_events (order_id, from_status, to_status) values (v_order, null, 'received');
  return query select v_order, v_number;
end;
$$;

-- An order for a seated party, found by the table's QR token (guest) or by
-- id (staff, p_staff = who took it), or food pre-ordered from the guest's
-- reservation link. Server only: it has computed every price.
create or replace function public.place_table_order(p_location uuid, p_qr text, p_visit uuid, p_manage_token text, p_staff uuid,
                                                    p_order jsonb, p_items jsonb, p_token_hash bytea)
returns table (order_id uuid, order_number integer)
language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations;
  v_label text;
begin
  if num_nonnulls(p_qr, p_visit, p_manage_token) <> 1 then raise exception 'one source' using errcode = '22023'; end if;
  select res.* into r from public.reservations res
   where res.location_id = p_location
     and res.id = coalesce(
       p_visit,
       (select rt.reservation_id from public.reservation_tables rt join public.dining_tables t on t.id = rt.table_id
         where t.qr_token = p_qr and t.is_active and rt.is_seated),
       (select m.id from public.reservations m where m.manage_token_hash = sha256(convert_to(p_manage_token, 'UTF8'))))
   for update; -- not while the bill is being paid or the party is leaving

  if p_manage_token is not null then
    if r.id is null or r.status <> 'confirmed' or r.starts_at <= now() then
      raise exception 'closed' using errcode = 'P0001', detail = 'closed';
    end if;
  elsif r.id is null or r.status <> 'seated' then
    raise exception 'nobody seated' using errcode = 'P0001', detail = 'not_seated';
  end if;
  if (select count(*) from public.orders o where o.reservation_id = r.id and o.status <> 'cancelled')
     >= (case when p_manage_token is null then 40 else 5 end) then
    raise exception 'too many orders' using errcode = 'P0001', detail = 'too_many_orders';
  end if;

  v_label := case when p_manage_token is null then app.visit_label(r.id) end;
  select o.order_id, o.order_number into order_id, order_number
    from public.place_order(p_location, p_order || jsonb_build_object(
      'type', 'dine_in', 'reservation_id', r.id, 'table_label', v_label, 'is_held', p_manage_token is not null,
      'customer_name', coalesce(nullif(btrim(p_order ->> 'customer_name'), ''),
                                case when r.guest_name = 'Walk-in' then coalesce(v_label, r.guest_name) else r.guest_name end),
      'customer_email', null,
      'is_asap', p_manage_token is null,
      'pickup_at', case when p_manage_token is null then now() else r.starts_at end), p_items, p_token_hash) o;

  if p_staff is not null then -- taken by staff: no need to accept it again
    update public.orders set status = 'accepted', accepted_at = now() where id = order_id;
    insert into public.order_status_events (order_id, from_status, to_status, actor_id)
    values (order_id, 'received', 'accepted', p_staff);
  end if;
  return next;
end;
$$;

-- Guests may take back pre-ordered food until they sit down.
create or replace function public.cancel_preorder(p_token text, p_number integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  update public.orders o set status = 'cancelled', is_held = false, cancelled_at = now(), cancel_reason = 'Removed by guest'
    from public.reservations r
   where r.id = o.reservation_id and r.manage_token_hash = sha256(convert_to(p_token, 'UTF8'))
     and r.status in ('pending', 'confirmed') and o.is_held and o.status = 'received' and o.order_number = p_number
  returning o.id into v_id;
  if v_id is null then raise exception 'closed' using errcode = 'P0001', detail = 'closed'; end if;
  insert into public.order_status_events (order_id, from_status, to_status) values (v_id, 'received', 'cancelled');
end;
$$;

-- What guests see of a visit's orders: no names, no ids.
create or replace function app.visit_orders(p_reservation uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'order_number', o.order_number, 'status', o.status, 'total_cents', o.total_cents, 'created_at', o.created_at,
           'payment_status', o.payment_status, 'payment_method', o.payment_method,
           'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity, 'modifiers', i.modifiers,
                                                                  'notes', i.notes, 'line_total_cents', i.line_total_cents) order by i.sort), '[]'::jsonb)
                       from public.order_items i where i.order_id = o.id)) order by o.created_at), '[]'::jsonb)
    from public.orders o
   where o.reservation_id = p_reservation
     and (o.payment_method = 'counter' or o.payment_status not in ('pending', 'failed'))
$$;

-- Behind the QR code: the table, and what the party sitting there ordered.
-- Nothing about earlier parties, and never who they are.
create or replace function public.get_table(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('label', t.label, 'location_id', t.location_id, 'seated', rt.reservation_id is not null,
                            'orders', case when rt.reservation_id is null then '[]'::jsonb else app.visit_orders(rt.reservation_id) end)
    from public.dining_tables t
    left join public.reservation_tables rt on rt.table_id = t.id and rt.is_seated
   where t.qr_token = p_token and t.is_active
$$;

create or replace function public.get_preorders(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select app.visit_orders(r.id) from public.reservations r
                    where r.manage_token_hash = sha256(convert_to(p_token, 'UTF8'))), '[]'::jsonb)
$$;

-- --------------------------------------------------------------- snapshots
create or replace function public.get_kitchen_orders(p_location uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'order_number', o.order_number, 'type', o.type, 'status', o.status,
           'customer_name', o.customer_name, 'notes', o.notes, 'pickup_at', o.pickup_at, 'is_asap', o.is_asap,
           'created_at', o.created_at, 'ready_at', o.ready_at, 'table_label', o.table_label, 'is_held', o.is_held,
           'payment_method', o.payment_method, 'payment_status', o.payment_status,
           'items', (select coalesce(jsonb_agg(jsonb_build_object(
                              'id', i.id, 'name', i.name, 'quantity', i.quantity, 'modifiers', i.modifiers,
                              'notes', i.notes, 'prep_station', i.prep_station, 'kitchen_status', i.kitchen_status)
                              order by i.sort), '[]'::jsonb)
                       from public.order_items i where i.order_id = o.id))
         order by o.pickup_at, o.created_at), '[]'::jsonb)
    from public.orders o
   where o.location_id = p_location
     and o.status in ('received', 'accepted', 'preparing', 'ready')
     and (o.payment_method = 'counter' or o.payment_status = 'paid')
     and (not o.is_held or o.pickup_at < now() + interval '24 hours')
$$;

create or replace function public.get_floor(p_location uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'label', t.label, 'area', t.area, 'seats_min', t.seats_min, 'seats_max', t.seats_max, 'shape', t.shape,
           'x', t.x, 'y', t.y, 'w', t.w, 'h', t.h, 'is_bookable', t.is_bookable,
           'status', t.status, 'status_changed_at', t.status_changed_at,
           'bookings', (select coalesce(jsonb_agg(jsonb_build_object(
                                'id', r.id, 'status', r.status, 'source', r.source, 'guest_name', r.guest_name, 'party_size', r.party_size,
                                'starts_at', r.starts_at, 'ends_at', r.ends_at, 'seated_at', r.seated_at,
                                'notes', r.notes, 'staff_notes', r.staff_notes,
                                'bill', (select jsonb_build_object(
                                           'orders', count(*), 'total_cents', coalesce(sum(o.total_cents), 0),
                                           'due_cents', coalesce(sum(o.total_cents) filter (where o.payment_status = 'unpaid' and not o.is_held), 0),
                                           'cooking', count(*) filter (where o.status in ('received', 'accepted', 'preparing') and not o.is_held),
                                           'ready', count(*) filter (where o.status = 'ready'))
                                           from public.orders o
                                          where o.reservation_id = r.id and o.status <> 'cancelled'
                                            and (o.payment_method = 'counter' or o.payment_status not in ('pending', 'failed')))
                                ) order by r.starts_at), '[]'::jsonb)
                          from public.reservation_tables rt join public.reservations r on r.id = rt.reservation_id
                         where rt.table_id = t.id and rt.is_active
                           and (r.status = 'seated' or (upper(rt.during) > now() and lower(rt.during) < now() + interval '18 hours'))))
         order by t.area, char_length(t.label), t.label), '[]'::jsonb)
    from public.dining_tables t
   where t.location_id = p_location and t.is_active
$$;

-- ---------------------------------------------------------------- waitlist
-- For the wait estimate: when each table is expected free, what is booked on
-- it soon, and who is ahead. No guest data.
create or replace function public.get_wait_load(p_location uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tables', coalesce((select jsonb_agg(jsonb_build_object(
                 'max', t.seats_max,
                 'free_at', case t.status
                   when 'available' then now()
                   when 'needs_cleaning' then now() + interval '5 minutes'
                   else greatest(now() + interval '5 minutes',
                                 coalesce((select max(upper(s.during)) from public.reservation_tables s where s.table_id = t.id and s.is_seated),
                                          t.status_changed_at + interval '90 minutes')) end,
                 'booked', (select coalesce(jsonb_agg(jsonb_build_object('from', lower(b.during), 'to', upper(b.during)) order by b.during), '[]'::jsonb)
                              from public.reservation_tables b
                             where b.table_id = t.id and b.is_active and not b.is_seated
                               and b.during && tstzrange(now(), now() + interval '8 hours'))))
                 from public.dining_tables t where t.location_id = p_location and t.is_active), '[]'::jsonb),
    'ahead', coalesce((select jsonb_agg(w.party_size order by w.created_at) from public.waitlist_entries w
                        where w.location_id = p_location and w.status in ('waiting', 'notified')
                          and w.created_at > now() - interval '12 hours'), '[]'::jsonb))
$$;

create or replace function public.join_waitlist(p_location uuid, p_data jsonb, p_token_hash bytea) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if (select count(*) from public.waitlist_entries where location_id = p_location and status in ('waiting', 'notified')
         and created_at > now() - interval '12 hours') >= 100 then
    raise exception 'full' using errcode = 'P0001', detail = 'waitlist_full';
  end if;
  insert into public.waitlist_entries (location_id, guest_name, guest_phone, guest_email, party_size, quoted_minutes, notes, is_online, token_hash)
  values (p_location, btrim(p_data ->> 'guest_name'), nullif(p_data ->> 'guest_phone', ''), nullif(p_data ->> 'guest_email', ''),
          (p_data ->> 'party_size')::smallint, (p_data ->> 'quoted_minutes')::smallint, nullif(btrim(p_data ->> 'notes'), ''),
          coalesce((p_data ->> 'is_online')::boolean, false), p_token_hash)
  returning id into v_id;
  return v_id;
end;
$$;

--   waiting <-> notified, either -> left, left -> waiting (they came back).
--   'seated' happens only through seat_walk_in().
create or replace function public.set_waitlist_status(p_id uuid, p_to public.waitlist_status) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  w public.waitlist_entries;
begin
  select * into w from public.waitlist_entries where id = p_id for update;
  if w.id is null or not app.is_front(w.location_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if w.status = p_to then return false; end if; -- already done: no second email
  if w.status = 'seated' or p_to = 'seated' or (w.status = 'left' and p_to <> 'waiting') then
    raise exception 'gone' using errcode = 'P0001', detail = 'waitlist_gone';
  end if;
  update public.waitlist_entries
     set status = p_to, notified_at = case when p_to = 'notified' then now() end,
         closed_at = case when p_to = 'left' then now() end
   where id = p_id;
  return true;
end;
$$;

create or replace function public.leave_waitlist(p_token text) returns void
language sql security definer set search_path = '' as $$
  update public.waitlist_entries set status = 'left', closed_at = now()
   where token_hash = sha256(convert_to(p_token, 'UTF8')) and status in ('waiting', 'notified')
$$;

create or replace function public.get_waitlist_entry(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'status', case when w.status in ('waiting', 'notified') and w.created_at < now() - interval '12 hours' then 'left' else w.status::text end,
           'first_name', split_part(w.guest_name, ' ', 1), 'party_size', w.party_size,
           'quoted_minutes', w.quoted_minutes, 'created_at', w.created_at,
           'ahead', (select count(*) from public.waitlist_entries a
                      where a.location_id = w.location_id and a.status in ('waiting', 'notified')
                        and a.created_at < w.created_at and a.created_at > now() - interval '12 hours'))
    from public.waitlist_entries w
   where w.token_hash = sha256(convert_to(p_token, 'UTF8'))
$$;

-- ------------------------------------------------------------------ grants
revoke all on function app.reservation_tables_seated(), app.reservation_follow_up(), app.visit_label(uuid), app.table_topic(text),
  app.table_guest_broadcast(), app.waitlist_broadcast(), app.visit_orders(uuid) from public;

revoke all on function
  public.place_table_order(uuid, text, uuid, text, uuid, jsonb, jsonb, bytea), public.cancel_preorder(text, integer),
  public.get_wait_load(uuid), public.join_waitlist(uuid, jsonb, bytea), public.leave_waitlist(text) from public, anon, authenticated;
grant execute on function
  public.place_table_order(uuid, text, uuid, text, uuid, jsonb, jsonb, bytea), public.cancel_preorder(text, integer),
  public.get_wait_load(uuid), public.join_waitlist(uuid, jsonb, bytea), public.leave_waitlist(text) to service_role;

revoke all on function public.get_table(text), public.get_preorders(text), public.get_waitlist_entry(text) from public;
grant execute on function public.get_table(text), public.get_preorders(text), public.get_waitlist_entry(text) to anon, authenticated, service_role;

revoke all on function
  public.seat_walk_in(uuid, uuid[], integer, text, uuid), public.take_visit_payment(uuid, integer),
  public.rotate_table_qr(uuid), public.set_waitlist_status(uuid, public.waitlist_status) from public, anon;
grant execute on function
  public.seat_walk_in(uuid, uuid[], integer, text, uuid), public.take_visit_payment(uuid, integer),
  public.rotate_table_qr(uuid), public.set_waitlist_status(uuid, public.waitlist_status) to authenticated;

-- Phase 2: customers, orders, order items, Stripe webhook idempotency.
--
-- Trust model:
--   * The server computes every price, tax and total from database rows
--     (src/domain/cart.ts) and calls place_order() with the service role.
--     place_order() is NOT executable by anon/authenticated, so a browser
--     can never insert an order with prices it made up.
--   * Guests read their own order only through get_order_tracking(token).
--     The token is 128-bit random; only its SHA-256 is stored.
--   * Staff read orders of their location through RLS. Status changes come
--     in Phase 3 through transition_order().

create type public.order_type as enum ('pickup', 'dine_in', 'delivery');
create type public.order_status as enum ('received', 'accepted', 'preparing', 'ready', 'picked_up', 'served', 'cancelled');
create type public.payment_method as enum ('card', 'counter');
create type public.payment_status as enum ('unpaid', 'pending', 'paid', 'failed', 'refunded', 'partially_refunded');

-- ---------------------------------------------------------------- customers
create table public.customers (
  id               uuid primary key default gen_random_uuid(),
  location_id      uuid not null references public.locations (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 100),
  email            extensions.citext not null check (char_length(email) <= 254),
  phone            text check (phone ~ '^\+1[2-9][0-9]{9}$'),
  marketing_opt_in boolean not null default false,
  order_count      integer not null default 0,
  last_order_at    timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (location_id, email)
);
create trigger customers_updated_at before update on public.customers
  for each row execute function app.set_updated_at();

-- ------------------------------------------------------- daily order numbers
-- "#142" style numbers that restart every business day. The row lock taken
-- by the upsert serializes concurrent orders, so numbers never repeat.
create table public.daily_counters (
  location_id   uuid not null references public.locations (id) on delete cascade,
  business_date date not null,
  last_value    integer not null default 0,
  primary key (location_id, business_date)
);

-- ------------------------------------------------------------------- orders
create table public.orders (
  id                       uuid primary key default gen_random_uuid(),
  location_id              uuid not null references public.locations (id) on delete restrict,
  business_date            date not null,
  order_number             integer not null check (order_number > 0),
  type                     public.order_type not null default 'pickup',
  status                   public.order_status not null default 'received',
  customer_id              uuid references public.customers (id) on delete set null,
  -- Snapshot of contact details at order time (customers row may change).
  customer_name            text not null check (char_length(customer_name) between 1 and 100),
  customer_email           extensions.citext not null check (char_length(customer_email) <= 254),
  customer_phone           text check (customer_phone ~ '^\+1[2-9][0-9]{9}$'),
  pickup_at                timestamptz not null,
  is_asap                  boolean not null default true,
  notes                    text check (char_length(notes) <= 500),
  subtotal_cents           integer not null check (subtotal_cents >= 0),
  discount_cents           integer not null default 0 check (discount_cents >= 0),
  service_charge_cents     integer not null default 0 check (service_charge_cents >= 0),
  tax_cents                integer not null default 0 check (tax_cents >= 0),
  tip_cents                integer not null default 0 check (tip_cents >= 0),
  total_cents              integer not null check (total_cents >= 0),
  payment_method           public.payment_method not null,
  payment_status           public.payment_status not null,
  stripe_payment_intent_id text unique,
  tracking_token_hash      bytea not null unique check (octet_length(tracking_token_hash) = 32),
  accepted_at              timestamptz,
  preparing_at             timestamptz,
  ready_at                 timestamptz,
  completed_at             timestamptz,
  cancelled_at             timestamptz,
  cancel_reason            text check (char_length(cancel_reason) <= 200),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (location_id, business_date, order_number),
  check (total_cents = subtotal_cents - discount_cents + service_charge_cents + tax_cents + tip_cents),
  -- Card orders start "pending" (awaiting Stripe); counter orders "unpaid".
  check (payment_method = 'card' or payment_status in ('unpaid', 'paid'))
);
create index orders_location_created_idx on public.orders (location_id, created_at desc);
create index orders_active_idx on public.orders (location_id, status)
  where status not in ('picked_up', 'served', 'cancelled');
create trigger orders_updated_at before update on public.orders
  for each row execute function app.set_updated_at();

create table public.order_items (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders (id) on delete cascade,
  menu_item_id     uuid references public.menu_items (id) on delete set null,
  -- Snapshots, so later menu edits never rewrite order history.
  name             text not null check (char_length(name) between 1 and 120),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  quantity         integer not null check (quantity between 1 and 50),
  line_total_cents integer not null check (line_total_cents = unit_price_cents * quantity),
  -- [{"group": "Size", "name": "Large", "price_delta_cents": 200}, ...]
  modifiers        jsonb not null default '[]'::jsonb check (jsonb_typeof(modifiers) = 'array'),
  notes            text check (char_length(notes) <= 200),
  prep_station     text not null default 'kitchen',
  tax_exempt       boolean not null default false,
  kitchen_status   text not null default 'queued' check (kitchen_status in ('queued', 'preparing', 'ready')),
  sort             integer not null default 0
);
create index order_items_order_idx on public.order_items (order_id);

create table public.order_status_events (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders (id) on delete cascade,
  from_status public.order_status,
  to_status   public.order_status not null,
  actor_id    uuid,
  created_at  timestamptz not null default now()
);
create index order_status_events_order_idx on public.order_status_events (order_id);

-- Stripe sends each webhook event at least once; the primary key makes
-- re-deliveries a no-op.
create table public.stripe_events (
  event_id     text primary key,
  type         text not null,
  processed_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------- RLS
alter table public.customers enable row level security;
alter table public.daily_counters enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_events enable row level security;
alter table public.stripe_events enable row level security;

create policy customers_staff_read on public.customers for select
  using (app.can(location_id, 'owner', 'manager', 'cashier', 'waiter'));
create policy orders_staff_read on public.orders for select
  using (app.is_staff(location_id));
create policy order_items_staff_read on public.order_items for select
  using (exists (select 1 from public.orders o where o.id = order_id and app.is_staff(o.location_id)));
create policy order_status_events_staff_read on public.order_status_events for select
  using (exists (select 1 from public.orders o where o.id = order_id and app.is_staff(o.location_id)));
-- daily_counters, stripe_events: no policies = service role only.

grant select on public.customers, public.orders, public.order_items, public.order_status_events to authenticated;
grant all on public.customers, public.daily_counters, public.orders, public.order_items,
             public.order_status_events, public.stripe_events to service_role;
grant usage on all sequences in schema public to service_role;

-- --------------------------------------------------------------- place_order
-- p_order: {type, customer_name, customer_email, customer_phone, pickup_at,
--           is_asap, notes, subtotal_cents, service_charge_cents, tax_cents,
--           tip_cents, total_cents, payment_method, marketing_opt_in}
-- p_items: [{menu_item_id, name, unit_price_cents, quantity, modifiers,
--            notes, prep_station, tax_exempt}]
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
  v_date := (now() at time zone v_tz)::date;

  insert into public.daily_counters as dc (location_id, business_date, last_value)
  values (p_location, v_date, 1)
  on conflict (location_id, business_date) do update set last_value = dc.last_value + 1
  returning dc.last_value into v_number;

  insert into public.customers as c (location_id, name, email, phone, marketing_opt_in, order_count, last_order_at)
  values (p_location, p_order ->> 'customer_name', p_order ->> 'customer_email',
          nullif(p_order ->> 'customer_phone', ''),
          coalesce((p_order ->> 'marketing_opt_in')::boolean, false), 1, now())
  on conflict (location_id, email) do update
     set name = excluded.name,
         phone = coalesce(excluded.phone, c.phone),
         marketing_opt_in = c.marketing_opt_in or excluded.marketing_opt_in,
         order_count = c.order_count + 1,
         last_order_at = now()
  returning c.id into v_customer;

  insert into public.orders (location_id, business_date, order_number, type, customer_id, customer_name,
                             customer_email, customer_phone, pickup_at, is_asap, notes, subtotal_cents,
                             service_charge_cents, tax_cents, tip_cents, total_cents, payment_method,
                             payment_status, tracking_token_hash)
  values (p_location, v_date, v_number, coalesce((p_order ->> 'type')::public.order_type, 'pickup'), v_customer,
          p_order ->> 'customer_name', p_order ->> 'customer_email', nullif(p_order ->> 'customer_phone', ''),
          (p_order ->> 'pickup_at')::timestamptz, coalesce((p_order ->> 'is_asap')::boolean, true),
          nullif(p_order ->> 'notes', ''),
          (p_order ->> 'subtotal_cents')::integer, coalesce((p_order ->> 'service_charge_cents')::integer, 0),
          (p_order ->> 'tax_cents')::integer, coalesce((p_order ->> 'tip_cents')::integer, 0),
          (p_order ->> 'total_cents')::integer, v_method,
          case v_method when 'card' then 'pending'::public.payment_status else 'unpaid'::public.payment_status end,
          p_token_hash)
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
revoke all on function public.place_order(uuid, jsonb, jsonb, bytea) from public, anon, authenticated;
grant execute on function public.place_order(uuid, jsonb, jsonb, bytea) to service_role;

-- ---------------------------------------------------------- payment updates
-- Called by the Stripe webhook (and the return-page sync). Idempotent:
-- returns true only when this call moved the order to "paid".
create or replace function public.mark_order_paid(p_payment_intent text, p_amount_cents integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_changed boolean;
begin
  update public.orders
     set payment_status = 'paid'
   where stripe_payment_intent_id = p_payment_intent
     and payment_status in ('pending', 'failed')
     and total_cents = p_amount_cents
  returning true into v_changed;
  return coalesce(v_changed, false);
end;
$$;

create or replace function public.mark_order_payment_failed(p_payment_intent text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_changed boolean;
begin
  update public.orders set payment_status = 'failed'
   where stripe_payment_intent_id = p_payment_intent and payment_status = 'pending'
  returning true into v_changed;
  return coalesce(v_changed, false);
end;
$$;
revoke all on function public.mark_order_paid(text, integer) from public, anon, authenticated;
revoke all on function public.mark_order_payment_failed(text) from public, anon, authenticated;
grant execute on function public.mark_order_paid(text, integer) to service_role;
grant execute on function public.mark_order_payment_failed(text) to service_role;

-- -------------------------------------------------------- public tracking
-- The only way a guest reads an order. Returns no internal ids, no email.
create or replace function public.get_order_tracking(p_token text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'order_number', o.order_number,
           'status', o.status,
           'type', o.type,
           'customer_first_name', split_part(o.customer_name, ' ', 1),
           'pickup_at', o.pickup_at,
           'is_asap', o.is_asap,
           'payment_method', o.payment_method,
           'payment_status', o.payment_status,
           'subtotal_cents', o.subtotal_cents,
           'service_charge_cents', o.service_charge_cents,
           'tax_cents', o.tax_cents,
           'tip_cents', o.tip_cents,
           'total_cents', o.total_cents,
           'created_at', o.created_at,
           'ready_at', o.ready_at,
           'items', (select coalesce(jsonb_agg(jsonb_build_object(
                              'name', oi.name, 'quantity', oi.quantity, 'modifiers', oi.modifiers,
                              'notes', oi.notes, 'line_total_cents', oi.line_total_cents) order by oi.sort), '[]'::jsonb)
                       from public.order_items oi where oi.order_id = o.id),
           'location', jsonb_build_object('name', l.name, 'phone', l.phone, 'address_line1', l.address_line1,
                                          'city', l.city, 'region', l.region, 'postal_code', l.postal_code,
                                          'timezone', l.timezone))
    from public.orders o
    join public.locations l on l.id = o.location_id
   where char_length(p_token) between 20 and 64
     and o.tracking_token_hash = sha256(convert_to(p_token, 'UTF8'))
$$;
revoke all on function public.get_order_tracking(text) from public;
grant execute on function public.get_order_tracking(text) to anon, authenticated, service_role;

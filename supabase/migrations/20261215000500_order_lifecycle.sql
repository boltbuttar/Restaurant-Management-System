-- Phase 3: order lifecycle, kitchen display, pickup board, live updates.
--
--   received -> accepted -> preparing -> ready -> picked_up (pickup) / served (dine-in)
--   ready -> preparing   kitchen "recall" (bumped by mistake)
--   any active state -> cancelled
--
-- Staff never update orders directly (no UPDATE grant). Every change goes
-- through the functions below, which check role, state and payment under a
-- row lock. src/domain/order-state.ts mirrors the table for the UI.

alter table public.orders add column ready_notified_at timestamptz;

-- Counter payments can now be handed back ("refunded") when an order is cancelled.
alter table public.orders drop constraint orders_check1;
alter table public.orders add constraint orders_counter_payment_check
  check (payment_method = 'card' or payment_status in ('unpaid', 'paid', 'refunded'));

-- ------------------------------------------------------------ live updates
-- Supabase Realtime Broadcast. Messages carry no customer data and clients
-- treat them only as "something changed, refetch": the snapshot always comes
-- from Postgres under RLS, so a lost or forged message can't show wrong data.
create or replace function app.broadcast(p_topic text, p_event text, p_payload jsonb, p_private boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if to_regprocedure('realtime.send(jsonb, text, text, boolean)') is null then return; end if;
  perform realtime.send(p_payload, p_event, p_topic, p_private);
exception when others then
  raise warning 'broadcast failed: %', sqlerrm; -- never block an order
end;
$$;
revoke all on function app.broadcast(text, text, jsonb, boolean) from public;

create or replace function app.orders_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_payload jsonb := jsonb_build_object('order_number', new.order_number, 'status', new.status);
begin
  if tg_op = 'UPDATE' and new.status = old.status and new.payment_status = old.payment_status then
    return null;
  end if;
  -- Staff screens ignore card orders until they are paid.
  if new.payment_method = 'counter' or new.payment_status not in ('pending', 'failed') or new.status = 'cancelled' then
    perform app.broadcast('ops:' || new.location_id, 'order', v_payload, true);
  end if;
  if tg_op = 'UPDATE' then
    if new.status <> old.status and (new.status in ('preparing', 'ready') or old.status in ('preparing', 'ready')) then
      perform app.broadcast('board:' || new.location_id, 'order', v_payload, false);
    end if;
    -- Topic is the SHA-256 of the guest's secret token: unguessable.
    perform app.broadcast('order:' || encode(new.tracking_token_hash, 'hex'), 'order',
                          jsonb_build_object('status', new.status), false);
  end if;
  return null;
end;
$$;
create trigger orders_broadcast after insert or update on public.orders
  for each row execute function app.orders_broadcast();

create or replace function app.order_items_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.broadcast('ops:' || o.location_id, 'item', jsonb_build_object('order_number', o.order_number), true)
     from public.orders o where o.id = new.order_id;
  return null;
end;
$$;
create trigger order_items_broadcast after update of kitchen_status on public.order_items
  for each row when (old.kitchen_status is distinct from new.kitchen_status)
  execute function app.order_items_broadcast();

-- Only active staff of the location may join its private "ops:" channel.
create or replace function app.can_join_ops(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_topic ~ '^ops:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
              then app.is_staff(substr(p_topic, 5)::uuid) else false end
$$;
revoke all on function app.can_join_ops(text) from public;
grant execute on function app.can_join_ops(text) to authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute $p$
      create policy ops_channel_staff_read on realtime.messages for select to authenticated
        using (extension = 'broadcast' and app.can_join_ops((select realtime.topic())))
    $p$;
  end if;
end $$;

-- -------------------------------------------------------- transition_order
create or replace function public.transition_order(p_order uuid, p_to public.order_status, p_reason text default null)
returns public.order_status
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  v_kitchen boolean;
  v_front   boolean;
  v_manager boolean;
  v_allowed boolean;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or not app.is_staff(o.location_id) then
    raise exception 'order not found' using errcode = '42501';
  end if;
  if o.status = p_to then return o.status; end if; -- two tablets tapped the same button

  v_manager := app.can(o.location_id, 'owner', 'manager');
  v_kitchen := v_manager or app.can(o.location_id, 'chef');
  v_front   := v_manager or app.can(o.location_id, 'waiter', 'cashier');

  v_allowed := case
    when o.status = 'received'  and p_to = 'accepted'  then v_kitchen or v_front
    when o.status = 'accepted'  and p_to = 'preparing' then v_kitchen
    when o.status = 'preparing' and p_to = 'ready'     then v_kitchen
    when o.status = 'ready'     and p_to = 'preparing' then v_kitchen
    when o.status = 'ready'     and p_to = 'picked_up' and o.type <> 'dine_in' then v_front
    when o.status = 'ready'     and p_to = 'served'    and o.type = 'dine_in'  then v_front
    -- Front staff may cancel before cooking starts; after that, or when money
    -- has to go back, it takes a manager.
    when p_to = 'cancelled' and o.status in ('received', 'accepted')
      then v_manager or (v_front and o.payment_status <> 'paid')
    when p_to = 'cancelled' and o.status in ('preparing', 'ready') then v_manager
    else null
  end;
  if v_allowed is null then
    raise exception 'illegal transition % -> %', o.status, p_to using errcode = 'P0001', detail = 'illegal_transition';
  elsif not v_allowed then
    raise exception 'role may not do this' using errcode = '42501';
  end if;

  if p_to <> 'cancelled' and o.payment_method = 'card' and o.payment_status <> 'paid' then
    raise exception 'card order is not paid' using errcode = 'P0001', detail = 'unpaid_card';
  end if;
  if p_to = 'picked_up' and o.payment_status <> 'paid' then
    raise exception 'take payment first' using errcode = 'P0001', detail = 'unpaid_counter';
  end if;
  if p_to = 'cancelled' and coalesce(btrim(p_reason), '') = '' then
    raise exception 'reason required' using errcode = 'P0001', detail = 'reason_required';
  end if;

  update public.orders
     set status        = p_to,
         accepted_at   = case when p_to = 'accepted' then now() else accepted_at end,
         preparing_at  = case when p_to = 'preparing' then coalesce(preparing_at, now()) else preparing_at end,
         ready_at      = case when p_to = 'ready' then now() when p_to = 'preparing' then null else ready_at end,
         completed_at  = case when p_to in ('picked_up', 'served') then now() else completed_at end,
         cancelled_at  = case when p_to = 'cancelled' then now() else cancelled_at end,
         -- Counter money is handed back in person, so cancelling records it.
         -- Card refunds are recorded once Stripe confirms them.
         payment_status = case when p_to = 'cancelled' and o.payment_method = 'counter' and o.payment_status = 'paid'
                               then 'refunded'::public.payment_status else payment_status end,
         cancel_reason = case when p_to = 'cancelled' then left(btrim(p_reason), 200) else cancel_reason end
   where id = o.id;

  if p_to = 'ready' then
    update public.order_items set kitchen_status = 'ready' where order_id = o.id and kitchen_status <> 'ready';
  end if;

  insert into public.order_status_events (order_id, from_status, to_status, actor_id)
  values (o.id, o.status, p_to, auth.uid());
  return p_to;
end;
$$;

-- Per-item progress on the kitchen screen. Touching the first item of an
-- accepted order starts the order.
create or replace function public.set_order_item_status(p_item uuid, p_status text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  if p_status not in ('queued', 'preparing', 'ready') then
    raise exception 'bad item status' using errcode = '23514';
  end if;
  select ord.* into o from public.orders ord
    join public.order_items oi on oi.order_id = ord.id
   where oi.id = p_item for update of ord;
  if o.id is null or not app.can(o.location_id, 'owner', 'manager', 'chef') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if o.status not in ('accepted', 'preparing') then
    raise exception 'order is %', o.status using errcode = 'P0001', detail = 'illegal_transition';
  end if;
  if o.status = 'accepted' and p_status <> 'queued' then
    perform public.transition_order(o.id, 'preparing');
  end if;
  update public.order_items set kitchen_status = p_status where id = p_item;
end;
$$;

create or replace function public.take_counter_payment(p_order uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or not app.can(o.location_id, 'owner', 'manager', 'cashier', 'waiter') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if o.payment_method <> 'counter' or o.status = 'cancelled' then
    raise exception 'not payable at the counter' using errcode = 'P0001', detail = 'not_payable';
  end if;
  update public.orders set payment_status = 'paid' where id = o.id and payment_status = 'unpaid';
end;
$$;

revoke all on function public.transition_order(uuid, public.order_status, text) from public, anon;
revoke all on function public.set_order_item_status(uuid, text) from public, anon;
revoke all on function public.take_counter_payment(uuid) from public, anon;
grant execute on function public.transition_order(uuid, public.order_status, text) to authenticated;
grant execute on function public.set_order_item_status(uuid, text) to authenticated;
grant execute on function public.take_counter_payment(uuid) to authenticated;

-- ------------------------------------------------------- server-only updates
-- Replaces the Phase 2 version: a payment that lands on an already cancelled
-- order is recorded but returns false, so no "confirmed" email goes out and
-- the server can refund it.
create or replace function public.mark_order_paid(p_payment_intent text, p_amount_cents integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_status public.order_status;
begin
  update public.orders
     set payment_status = 'paid'
   where stripe_payment_intent_id = p_payment_intent
     and payment_status in ('pending', 'failed')
     and total_cents = p_amount_cents
  returning status into v_status;
  return coalesce(v_status <> 'cancelled', false);
end;
$$;

create or replace function public.mark_order_refunded(p_payment_intent text, p_refunded_cents integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_refunded_cents <= 0 then return false; end if;
  update public.orders
     set payment_status = case when p_refunded_cents >= total_cents then 'refunded' else 'partially_refunded' end::public.payment_status
   where stripe_payment_intent_id = p_payment_intent
     and payment_status in ('paid', 'partially_refunded')
  returning id into v_id;
  return v_id is not null;
end;
$$;

-- Cleanup job: a card order nobody paid for. The caller cancels the Stripe
-- PaymentIntent first, so it can't be paid afterwards.
create or replace function public.cancel_abandoned_order(p_order uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_from public.order_status;
begin
  select status into v_from from public.orders
   where id = p_order and payment_method = 'card' and payment_status in ('pending', 'failed') and status = 'received'
   for update;
  if v_from is null then return false; end if;
  update public.orders
     set status = 'cancelled', payment_status = 'failed', cancelled_at = now(), cancel_reason = 'Payment not completed'
   where id = p_order;
  insert into public.order_status_events (order_id, from_status, to_status) values (p_order, v_from, 'cancelled');
  return true;
end;
$$;
revoke all on function public.mark_order_refunded(text, integer) from public, anon, authenticated;
revoke all on function public.cancel_abandoned_order(uuid) from public, anon, authenticated;
grant execute on function public.mark_order_refunded(text, integer) to service_role;
grant execute on function public.cancel_abandoned_order(uuid) to service_role;

-- --------------------------------------------------------------- snapshots
-- Kitchen snapshot in one round trip. SECURITY INVOKER: RLS decides.
create or replace function public.get_kitchen_orders(p_location uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'order_number', o.order_number, 'type', o.type, 'status', o.status,
           'customer_name', o.customer_name, 'notes', o.notes, 'pickup_at', o.pickup_at, 'is_asap', o.is_asap,
           'created_at', o.created_at, 'ready_at', o.ready_at,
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
$$;
revoke all on function public.get_kitchen_orders(uuid) from public, anon;
grant execute on function public.get_kitchen_orders(uuid) to authenticated;

-- Public pickup board: numbers only. No names, items or ids.
create or replace function public.get_pickup_board(p_location uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'preparing', coalesce(jsonb_agg(o.order_number order by o.pickup_at, o.order_number) filter (where o.status = 'preparing'), '[]'::jsonb),
    'ready',     coalesce(jsonb_agg(o.order_number order by o.ready_at desc) filter (where o.status = 'ready'), '[]'::jsonb))
    from public.orders o
   where o.location_id = p_location and o.type = 'pickup'
     and o.status in ('preparing', 'ready')
     and o.pickup_at > now() - interval '18 hours' -- forgotten orders drop off overnight
$$;
revoke all on function public.get_pickup_board(uuid) from public;
grant execute on function public.get_pickup_board(uuid) to anon, authenticated, service_role;

-- ------------------------------------------------------------ order numbers
-- Numbers now count per PICKUP day, not order day: otherwise a pre-order for
-- tomorrow (#1) could share the board with tomorrow's first order (#1).
-- Only the v_date line differs from the Phase 2 version; grants carry over.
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
  v_date := ((p_order ->> 'pickup_at')::timestamptz at time zone v_tz)::date; -- pickup day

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

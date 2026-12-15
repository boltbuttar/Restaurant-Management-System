-- =============================================================================
-- OPTIONAL demo data: about six weeks of invented orders, so the overview and
-- the reports have something to show. DEVELOPMENT PROJECTS ONLY: never run
-- this against a database that takes real orders.
--
-- Run it in the Supabase SQL editor after the seed. To remove it again:
--   delete from public.orders where notes = 'demo data';
-- =============================================================================
do $$
declare
  v_loc   uuid := '00000000-0000-4000-8000-000000000001';
  v_tz    text;
  v_day   date;
  v_n     integer;
  v_order uuid;
  v_at    timestamptz;
  v_sub   integer;
  v_tax   integer;
  v_card  boolean;
  v_dine  boolean;
  v_tip   integer;
begin
  if exists (select 1 from public.orders where notes = 'demo data') then
    raise notice 'demo orders already exist, nothing to do';
    return;
  end if;
  perform setseed(0.42);
  select timezone into v_tz from public.locations where id = v_loc;

  for d in reverse 42..1 loop
    v_day := (now() at time zone v_tz)::date - d;
    continue when not exists (select 1 from public.opening_hours where location_id = v_loc and weekday = extract(dow from v_day));
    v_n := 12 + floor(random() * 10)::int + case when extract(dow from v_day) in (5, 6) then 14 else 0 end;
    for n in 1..v_n loop
      -- Two humps: lunch around 12:30 and dinner around 18:45.
      v_at := (v_day + case when random() < 0.4 then interval '12 hours 30 minutes' else interval '18 hours 45 minutes' end
                     + (random() + random() - 1) * interval '100 minutes') at time zone v_tz;
      v_card := random() < 0.55;
      v_dine := random() < 0.4;
      insert into public.orders (location_id, business_date, order_number, type, status, customer_name, customer_email,
                                 pickup_at, is_asap, notes, subtotal_cents, tax_cents, tip_cents, total_cents, payment_method,
                                 payment_status, tracking_token_hash, accepted_at, preparing_at, ready_at, completed_at, created_at)
      values (v_loc, v_day, 1000 + n, case when v_dine then 'dine_in' else 'pickup' end::public.order_type,
              case when v_dine then 'served' else 'picked_up' end::public.order_status, 'Demo guest',
              case when not v_dine then 'demo@example.test' end, v_at + interval '20 minutes', true, 'demo data', 0, 0, 0, 0,
              case when v_card then 'card' else 'counter' end::public.payment_method, 'paid', sha256(gen_random_uuid()::text::bytea),
              v_at + interval '1 minute', v_at + interval '3 minutes', v_at + interval '9 minutes' + random() * interval '13 minutes',
              v_at + interval '30 minutes', v_at)
      returning id into v_order;

      insert into public.order_items (order_id, menu_item_id, name, unit_price_cents, quantity, line_total_cents, prep_station, kitchen_status)
      select v_order, i.id, i.name, i.price_cents, q, i.price_cents * q, i.prep_station, 'ready'
        from (select m.*, 1 + floor(random() * 1.5)::int as q
                from public.menu_items m
               where m.location_id = v_loc
               -- Earlier items in a category sell better.
               order by power(random(), 1.0 / (60.0 / (10 + m.sort))) desc
               limit 1 + floor(random() * 3)::int) i;

      select sum(line_total_cents) into v_sub from public.order_items where order_id = v_order;
      v_tax := round(v_sub * 0.0825);
      v_tip := case when v_card then round(v_sub * (array[0, 15, 18, 20])[1 + floor(random() * 4)::int] / 100.0) else 0 end;
      update public.orders set subtotal_cents = v_sub, tax_cents = v_tax, tip_cents = v_tip, total_cents = v_sub + v_tax + v_tip
       where id = v_order;
    end loop;
  end loop;
end $$;

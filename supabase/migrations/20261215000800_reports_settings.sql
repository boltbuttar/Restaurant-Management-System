-- Phase 6: reports, settings, email templates, blog and testimonials.

-- --------------------------------------------------------- refunded amounts
-- Reports need to know how much went back, not only that something did.
alter table public.orders add column refunded_cents integer not null default 0 check (refunded_cents >= 0);
update public.orders set refunded_cents = total_cents where payment_status = 'refunded';

create or replace function public.mark_order_refunded(p_payment_intent text, p_refunded_cents integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_refunded_cents <= 0 then return false; end if;
  -- Stripe sends the running total, and may send events out of order.
  update public.orders
     set refunded_cents = greatest(refunded_cents, least(p_refunded_cents, total_cents)),
         payment_status = case when greatest(refunded_cents, p_refunded_cents) >= total_cents
                               then 'refunded' else 'partially_refunded' end::public.payment_status
   where stripe_payment_intent_id = p_payment_intent
     and payment_status in ('paid', 'partially_refunded')
  returning id into v_id;
  return v_id is not null;
end;
$$;

-- ----------------------------------------------------------------- reports
-- What counts as a sale: an order that was paid and not cancelled, on its
-- business date (the pickup or serving day in the restaurant's time zone).
create or replace function app.is_sale(p_status public.order_status, p_payment public.payment_status) returns boolean
language sql immutable set search_path = '' as $$
  select p_status <> 'cancelled' and p_payment in ('paid', 'partially_refunded', 'refunded')
$$;

create or replace function app.sales_totals(p_location uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'orders', count(*),
    'gross_cents', coalesce(sum(subtotal_cents), 0),
    'discount_cents', coalesce(sum(discount_cents), 0),
    'net_cents', coalesce(sum(subtotal_cents - discount_cents), 0),
    'service_cents', coalesce(sum(service_charge_cents), 0),
    'tax_cents', coalesce(sum(tax_cents), 0),
    'tip_cents', coalesce(sum(tip_cents), 0),
    'total_cents', coalesce(sum(total_cents), 0),
    'refunded_cents', coalesce(sum(refunded_cents), 0))
    from public.orders
   where location_id = p_location and business_date between p_from and p_to and app.is_sale(status, payment_status)
$$;

-- Everything the overview and the reports page show, in one round trip.
create or replace function public.get_report(p_location uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := p_to - p_from + 1;
  v_tz text;
begin
  if not app.can(p_location, 'owner', 'manager') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_days is null or v_days < 1 or v_days > 366 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  select timezone into v_tz from public.locations where id = p_location;

  return (
    with sales as materialized (
      select * from public.orders o
       where o.location_id = p_location and o.business_date between p_from and p_to and app.is_sale(o.status, o.payment_status)
    ), lines as (
      select coalesce(i.menu_item_id::text, i.name) as k,
             (array_agg(i.name order by s.created_at desc))[1] as name,
             (array_agg(c.name))[1] as category,
             sum(i.quantity) as quantity, sum(i.line_total_cents) as cents
        from sales s join public.order_items i on i.order_id = s.id
        left join public.menu_items m on m.id = i.menu_item_id
        left join public.menu_categories c on c.id = m.category_id
       group by 1
    )
    select jsonb_build_object(
      'totals', app.sales_totals(p_location, p_from, p_to),
      'previous', app.sales_totals(p_location, p_from - v_days, p_from - 1),
      'by_day', (select jsonb_agg(jsonb_build_object('day', d::date, 'orders', coalesce(x.n, 0), 'net_cents', coalesce(x.net, 0)) order by d)
                   from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
                   left join (select business_date, count(*) n, sum(subtotal_cents - discount_cents) net from sales group by 1) x
                     on x.business_date = d::date),
      'by_type', (select coalesce(jsonb_agg(jsonb_build_object('key', type, 'orders', n, 'net_cents', net) order by net desc), '[]')
                    from (select type, count(*) n, sum(subtotal_cents - discount_cents) net from sales group by 1) t),
      'by_payment', (select coalesce(jsonb_agg(jsonb_build_object('key', payment_method, 'orders', n, 'total_cents', total) order by total desc), '[]')
                       from (select payment_method, count(*) n, sum(total_cents - refunded_cents) total from sales group by 1) t),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'category', category, 'quantity', quantity, 'cents', cents)
                                          order by cents desc, name), '[]')
                  from (select * from lines order by cents desc, name limit 500) t),
      -- When the kitchen was busy: the moment ordered, or the time the food was booked for.
      'hours', (select coalesce(jsonb_agg(jsonb_build_object('weekday', w, 'hour', h, 'orders', n)), '[]')
                  from (select extract(dow from t)::int w, extract(hour from t)::int h, count(*) n
                          from (select (case when is_asap then created_at else pickup_at end) at time zone v_tz as t from sales) a
                         group by 1, 2) b),
      'kitchen', (select jsonb_build_object(
                           'orders', count(*),
                           'median_minutes', round((percentile_cont(0.5) within group (order by m))::numeric, 1),
                           'p90_minutes', round((percentile_cont(0.9) within group (order by m))::numeric, 1))
                    from (select extract(epoch from ready_at - created_at) / 60 as m from sales
                           where is_asap and ready_at is not null) r),
      'cancelled', (select count(*) from public.orders o
                     where o.location_id = p_location and o.business_date between p_from and p_to and o.status = 'cancelled'
                       -- An abandoned card checkout never was an order.
                       and o.payment_status not in ('pending', 'failed')),
      'guests', (select jsonb_build_object(
                          'reservations', count(*) filter (where source <> 'walk_in' and status not in ('cancelled', 'no_show')),
                          'covers', coalesce(sum(party_size) filter (where source <> 'walk_in' and status not in ('cancelled', 'no_show')), 0),
                          'walk_ins', count(*) filter (where source = 'walk_in' and status in ('seated', 'completed')),
                          'walk_in_covers', coalesce(sum(party_size) filter (where source = 'walk_in' and status in ('seated', 'completed')), 0),
                          'no_shows', count(*) filter (where status = 'no_show'),
                          'cancelled', count(*) filter (where source <> 'walk_in' and status = 'cancelled'))
                   from public.reservations
                  where location_id = p_location
                    and starts_at >= (p_from::timestamp at time zone v_tz)
                    and starts_at < ((p_to + 1)::timestamp at time zone v_tz)))
  );
end;
$$;

revoke all on function app.is_sale(public.order_status, public.payment_status), app.sales_totals(uuid, date, date),
  public.get_report(uuid, date, date) from public, anon, authenticated;
grant execute on function public.get_report(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------- settings
-- SECURITY INVOKER: the owner-only (locations) and owner/manager (hours)
-- policies decide. Merging in the database means two people saving different
-- sections never overwrite each other.
-- Some US rates have three or four decimals (New York City: 8.875%), so a
-- basis point can have a fraction: 8.875% is 887.50.
alter table public.locations alter column tax_rate_bps type numeric(6, 2);

create or replace function public.save_settings(p_location uuid, p_settings jsonb, p_tax_bps numeric default null, p_service_bps integer default null)
returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if jsonb_typeof(p_settings) <> 'object' then raise exception 'bad settings' using errcode = '22023'; end if;
  update public.locations
     set settings = settings || p_settings,
         tax_rate_bps = coalesce(p_tax_bps, tax_rate_bps),
         service_charge_bps = coalesce(p_service_bps, service_charge_bps)
   where id = p_location;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
end;
$$;

create or replace function public.save_opening_hours(p_location uuid, p_hours jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not app.can(p_location, 'owner', 'manager') then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.opening_hours where location_id = p_location;
  insert into public.opening_hours (location_id, weekday, opens_at, closes_at)
  select p_location, (h ->> 'weekday')::smallint, (h ->> 'opens_at')::time, (h ->> 'closes_at')::time
    from jsonb_array_elements(p_hours) h;
end;
$$;
revoke all on function public.save_settings(uuid, jsonb, numeric, integer), public.save_opening_hours(uuid, jsonb) from public, anon;
grant execute on function public.save_settings(uuid, jsonb, numeric, integer), public.save_opening_hours(uuid, jsonb) to authenticated;

create trigger opening_hours_audit after insert or delete on public.opening_hours for each row execute function app.audit();
create trigger closures_audit after insert or update or delete on public.closures for each row execute function app.audit();

-- ----------------------------------------------------------- notifications
-- Only customised messages have a row; the defaults live in
-- src/domain/notifications.ts.
create table public.notification_templates (
  location_id uuid not null references public.locations (id) on delete cascade,
  kind        text not null check (kind ~ '^[a-z_]{3,40}$'),
  is_enabled  boolean not null default true,
  subject     text not null check (char_length(subject) between 1 and 120),
  heading     text not null check (char_length(heading) between 1 and 120),
  body        text not null check (char_length(body) between 1 and 1000),
  updated_at  timestamptz not null default now(),
  primary key (location_id, kind)
);
create trigger notification_templates_updated_at before update on public.notification_templates
  for each row execute function app.set_updated_at();
create trigger notification_templates_audit after insert or update or delete on public.notification_templates
  for each row execute function app.audit();

-- What was sent, so a full daily quota or a bad address doesn't go unnoticed.
-- No addresses or content: those stay with the order or reservation.
create table public.email_log (
  id          bigint generated always as identity primary key,
  location_id uuid not null references public.locations (id) on delete cascade,
  kind        text not null,
  status      text not null check (status in ('sent', 'failed', 'skipped')),
  error       text check (char_length(error) <= 300),
  created_at  timestamptz not null default now()
);
create index email_log_idx on public.email_log (location_id, created_at desc);

-- ----------------------------------------------------------------- content
create table public.blog_posts (
  id              uuid primary key default gen_random_uuid(),
  location_id     uuid not null references public.locations (id) on delete cascade,
  slug            text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  title           text not null check (char_length(title) between 1 and 120),
  excerpt         text not null check (char_length(excerpt) between 1 and 300),
  body            text not null check (char_length(body) between 1 and 30000),
  author          text check (char_length(author) <= 80),
  cover_path      text,
  cover_alt       text check (char_length(cover_alt) <= 200),
  published_at    timestamptz, -- null = draft, future = scheduled
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (location_id, slug)
);
create index blog_posts_published_idx on public.blog_posts (location_id, published_at desc) where published_at is not null;
create trigger blog_posts_updated_at before update on public.blog_posts for each row execute function app.set_updated_at();
create trigger blog_posts_audit after insert or update or delete on public.blog_posts for each row execute function app.audit();

create table public.testimonials (
  id           uuid primary key default gen_random_uuid(),
  location_id  uuid not null references public.locations (id) on delete cascade,
  quote        text not null check (char_length(quote) between 1 and 400),
  author       text not null check (char_length(author) between 1 and 80),
  source       text check (char_length(source) <= 60), -- "Google review", "Email"
  is_published boolean not null default false,
  sort         integer not null default 0,
  created_at   timestamptz not null default now()
);
create trigger testimonials_audit after insert or update or delete on public.testimonials for each row execute function app.audit();

-- --------------------------------------------------------------------- RLS
alter table public.notification_templates enable row level security;
alter table public.email_log enable row level security;
alter table public.blog_posts enable row level security;
alter table public.testimonials enable row level security;

create policy templates_manage on public.notification_templates for all to authenticated
  using (app.can(location_id, 'owner', 'manager')) with check (app.can(location_id, 'owner', 'manager'));
create policy email_log_read on public.email_log for select to authenticated using (app.can(location_id, 'owner', 'manager'));
create policy blog_public_read on public.blog_posts for select using (published_at <= now());
create policy blog_manage on public.blog_posts for all to authenticated
  using (app.can(location_id, 'owner', 'manager')) with check (app.can(location_id, 'owner', 'manager'));
create policy testimonials_public_read on public.testimonials for select using (is_published);
create policy testimonials_manage on public.testimonials for all to authenticated
  using (app.can(location_id, 'owner', 'manager')) with check (app.can(location_id, 'owner', 'manager'));

revoke all on public.notification_templates, public.email_log, public.blog_posts, public.testimonials from anon, authenticated;
grant select, insert, update, delete on public.notification_templates, public.blog_posts, public.testimonials to authenticated;
grant select on public.email_log to authenticated;
grant select on public.blog_posts, public.testimonials to anon;
grant all on public.notification_templates, public.email_log, public.blog_posts, public.testimonials to service_role;
grant usage on all sequences in schema public to service_role;

-- Customer search and history.
create index orders_customer_idx on public.orders (customer_id, created_at desc) where customer_id is not null;
create index reservations_customer_idx on public.reservations (customer_id, starts_at desc) where customer_id is not null;
create index customers_recent_idx on public.customers (location_id, last_order_at desc nulls last);

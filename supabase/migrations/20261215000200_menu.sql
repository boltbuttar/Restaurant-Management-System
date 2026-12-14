-- =============================================================================
-- 0200 menu: categories, items, modifiers (incl. combos), time-based pricing
-- =============================================================================
-- The menu is public information, so anyone may read it. Only owner/manager
-- edit it; chefs may "86" (toggle availability) through set_item_availability().
-- =============================================================================

-- Allowed tags. Keep in sync with src/domain/menu-tags.ts.
-- Allergens: the 9 major US food allergens (FALCPA + FASTER Act).
create or replace function app.allergen_list() returns text[]
language sql immutable as $$
  select array['milk','eggs','fish','shellfish','tree_nuts','peanuts','wheat','soy','sesame']
$$;
create or replace function app.dietary_tag_list() returns text[]
language sql immutable as $$
  select array['vegetarian','vegan','gluten_free','dairy_free','nut_free','halal','kosher','spicy']
$$;
create or replace function app.prep_station_list() returns text[]
language sql immutable as $$
  select array['kitchen','grill','fryer','cold','bar','dessert']
$$;

-- ---------------------------------------------------------------------------
-- Categories
-- ---------------------------------------------------------------------------
create table public.menu_categories (
  id             uuid primary key default gen_random_uuid(),
  location_id    uuid not null references public.locations (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 80),
  slug           text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  description    text check (char_length(description) <= 500),
  sort           integer not null default 0,
  is_active      boolean not null default true,
  -- Optional daily window, e.g. breakfast 07:00-11:00 (location time zone).
  available_from time,
  available_to   time,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (location_id, slug),
  check ((available_from is null) = (available_to is null)),
  check (available_from is null or available_from <> available_to)
);
create index menu_categories_location_sort_idx on public.menu_categories (location_id, sort);
create trigger menu_categories_updated_at before update on public.menu_categories
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Items. A combo/meal is an item with is_combo = true whose modifier groups
-- are the choices ("Choose a side", "Choose a drink").
-- ---------------------------------------------------------------------------
create table public.menu_items (
  id           uuid primary key default gen_random_uuid(),
  location_id  uuid not null references public.locations (id) on delete cascade,
  category_id  uuid not null references public.menu_categories (id) on delete restrict,
  name         text not null check (char_length(name) between 1 and 120),
  slug         text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  description  text check (char_length(description) <= 1000),
  price_cents  integer not null check (price_cents between 0 and 1000000),
  -- Storage key of the image, e.g. "<location>/<image>.webp". The uploader
  -- stores two variants next to it: "<location>/<image>-640.webp" and
  -- "<location>/<image>-1600.webp" (".jpg" where the browser can't encode WebP).
  image_path   text check (image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg)$'),
  image_alt    text check (char_length(image_alt) <= 200),
  is_available boolean not null default true,
  sort         integer not null default 0,
  allergens    text[] not null default '{}' check (allergens <@ app.allergen_list()),
  dietary_tags text[] not null default '{}' check (dietary_tags <@ app.dietary_tag_list()),
  calories     integer check (calories between 0 and 10000),
  is_combo     boolean not null default false,
  tax_exempt   boolean not null default false,
  prep_station text not null default 'kitchen' check (prep_station = any (app.prep_station_list())),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (location_id, slug)
);
create index menu_items_category_sort_idx on public.menu_items (category_id, sort);
create index menu_items_location_idx on public.menu_items (location_id);
create trigger menu_items_updated_at before update on public.menu_items
  for each row execute function app.set_updated_at();

-- An item must belong to a category of the same location.
create or replace function app.menu_item_location_check() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from public.menu_categories c
                  where c.id = new.category_id and c.location_id = new.location_id) then
    raise exception 'category % does not belong to location %', new.category_id, new.location_id
      using errcode = '23514';
  end if;
  return new;
end $$;
create trigger menu_items_location_check before insert or update of category_id, location_id
  on public.menu_items for each row execute function app.menu_item_location_check();

-- ---------------------------------------------------------------------------
-- Modifiers: groups (Size, Extras, Choose a side) and their options
-- ---------------------------------------------------------------------------
create table public.modifier_groups (
  id          uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  min_select  integer not null default 0 check (min_select >= 0),
  max_select  integer not null default 1 check (max_select >= 1),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (max_select >= min_select)
);
create index modifier_groups_location_idx on public.modifier_groups (location_id);
create trigger modifier_groups_updated_at before update on public.modifier_groups
  for each row execute function app.set_updated_at();

create table public.modifier_options (
  id                uuid primary key default gen_random_uuid(),
  group_id          uuid not null references public.modifier_groups (id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 80),
  price_delta_cents integer not null default 0 check (price_delta_cents between -100000 and 100000),
  is_available      boolean not null default true,
  sort              integer not null default 0
);
create index modifier_options_group_idx on public.modifier_options (group_id, sort);

create table public.menu_item_modifier_groups (
  item_id  uuid not null references public.menu_items (id) on delete cascade,
  group_id uuid not null references public.modifier_groups (id) on delete cascade,
  sort     integer not null default 0,
  primary key (item_id, group_id)
);
create index menu_item_modifier_groups_group_idx on public.menu_item_modifier_groups (group_id);

-- ---------------------------------------------------------------------------
-- Time-based menus: a schedule (e.g. Happy Hour Mon-Fri 3-6pm) overrides
-- the price of selected items while active.
-- ---------------------------------------------------------------------------
create table public.menu_schedules (
  id          uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  weekdays    smallint[] not null check (cardinality(weekdays) > 0 and weekdays <@ array[0,1,2,3,4,5,6]::smallint[]),
  start_time  time not null,
  end_time    time not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (start_time <> end_time)
);
create trigger menu_schedules_updated_at before update on public.menu_schedules
  for each row execute function app.set_updated_at();

create table public.schedule_prices (
  schedule_id uuid not null references public.menu_schedules (id) on delete cascade,
  item_id     uuid not null references public.menu_items (id) on delete cascade,
  price_cents integer not null check (price_cents between 0 and 1000000),
  primary key (schedule_id, item_id)
);
create index schedule_prices_item_idx on public.schedule_prices (item_id);

-- Audit menu changes (who changed which price, when).
create trigger menu_items_audit after insert or update or delete on public.menu_items
  for each row execute function app.audit();
create trigger menu_categories_audit after insert or update or delete on public.menu_categories
  for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.menu_categories            enable row level security;
alter table public.menu_items                 enable row level security;
alter table public.modifier_groups            enable row level security;
alter table public.modifier_options           enable row level security;
alter table public.menu_item_modifier_groups  enable row level security;
alter table public.menu_schedules             enable row level security;
alter table public.schedule_prices            enable row level security;

create policy menu_categories_read on public.menu_categories for select using (true);
create policy menu_categories_write on public.menu_categories for all
  using (app.can(location_id, 'owner', 'manager'))
  with check (app.can(location_id, 'owner', 'manager'));

create policy menu_items_read on public.menu_items for select using (true);
create policy menu_items_write on public.menu_items for all
  using (app.can(location_id, 'owner', 'manager'))
  with check (app.can(location_id, 'owner', 'manager'));

create policy modifier_groups_read on public.modifier_groups for select using (true);
create policy modifier_groups_write on public.modifier_groups for all
  using (app.can(location_id, 'owner', 'manager'))
  with check (app.can(location_id, 'owner', 'manager'));

create policy modifier_options_read on public.modifier_options for select using (true);
create policy modifier_options_write on public.modifier_options for all
  using (exists (select 1 from public.modifier_groups g
                  where g.id = group_id and app.can(g.location_id, 'owner', 'manager')))
  with check (exists (select 1 from public.modifier_groups g
                       where g.id = group_id and app.can(g.location_id, 'owner', 'manager')));

create policy item_groups_read on public.menu_item_modifier_groups for select using (true);
create policy item_groups_write on public.menu_item_modifier_groups for all
  using (exists (select 1 from public.menu_items i
                  where i.id = item_id and app.can(i.location_id, 'owner', 'manager')))
  with check (exists (select 1 from public.menu_items i
                        join public.modifier_groups g on g.id = group_id
                       where i.id = item_id
                         and g.location_id = i.location_id
                         and app.can(i.location_id, 'owner', 'manager')));

create policy menu_schedules_read on public.menu_schedules for select using (true);
create policy menu_schedules_write on public.menu_schedules for all
  using (app.can(location_id, 'owner', 'manager'))
  with check (app.can(location_id, 'owner', 'manager'));

create policy schedule_prices_read on public.schedule_prices for select using (true);
create policy schedule_prices_write on public.schedule_prices for all
  using (exists (select 1 from public.menu_schedules s
                  where s.id = schedule_id and app.can(s.location_id, 'owner', 'manager')))
  with check (exists (select 1 from public.menu_schedules s
                        join public.menu_items i on i.id = item_id
                       where s.id = schedule_id
                         and i.location_id = s.location_id
                         and app.can(s.location_id, 'owner', 'manager')));

grant select on public.menu_categories, public.menu_items, public.modifier_groups,
  public.modifier_options, public.menu_item_modifier_groups, public.menu_schedules,
  public.schedule_prices to anon, authenticated;
grant insert, update, delete on public.menu_categories, public.menu_items, public.modifier_groups,
  public.modifier_options, public.menu_item_modifier_groups, public.menu_schedules,
  public.schedule_prices to authenticated;
grant all on all tables in schema public to service_role;

-- ---------------------------------------------------------------------------
-- RPCs (SECURITY INVOKER unless noted: RLS still applies to the caller)
-- ---------------------------------------------------------------------------

-- Chef / manager / owner can mark an item sold out ("86") without full edit rights.
create or replace function public.set_item_availability(p_item_id uuid, p_available boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_location uuid;
begin
  select location_id into v_location from public.menu_items where id = p_item_id;
  if v_location is null then
    raise exception 'item not found' using errcode = 'P0002';
  end if;
  if not app.can(v_location, 'owner', 'manager', 'chef') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.menu_items set is_available = p_available where id = p_item_id;
end $$;
revoke all on function public.set_item_availability(uuid, boolean) from public, anon;
grant execute on function public.set_item_availability(uuid, boolean) to authenticated;

-- Drag-and-drop ordering: position in the array becomes the sort value.
create or replace function public.reorder_menu_categories(p_ids uuid[])
returns void language sql security invoker set search_path = '' as $$
  update public.menu_categories c set sort = o.ord * 10
    from unnest(p_ids) with ordinality as o(id, ord)
   where c.id = o.id
$$;

create or replace function public.reorder_menu_items(p_ids uuid[])
returns void language sql security invoker set search_path = '' as $$
  update public.menu_items i set sort = o.ord * 10
    from unnest(p_ids) with ordinality as o(id, ord)
   where i.id = o.id
$$;

-- Bulk price change by percent, rounded to the nearest `p_round_cents`
-- (e.g. 5 -> prices end in 0 or 5 cents). Never goes below zero.
create or replace function public.bulk_adjust_prices(p_ids uuid[], p_percent numeric, p_round_cents integer default 1)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_count integer;
begin
  if p_percent < -90 or p_percent > 500 then
    raise exception 'percent out of range' using errcode = '22003';
  end if;
  if p_round_cents not in (1, 5, 10, 25, 50, 100) then
    raise exception 'invalid rounding' using errcode = '22023';
  end if;
  update public.menu_items
     set price_cents = greatest(0,
           (round(price_cents * (1 + p_percent / 100.0) / p_round_cents) * p_round_cents)::integer)
   where id = any (p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Replace an item's modifier groups atomically (order = array order).
create or replace function public.set_item_modifier_groups(p_item_id uuid, p_group_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.menu_item_modifier_groups where item_id = p_item_id;
  insert into public.menu_item_modifier_groups (item_id, group_id, sort)
  select p_item_id, g.id, g.ord * 10
    from unnest(p_group_ids) with ordinality as g(id, ord);
end $$;

-- Replace a modifier group's options atomically. p_options is a JSON array of
-- {id?, name, price_delta_cents, is_available}; missing ids are deleted.
create or replace function public.save_modifier_options(p_group_id uuid, p_options jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.modifier_options o
   where o.group_id = p_group_id
     and o.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_options) e where e ->> 'id' is not null);

  insert into public.modifier_options as mo (id, group_id, name, price_delta_cents, is_available, sort)
  select coalesce((e ->> 'id')::uuid, gen_random_uuid()), p_group_id,
         e ->> 'name', coalesce((e ->> 'price_delta_cents')::integer, 0),
         coalesce((e ->> 'is_available')::boolean, true), (ord * 10)::integer
    from jsonb_array_elements(p_options) with ordinality as x(e, ord)
  on conflict (id) do update
    set name = excluded.name,
        price_delta_cents = excluded.price_delta_cents,
        is_available = excluded.is_available,
        sort = excluded.sort
    where mo.group_id = p_group_id;   -- never move an option between groups
end $$;

-- Replace a schedule's special prices atomically: p_prices = [{item_id, price_cents}]
create or replace function public.save_schedule_prices(p_schedule_id uuid, p_prices jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.schedule_prices where schedule_id = p_schedule_id;
  insert into public.schedule_prices (schedule_id, item_id, price_cents)
  select p_schedule_id, (e ->> 'item_id')::uuid, (e ->> 'price_cents')::integer
    from jsonb_array_elements(p_prices) e;
end $$;

-- CSV import, applied in ONE transaction (all rows or none).
-- Rows are validated in app code first (src/domain/menu-csv.ts); the database
-- constraints are the final guard. Upserts by (location, slug); categories are
-- created by name when missing. Returns {created, updated, categories_created}.
create or replace function public.import_menu_items(p_location_id uuid, p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  r                   jsonb;
  v_category_id       uuid;
  v_created           integer := 0;
  v_updated           integer := 0;
  v_categories_before integer;
  v_categories_after  integer;
  v_inserted          boolean;
begin
  select count(*) into v_categories_before from public.menu_categories where location_id = p_location_id;

  for r in select * from jsonb_array_elements(p_rows) loop
    select id into v_category_id from public.menu_categories
     where location_id = p_location_id and lower(name) = lower(r ->> 'category');
    if v_category_id is null then
      insert into public.menu_categories (location_id, name, slug, sort)
      values (p_location_id, r ->> 'category', r ->> 'category_slug',
              coalesce((select max(sort) + 10 from public.menu_categories where location_id = p_location_id), 0))
      returning id into v_category_id;
    end if;

    insert into public.menu_items as mi (location_id, category_id, name, slug, description, price_cents,
                                         is_available, allergens, dietary_tags, calories, tax_exempt,
                                         prep_station, sort)
    values (p_location_id, v_category_id, r ->> 'name', r ->> 'slug', nullif(r ->> 'description', ''),
            (r ->> 'price_cents')::integer, (r ->> 'is_available')::boolean,
            array(select jsonb_array_elements_text(r -> 'allergens')),
            array(select jsonb_array_elements_text(r -> 'dietary_tags')),
            nullif(r ->> 'calories', '')::integer, (r ->> 'tax_exempt')::boolean,
            r ->> 'prep_station', coalesce(nullif(r ->> 'sort', '')::integer, 0))
    on conflict (location_id, slug) do update
      set category_id = excluded.category_id, name = excluded.name, description = excluded.description,
          price_cents = excluded.price_cents, is_available = excluded.is_available,
          allergens = excluded.allergens, dietary_tags = excluded.dietary_tags,
          calories = excluded.calories, tax_exempt = excluded.tax_exempt,
          prep_station = excluded.prep_station, sort = excluded.sort
    returning (xmax = 0) into v_inserted;

    if v_inserted then v_created := v_created + 1; else v_updated := v_updated + 1; end if;
  end loop;

  select count(*) into v_categories_after from public.menu_categories where location_id = p_location_id;
  return jsonb_build_object('created', v_created, 'updated', v_updated,
                            'categories_created', v_categories_after - v_categories_before);
end $$;

revoke all on function public.reorder_menu_categories(uuid[]), public.reorder_menu_items(uuid[]),
  public.bulk_adjust_prices(uuid[], numeric, integer), public.set_item_modifier_groups(uuid, uuid[]),
  public.save_modifier_options(uuid, jsonb), public.save_schedule_prices(uuid, jsonb),
  public.import_menu_items(uuid, jsonb) from public, anon;
grant execute on function public.reorder_menu_categories(uuid[]), public.reorder_menu_items(uuid[]),
  public.bulk_adjust_prices(uuid[], numeric, integer), public.set_item_modifier_groups(uuid, uuid[]),
  public.save_modifier_options(uuid, jsonb), public.save_schedule_prices(uuid, jsonb),
  public.import_menu_items(uuid, jsonb) to authenticated;

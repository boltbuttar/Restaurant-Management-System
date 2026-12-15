-- Guests can choose their own table when they book online.
--
-- The browser shows the floor with the tables free at the chosen time. The
-- choice is checked again here, and the EXCLUDE constraint on
-- reservation_tables still decides when two guests want the same table.

alter table public.reservations
  -- The guest picked this table, so staff know before they move the party.
  add column table_requested boolean not null default false;

drop function public.book_reservation(uuid, uuid, jsonb, bytea, integer);
create function public.book_reservation(p_location uuid, p_id uuid, p_data jsonb, p_token_hash bytea, p_max_covers integer,
                                        p_table uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.lock_bookings(p_location);
  -- Guests may only choose what is offered online and fits their party.
  if p_table is not null and not exists (
       select 1 from public.dining_tables t
        where t.id = p_table and t.location_id = p_location and t.is_active and t.is_bookable
          and (p_data ->> 'party_size')::integer between t.seats_min and t.seats_max) then
    raise exception 'table not offered' using errcode = 'P0001', detail = 'bad_table';
  end if;
  perform app.check_pacing(p_location, (p_data ->> 'starts_at')::timestamptz, (p_data ->> 'party_size')::integer, p_max_covers, null);
  perform app.write_reservation(p_location, p_id, p_data || '{"source": "web"}'::jsonb,
                                case when p_table is not null then array[p_table] end, true);
  update public.reservations set manage_token_hash = p_token_hash, table_requested = p_table is not null where id = p_id;
end;
$$;
revoke all on function public.book_reservation(uuid, uuid, jsonb, bytea, integer, uuid) from public, anon, authenticated;
grant execute on function public.book_reservation(uuid, uuid, jsonb, bytea, integer, uuid) to service_role;

-- The guest's page names the table only when the guest chose one.
create or replace function public.get_reservation(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'status', r.status, 'party_size', r.party_size, 'starts_at', r.starts_at,
    'guest_name', r.guest_name, 'notes', r.notes,
    'table', case when r.table_requested then (
       select string_agg(t.label, ' + ' order by t.label) || ', ' || min(t.area)
         from public.reservation_tables rt join public.dining_tables t on t.id = rt.table_id
        where rt.reservation_id = r.id) end)
    from public.reservations r
   where r.manage_token_hash = sha256(convert_to(p_token, 'UTF8'))
$$;

-- Same as before, plus what is needed to draw the floor. Still no guest data.
create or replace function public.get_booking_load(p_location uuid, p_from timestamptz, p_to timestamptz, p_ignore uuid default null)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tables', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'min', t.seats_min, 'max', t.seats_max,
                                                            'label', t.label, 'area', t.area, 'shape', t.shape,
                                                            'x', t.x, 'y', t.y, 'w', t.w, 'h', t.h)
                                         order by t.y, t.x)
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

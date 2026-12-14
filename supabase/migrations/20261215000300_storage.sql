-- =============================================================================
-- 0300 storage: public bucket for menu images
-- =============================================================================
-- Object path convention: "<location_id>/<image_id>-<width>.<webp|jpg>"
-- (the admin uploader writes a 640px and a 1600px variant of every image).
-- Guarded so this migration is a no-op on plain Postgres (local test DB),
-- where the Supabase `storage` schema does not exist.
-- =============================================================================
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'storage schema not present, skipping bucket setup';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('menu-images', 'menu-images', true, 2097152, array['image/webp', 'image/jpeg'])
  on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  -- Public read comes from the bucket being public (served by the CDN).
  -- Writes: owner/manager of the location named by the first path segment.
  create policy "menu images: managers upload" on storage.objects for insert to authenticated
    with check (
      bucket_id = 'menu-images'
      and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
      and app.can(((storage.foldername(name))[1])::uuid, 'owner', 'manager')
    );
  create policy "menu images: managers update" on storage.objects for update to authenticated
    using (
      bucket_id = 'menu-images'
      and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
      and app.can(((storage.foldername(name))[1])::uuid, 'owner', 'manager')
    );
  create policy "menu images: managers delete" on storage.objects for delete to authenticated
    using (
      bucket_id = 'menu-images'
      and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
      and app.can(((storage.foldername(name))[1])::uuid, 'owner', 'manager')
    );
end $$;

-- ITSCe · Bucket público de fotografías de edificios en Supabase Storage (idempotente).
-- Límite: 3 MB · Tipos permitidos: image/webp, image/jpeg, image/png.
-- Lectura pública (anon + authenticated); escritura exclusiva para usuarios autenticados.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'building-images',
  'building-images',
  true,
  3145728,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public             = excluded.public,
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

/* ---------- Políticas RLS sobre storage.objects ---------- */
drop policy if exists "building_images_select_public" on storage.objects;
create policy "building_images_select_public"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'building-images');

drop policy if exists "building_images_insert_auth" on storage.objects;
create policy "building_images_insert_auth"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'building-images');

drop policy if exists "building_images_update_auth" on storage.objects;
create policy "building_images_update_auth"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'building-images')
  with check (bucket_id = 'building-images');

drop policy if exists "building_images_delete_auth" on storage.objects;
create policy "building_images_delete_auth"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'building-images');

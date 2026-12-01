-- Bucket fno-media: cada uno escribe sólo en lo suyo.
--
-- Hasta ahora subir y borrar en fno-media estaba permitido a CUALQUIER usuario
-- con sesión, sin más condición que el bucket (ver 2026-08-31-solicitudes-
-- conversacion.sql). Un empleado con conocimientos técnicos podía, con la anon
-- key que viaja en el JavaScript, listar el bucket y borrar todas las fotos de
-- perfil, las imágenes de las novedades y eventos, y las fotos viejas de
-- Novedades Internas.
--
-- Ahora cada carpeta tiene su dueño, el mismo que ya tienen las pantallas:
--   fotos/<legajo>/…   el propio empleado, o Gestión de Personal (admin, rrhh)
--   novedades/…        quien publica comunicaciones (admin, comunicaciones)
--   eventos/…          ídem
--   registros/…        quien lleva la bitácora interna (admin, rrhh, novedades)
--   cualquier otra     sólo admin
--
-- La LECTURA no se toca: sigue pública a propósito, porque son las imágenes
-- que se muestran en el portal y en los mails.
--
-- Se cubren INSERT, UPDATE y DELETE: las fotos de perfil se suben con upsert
-- (reemplazar perfil.jpg), y eso necesita UPDATE además de INSERT.

-- El legajo de quien está logueado.
create or replace function public.fno_mi_empleado_id()
returns text
language sql
security definer
stable
set search_path = public
as $$
  select empleado_id::text from public.fno_users where auth_id = auth.uid() limit 1
$$;

-- ¿Puede quien está logueado escribir en esta ruta de fno-media?
create or replace function public.fno_puede_escribir_media(ruta text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select case split_part(ruta, '/', 1)
    when 'fotos'     then split_part(ruta, '/', 2) = public.fno_mi_empleado_id()
                          or public.fno_es_gestion_personal()
    when 'novedades' then public.fno_can_manage_novedades()
    when 'eventos'   then public.fno_can_manage_novedades()
    when 'registros' then public.fno_puede_novedades_internas()
    else exists (
      select 1 from public.fno_users where auth_id = auth.uid() and role = 'admin'
    )
  end
$$;

drop policy if exists "Allow uploads fno-media" on storage.objects;
drop policy if exists "Allow updates fno-media" on storage.objects;
drop policy if exists "Allow deletes fno-media" on storage.objects;

create policy "Allow uploads fno-media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fno-media' and public.fno_puede_escribir_media(name));

create policy "Allow updates fno-media" on storage.objects
  for update to authenticated
  using (bucket_id = 'fno-media' and public.fno_puede_escribir_media(name))
  with check (bucket_id = 'fno-media' and public.fno_puede_escribir_media(name));

create policy "Allow deletes fno-media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fno-media' and public.fno_puede_escribir_media(name));

-- Para verificar después (tiene que haber, para fno-media, estas tres más la
-- de lectura pública, y ninguna otra que escriba en el bucket sin condición):
--   select policyname, cmd, roles, qual, with_check from pg_policies
--   where schemaname = 'storage' and tablename = 'objects'
--     and (qual like '%fno-media%' or with_check like '%fno-media%')
--   order by policyname;

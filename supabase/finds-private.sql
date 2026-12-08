-- crottes.fr : toutes les photos analysées sont gardées en privé (auteur + fondateur), seules les publiées sont publiques
alter table public.finds alter column img_path drop not null;
alter table public.finds add column if not exists priv_path text check (char_length(priv_path) <= 200);
alter table public.finds alter column public set default false;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finds-private', 'finds-private', false, 600000, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 600000, allowed_mime_types = array['image/jpeg'];
drop policy if exists "privees ajout" on storage.objects;
create policy "privees ajout" on storage.objects for insert to authenticated
  with check (bucket_id = 'finds-private' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "privees lecture" on storage.objects;
create policy "privees lecture" on storage.objects for select to authenticated
  using (bucket_id = 'finds-private' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "privees suppression" on storage.objects;
create policy "privees suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'finds-private' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
select 'ok' as prive;

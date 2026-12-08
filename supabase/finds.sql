-- crottes.fr : galerie et carte des trouvailles du Crottoscope
create table if not exists public.finds (
  id uuid primary key default gen_random_uuid(),
  author uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  taken_at timestamptz,
  img_path text not null check (char_length(img_path) between 5 and 200),
  pos_mode text not null default 'approx' check (pos_mode in ('exact','approx','none')),
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  alt int,
  guess text not null default '' check (char_length(guess) <= 30),
  note text not null default '' check (char_length(note) <= 500),
  ai jsonb,
  cle jsonb,
  public boolean not null default true
);
create index if not exists finds_created on public.finds (created_at desc);
alter table public.finds enable row level security;

-- Position : arrondie à ~1 km en mode approximatif, effacée en mode caché.
-- Espèces sensibles (loup, lynx, ours, loutre) : jamais plus précis que ~10 km.
create or replace function public.finds_protect() returns trigger language plpgsql as $$
declare sp text := coalesce(new.ai->>'id','') || ',' || coalesce(new.guess,'');
begin
  if new.pos_mode = 'none' or new.lat is null or new.lon is null then
    new.lat := null; new.lon := null; new.alt := null; new.pos_mode := 'none';
  elsif sp ~ '(loup|lynx|ours|loutre)' then
    new.lat := round(new.lat::numeric, 1); new.lon := round(new.lon::numeric, 1); new.alt := null; new.pos_mode := 'approx';
  elsif new.pos_mode = 'approx' then
    new.lat := round(new.lat::numeric, 2); new.lon := round(new.lon::numeric, 2);
    new.alt := case when new.alt is null then null else (round(new.alt / 50.0) * 50)::int end;
  else
    new.lat := round(new.lat::numeric, 5); new.lon := round(new.lon::numeric, 5);
  end if;
  return new;
end $$;
drop trigger if exists finds_protect on public.finds;
create trigger finds_protect before insert or update on public.finds for each row execute function public.finds_protect();

-- Anti-déluge : 20 trouvailles par heure et par compte (admins exemptés)
create or replace function public.finds_deluge() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and (select count(*) from public.finds where author = auth.uid() and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Doucement : 20 trouvailles par heure maximum.';
  end if;
  return new;
end $$;
drop trigger if exists finds_deluge on public.finds;
create trigger finds_deluge before insert on public.finds for each row execute function public.finds_deluge();

drop policy if exists "finds lecture" on public.finds;
create policy "finds lecture" on public.finds for select using (public or author = auth.uid() or public.is_admin());
drop policy if exists "finds ajout" on public.finds;
create policy "finds ajout" on public.finds for insert to authenticated with check (author = auth.uid());
drop policy if exists "finds modif" on public.finds;
create policy "finds modif" on public.finds for update to authenticated using (author = auth.uid()) with check (author = auth.uid());
drop policy if exists "finds suppression" on public.finds;
create policy "finds suppression" on public.finds for delete to authenticated using (author = auth.uid() or public.is_admin());
grant select on public.finds to anon, authenticated;
grant insert, update, delete on public.finds to authenticated;

-- Photos : dossier public « finds », un sous-dossier par compte, JPEG de 600 Ko max
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finds', 'finds', true, 600000, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 600000, allowed_mime_types = array['image/jpeg'];
drop policy if exists "finds photos ajout" on storage.objects;
create policy "finds photos ajout" on storage.objects for insert to authenticated
  with check (bucket_id = 'finds' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "finds photos suppression" on storage.objects;
create policy "finds photos suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'finds' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "finds photos lecture" on storage.objects;
create policy "finds photos lecture" on storage.objects for select using (bucket_id = 'finds'); -- nécessaire pour pouvoir supprimer

alter publication supabase_realtime add table public.finds;
select 'ok' as finds;

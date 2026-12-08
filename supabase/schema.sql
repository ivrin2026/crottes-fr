-- crottes.fr : base Supabase du forum de la Crottosphère et du compteur anonyme.
-- À coller une fois dans Supabase > SQL Editor > Run. Le script peut être relancé sans dégât.

-- ---------- Administrateurs (le fondateur) ----------
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admins enable row level security;
drop policy if exists "admins lisibles par soi" on public.admins;
create policy "admins lisibles par soi" on public.admins for select using (user_id = auth.uid());

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------- Profils (pseudo) ----------
create table if not exists public.profiles (
  id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  pseudo text not null unique check (char_length(pseudo) between 2 and 30),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "profils publics" on public.profiles;
create policy "profils publics" on public.profiles for select using (true);
drop policy if exists "créer son profil" on public.profiles;
create policy "créer son profil" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "modifier son profil" on public.profiles;
create policy "modifier son profil" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Le titre du fondateur et ses variantes sont réservés
create or replace function public.pseudo_reserve() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if lower(regexp_replace(new.pseudo, '[^[:alpha:]]', '', 'g')) like '%grandcrottologue%'
     and not public.is_admin() then
    raise exception 'Ce pseudo est réservé au fondateur de la Crottosphère.';
  end if;
  return new;
end $$;
drop trigger if exists pseudo_reserve on public.profiles;
create trigger pseudo_reserve before insert or update on public.profiles
  for each row execute function public.pseudo_reserve();

-- ---------- Sujets et réponses ----------
create table if not exists public.topics (
  id bigint generated always as identity primary key,
  author uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  cat text not null default 'deb' check (cat in ('deb','id','trouv','anec','hors')),
  title text not null check (char_length(title) between 3 and 120),
  body text not null check (char_length(body) between 1 and 4000),
  img text check (img is null or (img like 'data:image/jpeg;base64,%' and char_length(img) < 300000)),
  created_at timestamptz not null default now()
);
create table if not exists public.replies (
  id bigint generated always as identity primary key,
  topic_id bigint not null references public.topics(id) on delete cascade,
  author uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists replies_topic on public.replies(topic_id, created_at);
create index if not exists topics_date on public.topics(created_at desc);

alter table public.topics enable row level security;
alter table public.replies enable row level security;
drop policy if exists "sujets publics" on public.topics;
create policy "sujets publics" on public.topics for select using (true);
drop policy if exists "publier un sujet" on public.topics;
create policy "publier un sujet" on public.topics for insert to authenticated with check (author = auth.uid());
drop policy if exists "supprimer un sujet" on public.topics;
create policy "supprimer un sujet" on public.topics for delete to authenticated using (author = auth.uid() or public.is_admin());
drop policy if exists "réponses publiques" on public.replies;
create policy "réponses publiques" on public.replies for select using (true);
drop policy if exists "répondre" on public.replies;
create policy "répondre" on public.replies for insert to authenticated with check (author = auth.uid());
drop policy if exists "supprimer une réponse" on public.replies;
create policy "supprimer une réponse" on public.replies for delete to authenticated using (author = auth.uid() or public.is_admin());

-- Anti-déluge : 5 sujets et 30 réponses par heure et par personne
create or replace function public.anti_deluge() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if public.is_admin() then return new; end if;
  if tg_table_name = 'topics' then
    select count(*) into n from public.topics where author = auth.uid() and created_at > now() - interval '1 hour';
    if n >= 5 then raise exception 'Doucement : 5 sujets par heure maximum.'; end if;
  else
    select count(*) into n from public.replies where author = auth.uid() and created_at > now() - interval '1 hour';
    if n >= 30 then raise exception 'Doucement : 30 réponses par heure maximum.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists anti_deluge on public.topics;
create trigger anti_deluge before insert on public.topics for each row execute function public.anti_deluge();
drop trigger if exists anti_deluge on public.replies;
create trigger anti_deluge before insert on public.replies for each row execute function public.anti_deluge();

-- ---------- Compteur anonyme (installations, ouvertures, visites) ----------
create table if not exists public.hits (
  day date not null default current_date,
  ev text not null,
  n integer not null default 0,
  primary key (day, ev)
);
alter table public.hits enable row level security;
drop policy if exists "stats pour le fondateur" on public.hits;
create policy "stats pour le fondateur" on public.hits for select using (public.is_admin());

create or replace function public.hit(ev text) returns void
language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
begin
  -- ev désigne ici le paramètre ; la colonne est écrite hits.ev
  if ev not in ('install','first_open','open_day','visit_day','ia') then return; end if;
  insert into public.hits(day, ev, n) values (current_date, ev, 1)
  on conflict on constraint hits_pkey do update set n = public.hits.n + 1;
end $$;
revoke all on function public.hit(text) from public;
grant execute on function public.hit(text) to anon, authenticated;

-- Temps réel pour le forum
do $$ begin
  begin alter publication supabase_realtime add table public.topics; exception when others then null; end;
  begin alter publication supabase_realtime add table public.replies; exception when others then null; end;
end $$;

-- ---------- Devenir fondateur ----------
-- Après votre première connexion par e-mail sur crottes.fr, remplacez l'adresse ci-dessous et lancez :
-- insert into public.admins(user_id) select id from auth.users where email = 'VOTRE@EMAIL' on conflict do nothing;

-- Qui a le badge « Fondateur » (lisible par tous, ne révèle que des identifiants)
create or replace function public.admin_ids() returns setof uuid
language sql stable security definer set search_path = public as $$ select user_id from public.admins $$;
grant execute on function public.admin_ids() to anon, authenticated;

-- Accès de l'API (les règles RLS ci-dessus décident ensuite qui voit et écrit quoi)
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.topics, public.replies to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant insert, delete on public.topics, public.replies to authenticated;
grant select on public.hits, public.admins to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- crottes.fr : compteur public « X crottologues sont passés par ici »
-- 'device' : envoyé une seule fois par navigateur (aucun identifiant stocké côté serveur)
create or replace function public.hit(ev text) returns void
language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
begin
  if ev not in ('install','first_open','open_day','visit_day','ia','device') then return; end if;
  insert into public.hits(day, ev, n) values (current_date, ev, 1)
  on conflict on constraint hits_pkey do update set n = public.hits.n + 1;
end $$;

-- Point de départ : les appareils déjà comptés avant ce compteur (premières visites du jour, au mieux)
insert into public.hits(day, ev, n)
select current_date, 'device', coalesce(max(n), 0) from public.hits where ev = 'visit_day'
on conflict on constraint hits_pkey do nothing;

create or replace function public.public_counts() returns json
language sql security definer set search_path = public stable as $$
  select json_build_object(
    'crottologues', coalesce((select sum(n) from public.hits where ev = 'device'), 0),
    'photos', coalesce((select sum(n) from public.hits where ev = 'ia'), 0));
$$;
revoke all on function public.public_counts() from public;
grant execute on function public.public_counts() to anon, authenticated;
select public.public_counts();

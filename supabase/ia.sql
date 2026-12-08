-- crottes.fr : limites de l'IA du Crottoscope (10 photos par appareil et par jour, 150 par jour au total)
create table if not exists public.ia_uses (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date,
  n int not null default 0,
  primary key (user_id, day)
);
alter table public.ia_uses enable row level security;

create or replace function public.ia_take() returns boolean
language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare k int; total int;
begin
  if auth.uid() is null then return false; end if;
  select coalesce(sum(n),0) into total from public.ia_uses where day = current_date;
  if total >= 150 then return false; end if;
  insert into public.ia_uses(user_id, day, n) values (auth.uid(), current_date, 1)
    on conflict (user_id, day) do update set n = public.ia_uses.n + 1
    returning public.ia_uses.n into k;
  if k > 10 then return false; end if;
  perform public.hit('ia');
  return true;
end $$;
revoke all on function public.ia_take() from public, anon;
grant execute on function public.ia_take() to authenticated;

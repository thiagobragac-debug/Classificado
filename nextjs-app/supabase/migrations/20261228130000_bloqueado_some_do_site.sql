-- Bloquear um vendedor não tirava os anúncios nem o perfil dele do site.
-- As policies consultavam user_secrets, mas essa consulta roda com as permissões de
-- quem visita, que só enxerga a própria linha: o bloqueio nunca era encontrado.
-- Reaplicável.
begin;

create or replace function public.vendedor_bloqueado(p_user_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.user_secrets us where us.id = p_user_id and us.is_blocked = true);
$$;
revoke execute on function public.vendedor_bloqueado(uuid) from public;
grant execute on function public.vendedor_bloqueado(uuid) to anon, authenticated, service_role;

drop policy if exists "Active ads are viewable by everyone" on public.ads;
create policy "Active ads are viewable by everyone" on public.ads for select to public
using (
  (status = 'active'::public.ad_status and not public.vendedor_bloqueado(user_id))
  or user_id = (select auth.uid())
  or (select public.is_admin())
);

drop policy if exists "Public profiles are viewable by everyone" on public.profiles;
create policy "Public profiles are viewable by everyone" on public.profiles for select to public
using (
  not public.vendedor_bloqueado(id)
  or id = (select auth.uid())
  or (select public.is_admin())
);

-- Os totais da home não passam pelas policies: precisam descontar por conta própria.
create or replace function public.get_category_counts()
returns table(category_id text, total bigint) language sql stable security definer set search_path to 'public' as $$
  select a.category_id, count(*) from ads a
   where a.status = 'active' and a.category_id is not null
     and not exists (select 1 from user_secrets us where us.id = a.user_id and us.is_blocked = true)
   group by a.category_id;
$$;

create or replace function public.get_country_counts()
returns table(country_name text, total bigint) language sql security definer set search_path to 'public' as $$
  select a.country, count(*) as total from ads a
   where a.status = 'active'
     and not exists (select 1 from user_secrets us where us.id = a.user_id and us.is_blocked = true)
   group by a.country order by total desc;
$$;

create or replace function public.get_platform_stats()
returns json language sql stable security definer set search_path to 'public' as $$
  select json_build_object(
    'total_ads',       count(*),
    'total_cities',    count(distinct city)    filter (where city <> ''),
    'total_countries', count(distinct country) filter (where country <> ''),
    'total_bovinos',   count(*)                filter (where category_id = 'cat-bovinos'),
    'total_machines',  count(*)                filter (where category_id = 'cat-maquinas'),
    'total_sellers',   (select count(*) from profiles p
                         where not exists (select 1 from user_secrets us where us.id = p.id and us.is_blocked = true)),
    'total_auctions',  (select count(*) from auctions where status in ('scheduled', 'live'))
  )
  from ads a
  where a.status = 'active'
    and not exists (select 1 from user_secrets us where us.id = a.user_id and us.is_blocked = true);
$$;

commit;

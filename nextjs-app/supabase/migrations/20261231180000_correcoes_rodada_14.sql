-- Correções da rodada 14. Aplicar ANTES de publicar o site; depois de publicado, aplicar a 20261231190000.

-- 1. Quem envia os documentos vê "em análise". A proteção do perfil desfazia, em silêncio, o que o gatilho
--    do pedido gravava (já tinha sido corrigido em 26/08 e voltou em 28/08). A exceção exige o pedido de verdade.
create or replace function public.protect_sensitive_profile_fields()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if auth.role() is null or auth.role() = 'service_role' or public.is_admin() then return new; end if;
  new.is_admin = old.is_admin;
  new.verified = old.verified;
  if not (new.kyc_status = 'pending' and old.kyc_status is distinct from 'approved'
          and exists (select 1 from public.verification_requests v where v.user_id = new.id and v.status = 'pending')) then
    new.kyc_status = old.kyc_status;
  end if;
  new.subscription_status = old.subscription_status;
  new.plan_id = old.plan_id;
  new.plan_expires_at = old.plan_expires_at;
  return new;
end $function$;
update public.profiles p set kyc_status = 'pending'
 where kyc_status is distinct from 'approved' and kyc_status is distinct from 'pending'
   and exists (select 1 from public.verification_requests v where v.user_id = p.id and v.status = 'pending');

-- 2. Denúncia pendente: só responde sobre um arquivo inteiro e da própria pessoa. Antes, o código de
--    qualquer vendedor bastava para saber se ele estava sendo analisado.
create or replace function public.arquivo_de_denuncia(p_nome text)
returns boolean language sql stable security definer set search_path to '' as $$
  select auth.uid()::text = any (string_to_array(p_nome, '/')) and p_nome ~ '/[^/]+\.[A-Za-z0-9]+$'
     and exists (select 1 from public.reports r where r.status = 'pending'
                  and position(p_nome in concat(r.ad_snapshot ->> 'images', ' ', r.ad_snapshot ->> 'video_url')) > 0);
$$;

-- 3. "Vencido" e "pausado" são situações de quem já esteve no ar: o dono não cria nem marca por conta própria.
--    Marcar como vencido deixava público um perfil nunca aprovado e soltava a fila de análise.
create or replace function public.guardar_situacao_do_anuncio()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null or auth.role() = 'service_role' or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' and new.status::text not in ('draft', 'pending') then
    raise exception 'ads: um anuncio novo comeca como rascunho ou em analise.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status::text = 'expired' and old.status::text <> 'expired' then
    raise exception 'ads: so o sistema marca um anuncio como vencido.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guardar_situacao_do_anuncio() from public, anon, authenticated;
drop trigger if exists guardar_situacao_do_anuncio on public.ads;
create trigger guardar_situacao_do_anuncio before insert or update on public.ads
  for each row execute function public.guardar_situacao_do_anuncio();

create or replace function public.perfil_visivel(p_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select not public.vendedor_bloqueado(p_id) and (
    exists (select 1 from public.ads a where a.user_id = p_id
             and (a.status in ('active', 'paused') or (a.status in ('pending', 'expired') and a.publicado_em is not null)))
    or exists (select 1 from public.messages m where m.sender_id = p_id and m.receiver_id = auth.uid())
    or exists (select 1 from public.messages m where m.receiver_id = p_id and m.sender_id = auth.uid()));
$$;

-- 4. Nome público: o de exibição, ou o completo quando não há outro. O completo deixa de ser público
--    na 20261231190000, quando o site no ar já não o pedir.
alter table public.profiles add column if not exists nome_publico text
  generated always as (coalesce(nullif(btrim(display_name), ''), name)) stored;
comment on column public.profiles.nome_publico is 'O único nome que visitantes e outros usuários leem. profiles.name é privado (ver meu_nome()).';
grant select (nome_publico) on public.profiles to anon, authenticated;
create or replace function public.meu_nome()
returns text language sql stable security definer set search_path to '' as $$
  select name from public.profiles where id = auth.uid();
$$;
revoke all on function public.meu_nome() from public, anon;
grant execute on function public.meu_nome() to authenticated;

-- As funções e visões que devolviam o nome completo passam a devolver o público (mesmo resto).
CREATE OR REPLACE FUNCTION public.get_localized_top_sellers(p_city text, p_state text, p_country text, p_limit integer DEFAULT 4)
 RETURNS TABLE(id uuid, slug text, name text, avatar_url text, verified boolean, active_ads bigint)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    p.id,
    p.slug,
    coalesce(nullif(btrim(p.display_name), ''), p.nome_publico),
    p.avatar_url,
    p.verified,
    count(a.id)::BIGINT AS active_ads
  FROM profiles p
  JOIN ads a ON a.user_id = p.id
  WHERE p.verified = true AND a.status = 'active'
  GROUP BY p.id, p.slug, p.nome_publico, p.display_name, p.avatar_url, p.verified, p.city, p.state, p.country
  ORDER BY
    CASE
      WHEN p_city IS NOT NULL AND p.city ILIKE p_city THEN 1
      WHEN p_state IS NOT NULL AND p.state ILIKE p_state THEN 2
      WHEN p_country IS NOT NULL AND p.country ILIKE p_country THEN 3
      ELSE 4
    END ASC,
    count(a.id) DESC
  LIMIT p_limit;
END;
$function$;
CREATE OR REPLACE FUNCTION public.search_ads(p_query text DEFAULT NULL::text, p_category text DEFAULT NULL::text, p_country text DEFAULT NULL::text, p_state text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_price_min numeric DEFAULT NULL::numeric, p_price_max numeric DEFAULT NULL::numeric, p_featured boolean DEFAULT NULL::boolean, p_cursor_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cursor_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 21)
 RETURNS TABLE(id uuid, title_pt text, description text, price numeric, currency text, category_id text, country text, state text, city text, location_text text, images text[], status text, featured boolean, views_count integer, created_at timestamp with time zone, user_id uuid, seller_name text, seller_verified boolean, rank real)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  select
    a.id, a.title_pt, a.description, a.price, a.currency,
    a.category_id, a.country, a.state, a.city, a.location_text, a.images,
    a.status::text, a.featured, a.views_count,
    a.created_at, a.user_id,
    p.nome_publico    as seller_name,
    p.verified as seller_verified,
    case when p_query is not null and p_query <> ''
      then ts_rank(a.search_vector, websearch_to_tsquery('portuguese', extensions.unaccent(p_query)))
      else 0
    end as rank
  from ads a
  left join profiles p on p.id = a.user_id
  where
    a.status = 'active'
    and (p_query is null or p_query = '' or
         a.search_vector @@ websearch_to_tsquery('portuguese', extensions.unaccent(p_query)) or
         a.title_pt ilike '%' || p_query || '%')
    and (p_category is null or a.category_id = p_category)
    and (p_country is null or extensions.unaccent(lower(a.country)) ilike extensions.unaccent(lower(p_country)))
    and (
      p_state is null or
      extensions.unaccent(lower(a.state)) ilike extensions.unaccent(lower(p_state)) or
      exists (
        select 1 from estados e
        where e.sigla = upper(a.state)
          and extensions.unaccent(lower(e.nome)) ilike extensions.unaccent(lower(p_state))
      )
    )
    and (p_city is null or extensions.unaccent(lower(a.city)) ilike extensions.unaccent(lower(p_city)))
    and (p_price_min is null or a.price >= p_price_min)
    and (p_price_max is null or a.price <= p_price_max)
    and (p_featured is null or a.featured = p_featured)
    and (p_cursor_created_at is null or p_cursor_id is null or
         (a.created_at, a.id) < (p_cursor_created_at, p_cursor_id))
  order by
    case when p_query is not null and p_query <> ''
      then ts_rank(a.search_vector, websearch_to_tsquery('portuguese', extensions.unaccent(p_query)))
      else 0
    end desc,
    a.featured desc,
    a.created_at desc,
    a.id desc
  limit p_limit;
$function$;
create or replace view public.top_sellers_view with (security_invoker=true) as
  select p.id, p.nome_publico as name, p.avatar_url, p.verified, count(a.id) as active_ads
    from public.profiles p join public.ads a on a.user_id = p.id
   where p.verified = true and a.status = 'active'::public.ad_status
   group by p.id order by count(a.id) desc limit 4;
create or replace view public.public_profiles with (security_invoker=true) as
  select id, nome_publico as name, avatar_url, country, state, city, bio, verified, ads_count, created_at from public.profiles;

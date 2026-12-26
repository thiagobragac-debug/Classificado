-- Achados do teste de usuario leigo/tecnico (2026-12-26).
-- APLICAR ANTES de publicar o codigo: a listagem passa a buscar em search_vector.

-- 1) Busca: search_vector ganha titulo em espanhol e passa a guardar
--    cidade/estado/pais/categoria com o mesmo radicalizador da consulta
--    ('portuguese'). Antes esses campos usavam 'simple' e "fazenda goias" dava 0.
create or replace function public.ads_search_vector_update()
 returns trigger
 language plpgsql
 set search_path to 'public', 'extensions'
as $function$
begin
  new.search_vector :=
    setweight(to_tsvector('portuguese', extensions.unaccent(coalesce(new.title_pt, '') || ' ' || coalesce(new.title_es, ''))), 'A') ||
    setweight(to_tsvector('portuguese', extensions.unaccent(replace(coalesce(new.category_id, ''), 'cat-', ''))), 'A') ||
    setweight(to_tsvector('portuguese', extensions.unaccent(coalesce(new.description, ''))), 'B') ||
    setweight(to_tsvector('portuguese', extensions.unaccent(coalesce(new.city, '') || ' ' || coalesce(new.state, '') || ' ' || coalesce(new.country, ''))), 'C');
  return new;
end;
$function$;

-- Recalcula os anuncios existentes (o gatilho acima preenche o valor).
update public.ads set search_vector = null;

-- 2) Home: numero real de cidades com anuncio ativo (era 120 fixo no codigo).
create or replace function public.contar_cidades_com_anuncio()
 returns integer
 language sql
 stable
 security invoker
 set search_path to ''
as $$
  select count(distinct (lower(extensions.unaccent(trim(city))), lower(coalesce(country, ''))))::integer
    from public.ads
   where status = 'active' and coalesce(trim(city), '') <> '';
$$;
revoke all on function public.contar_cidades_com_anuncio() from public;
grant execute on function public.contar_cidades_com_anuncio() to anon, authenticated, service_role;

-- 3) Leilao: a rotina so colocava 'live', nunca encerrava. Um leilao de
--    15/09/2026 seguia "AO VIVO" em dezembro. Encerra 48 h depois da data
--    marcada (folga para remate de dois dias).
create or replace function public.advance_scheduled_auctions()
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  update public.auction_events
     set status = 'live'
   where status = 'scheduled'
     and date <= now()
     and date > now() - interval '48 hours';

  update public.auction_events
     set status = 'closed'
   where status in ('live', 'scheduled')
     and date <= now() - interval '48 hours';
end;
$function$;

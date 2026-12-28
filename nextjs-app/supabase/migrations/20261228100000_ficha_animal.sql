-- Ficha do animal: registro, genealogia, avaliacao genetica e exames, em
-- anuncios e lotes de leilao. Os campos por especie vivem em
-- lib/ficha-animal.ts; aqui so um objeto JSON de tamanho limitado.
-- Aplicar ANTES de publicar o site: as consultas ja pedem a coluna.
-- Mudar a ficha de um anuncio ativo ja exige nova moderacao, porque
-- guard_ad_moderation compara a linha inteira.
alter table public.ads add column if not exists ficha_animal jsonb;
alter table public.ads_archive add column if not exists ficha_animal jsonb;
alter table public.auction_lots add column if not exists ficha_animal jsonb;

alter table public.ads drop constraint if exists ads_ficha_animal_valida;
alter table public.ads add constraint ads_ficha_animal_valida
  check (ficha_animal is null or (jsonb_typeof(ficha_animal) = 'object' and octet_length(ficha_animal::text) <= 6000));
alter table public.auction_lots drop constraint if exists auction_lots_ficha_animal_valida;
alter table public.auction_lots add constraint auction_lots_ficha_animal_valida
  check (ficha_animal is null or (jsonb_typeof(ficha_animal) = 'object' and octet_length(ficha_animal::text) <= 6000));

-- Igual a 20261226120000, com ficha_animal na copia para o arquivo.
create or replace function public.arquivar_anuncios_antigos(p_limite integer default 50)
 returns table(anuncio_id uuid, fotos_sem_uso text[])
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_ad public.ads%rowtype;
  v_guardar_fotos boolean;
begin
  -- cold_storage promete copiar as fotos para outro lugar, e essa cópia não
  -- existe: nesse modo elas ficam no Storage.
  select exists (select 1 from public.platform_settings
                  where key = 'retention_strategy' and value::text like '%cold_storage%')
    into v_guardar_fotos;

  for v_ad in
    select a.* from public.ads a
     where a.status in ('expired', 'deleted', 'rejected')
       and a.updated_at < now() - interval '180 days'
       and not exists (select 1 from public.messages m where m.ad_id = a.id)
       and not exists (select 1 from public.reports r where r.ad_id = a.id)
       and not exists (select 1 from public.transactions t where t.ad_id = a.id)
       and not exists (select 1 from public.auctions l where l.ad_id = a.id)
     order by a.updated_at
     limit least(greatest(coalesce(p_limite, 50), 1), 200)
     for update of a skip locked
  loop
    -- Com a linha travada ninguém mais cria mensagem para ela; confere de novo
    -- as que entraram entre a busca e a trava.
    continue when exists (select 1 from public.messages m where m.ad_id = v_ad.id)
               or exists (select 1 from public.reports r where r.ad_id = v_ad.id);

    -- Um anúncio com problema não impede os demais.
    begin
      insert into public.ads_archive (
        id, user_id, category_id, title_pt, title_es, description, price, currency,
        price_unit_pt, price_unit_es, negotiable, country, state, city, location_text,
        images, tags_pt, tags_es, status, featured, views_count, expires_at, created_at,
        updated_at, search_vector, video_url, condition, subcategory_id, purpose, slug,
        lat, lng, ficha_animal, archived_media_logs)
      values (
        v_ad.id, v_ad.user_id, v_ad.category_id, v_ad.title_pt, v_ad.title_es, v_ad.description, v_ad.price, v_ad.currency,
        v_ad.price_unit_pt, v_ad.price_unit_es, v_ad.negotiable, v_ad.country, v_ad.state, v_ad.city, v_ad.location_text,
        v_ad.images, v_ad.tags_pt, v_ad.tags_es, v_ad.status, v_ad.featured, v_ad.views_count, v_ad.expires_at, v_ad.created_at,
        v_ad.updated_at, v_ad.search_vector, v_ad.video_url, v_ad.condition, v_ad.subcategory_id, v_ad.purpose, v_ad.slug,
        v_ad.lat, v_ad.lng, v_ad.ficha_animal,
        jsonb_build_object('arquivado_em', now(), 'motivo', 'parado ha mais de 180 dias'));
      delete from public.ads where id = v_ad.id;
    exception when others then
      raise warning 'arquivar_anuncios_antigos: % nao arquivado: %', v_ad.id, sqlerrm;
      continue;
    end;

    anuncio_id := v_ad.id;
    fotos_sem_uso := case when v_guardar_fotos then '{}'::text[] else coalesce((
      select array_agg(distinct f)
        from unnest(v_ad.images) f
       where not exists (select 1 from public.ads o where o.images @> array[f])
         and not exists (select 1 from public.auction_lots l where l.image = f)), '{}'::text[]) end;
    return next;
  end loop;
end;
$function$;

revoke all on function public.arquivar_anuncios_antigos(integer) from public, anon, authenticated;
grant execute on function public.arquivar_anuncios_antigos(integer) to service_role;

notify pgrst, 'reload schema';

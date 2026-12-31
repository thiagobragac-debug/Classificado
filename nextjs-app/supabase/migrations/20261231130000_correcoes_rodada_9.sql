-- Rodada 9 (30/12/2026). Reaplicável. Aplicar ANTES de publicar o site: o site antigo funciona com ela.
begin;

-- 1. Fotos e vídeos novos precisam estar na pasta de quem anuncia, sem "?", "#" ou "%".
--    Aceitar o endereço de outra pessoa permitia mandar apagar a foto dela no arquivamento.
create or replace function public.guard_ad_media_urls()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_base text;
  v_url text;
  v_ok boolean;
begin
  if auth.uid() is null or auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  -- Endereco do proprio projeto, tirado do emissor da sessao
  -- (https://<ref>.supabase.co/auth/v1): vale igual em producao e staging.
  v_base := regexp_replace(coalesce(auth.jwt() ->> 'iss', ''), '/auth/v1/?$', '') || '/storage/v1/object/public/';
  if v_base !~ '^https://' then
    raise exception 'ads: nao foi possivel validar as midias desta sessao.' using errcode = '42501';
  end if;

  -- O que ja estava gravado continua valendo ao editar (fotos antigas).
  foreach v_url in array coalesce(new.images, '{}'::text[]) loop
    v_ok := v_url is not null and starts_with(v_url, v_base || 'ad-images/' || auth.uid() || '/') and v_url !~ '(\.\.|[[:space:]"''<>\\?#%])';
    if not v_ok and tg_op = 'UPDATE' then
      v_ok := coalesce(v_url = any (old.images), false);
    end if;
    if not v_ok then
      raise exception 'ads: as fotos precisam ser enviadas pelo site.' using errcode = '42501';
    end if;
  end loop;

  if coalesce(new.video_url, '') <> ''
     and (tg_op = 'INSERT' or new.video_url is distinct from old.video_url)
     and (new.video_url !~ ('^[^?#%]*/ad-videos/[A-Za-z0-9_-]+/' || auth.uid() || '/') or not starts_with(new.video_url, v_base || 'ad-videos/') or new.video_url ~ '(\.\.|[[:space:]"''<>\\?#%])') then
    raise exception 'ads: o video precisa ser enviado pelo site.' using errcode = '42501';
  end if;

  return new;
end;
$function$;

-- 2. O arquivamento só devolve para apagar o que é do próprio dono e ninguém mais usa, e agora o vídeo também.
drop function if exists public.arquivar_anuncios_antigos(integer);
create function public.arquivar_anuncios_antigos(p_limite integer default 50)
 returns table(anuncio_id uuid, fotos_sem_uso text[], video_sem_uso text)
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_ad public.ads%rowtype;
  v_guardar_fotos boolean;
  v_video text;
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
    -- Só sai do Storage o que está na pasta do próprio dono e ninguém mais usa. O endereço é
    -- comparado sem o "?": com ele, a foto de outra pessoa parecia sem uso e era apagada.
    fotos_sem_uso := case when v_guardar_fotos then '{}'::text[] else coalesce((
      select array_agg(distinct c.foto)
        from (select split_part(u, '?', 1) as foto from unnest(v_ad.images) u) c
       where split_part(c.foto, '/storage/v1/object/public/ad-images/', 2) like v_ad.user_id::text || '/%'
         and c.foto !~ '[#%]|\.\.'
         and not exists (select 1 from public.ads o cross join lateral unnest(o.images) i where split_part(i, '?', 1) = c.foto)
         and not exists (select 1 from public.auction_lots l
                          where split_part(l.image, '?', 1) = c.foto
                             or exists (select 1 from unnest(l.images) i where split_part(i, '?', 1) = c.foto))
         and not exists (select 1 from public.auction_events e where split_part(e.cover, '?', 1) = c.foto)
         and not exists (select 1 from public.eventos e where split_part(e.image, '?', 1) = c.foto)
         and not exists (select 1 from public.banners b where split_part(b.image_url, '?', 1) = c.foto)), '{}'::text[]) end;
    v_video := split_part(coalesce(v_ad.video_url, ''), '?', 1);
    video_sem_uso := case when not v_guardar_fotos
      and split_part(v_video, '/storage/v1/object/public/ad-videos/', 2) like '%/' || v_ad.user_id::text || '/%'
      and v_video !~ '[#%]|\.\.'
      and not exists (select 1 from public.ads o where split_part(o.video_url, '?', 1) = v_video)
      and not exists (select 1 from public.auction_lots l where split_part(l.video, '?', 1) = v_video)
      then v_video end;
    return next;
  end loop;
end;
$function$;

revoke all on function public.arquivar_anuncios_antigos(integer) from public, anon, authenticated;
grant execute on function public.arquivar_anuncios_antigos(integer) to service_role;


-- 3. Tamanho: o endereço de cada foto não tinha limite e pesava a listagem e o painel.
--    Maior valor real em 30/12/2026: 781 caracteres.
alter table public.ads drop constraint if exists ads_midias_tamanho;
alter table public.ads add constraint ads_midias_tamanho
  check (coalesce(octet_length(images::text), 0) <= 20000 and coalesce(length(video_url), 0) <= 1000);
alter table public.verification_requests drop constraint if exists verificacao_tamanho;
alter table public.verification_requests add constraint verificacao_tamanho
  check (coalesce(length(cpf_cnpj), 0) <= 20 and coalesce(length(document_front), 0) <= 500
    and coalesce(length(document_back), 0) <= 500 and coalesce(length(selfie), 0) <= 500);

-- 4. Perfil: qualquer visitante lia nome e cidade de todos os cadastrados. Agora só de quem
--    já anunciou e, para quem entrou, das pessoas com quem conversa.
create or replace function public.perfil_visivel(p_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select not public.vendedor_bloqueado(p_id) and (
    exists (select 1 from public.ads a where a.user_id = p_id and a.status in ('active', 'paused', 'expired'))
    or exists (select 1 from public.messages m where m.sender_id = p_id and m.receiver_id = auth.uid())
    or exists (select 1 from public.messages m where m.receiver_id = p_id and m.sender_id = auth.uid()));
$$;
revoke execute on function public.perfil_visivel(uuid) from public;
grant execute on function public.perfil_visivel(uuid) to anon, authenticated, service_role;
drop policy if exists "Public profiles are viewable by everyone" on public.profiles;
drop policy if exists "Perfis de anunciantes sao publicos" on public.profiles;
create policy "Perfis de anunciantes sao publicos" on public.profiles for select to public
using (id = (select auth.uid()) or (select public.is_admin()) or public.perfil_visivel(id));

-- 5. Conta bloqueada seguia vencendo o lote. O admin decide, ao bloquear, se anula os lances
--    dela nos leilões ao vivo.
create or replace function public.anular_lances_da_conta(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_lote record;
  v_atual numeric;
  v_n integer;
  v_lances integer := 0;
  v_lotes jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem anular lances.' using errcode = '42501';
  end if;
  -- Mesma trava de place_lot_bid_atomic: nenhum lance entra no meio da conta.
  for v_lote in
    select l.id, l.current_bid from public.auction_lots l join public.auction_events e on e.id = l.auction_id
     where e.status = 'live' and exists (select 1 from public.auction_lot_bids b where b.lot_id = l.id and b.user_id = p_user_id)
     order by l.id for update of l
  loop
    delete from public.auction_lot_bids where lot_id = v_lote.id and user_id = p_user_id;
    get diagnostics v_n = row_count;
    select max(amount) into v_atual from public.auction_lot_bids where lot_id = v_lote.id;
    update public.auction_lots set current_bid = v_atual where id = v_lote.id;
    -- Quem voltou a liderar precisa ser avisado de novo se for superado.
    update public.auction_lot_bids set outbid_notified_at = null where lot_id = v_lote.id and amount = v_atual;
    v_lances := v_lances + v_n;
    v_lotes := v_lotes || jsonb_build_object('lote', v_lote.id, 'lances', v_n, 'antes', v_lote.current_bid, 'depois', v_atual);
  end loop;
  if v_lances > 0 then
    perform public.log_admin_action('void_bids_of_account', 'user', p_user_id::text, jsonb_build_object('lotes', v_lotes));
  end if;
  return jsonb_build_object('success', true, 'lotes', jsonb_array_length(v_lotes), 'lances', v_lances);
end;
$function$;
revoke all on function public.anular_lances_da_conta(uuid) from public, anon;
grant execute on function public.anular_lances_da_conta(uuid) to authenticated;

-- 6. Registro de quem fez o quê: as telas do admin gravam direto nestas tabelas, sem passar por
--    log_admin_action. O registro nunca impede a ação.
create or replace function public.registrar_acao_admin()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_antes jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  v_depois jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_mudou jsonb;
begin
  if auth.uid() is null then return null; end if;
  -- Contadores e campos automáticos não são ação de ninguém. Segredos aparecem só como alterados.
  select jsonb_object_agg(c.k, case when c.k ~ '(hash|token|secret)' then '"***"'::jsonb
           else jsonb_build_array(left(v_antes ->> c.k, 200), left(v_depois ->> c.k, 200)) end)
    into v_mudou
    from (select jsonb_object_keys(v_antes || v_depois) k) c
   where v_antes -> c.k is distinct from v_depois -> c.k
     and coalesce(v_antes ->> c.k, v_depois ->> c.k) is not null
     and c.k <> all (array['id', 'created_at', 'updated_at', 'search_vector', 'views_count', 'current_bid', 'last_used_at']);
  if v_mudou is null or not public.is_admin() then return null; end if;
  insert into public.admin_audit_log (admin_id, action, target_type, target_id, details)
  values (auth.uid(), tg_table_name || '.' || lower(tg_op), tg_table_name, coalesce(v_depois ->> 'id', v_antes ->> 'id'), v_mudou);
  return null;
exception when others then
  raise warning 'registrar_acao_admin (%): %', tg_table_name, sqlerrm;
  return null;
end;
$function$;
revoke all on function public.registrar_acao_admin() from public, anon, authenticated;
do $do$
declare t text;
begin
  foreach t in array array['ads', 'auction_events', 'auction_lots', 'plans', 'coupons', 'api_keys', 'banners', 'eventos',
                           'categories', 'subcategories', 'testimonials', 'institutional_pages', 'reports'] loop
    execute format('drop trigger if exists zz_registrar_acao_admin on public.%I', t);
    execute format('create trigger zz_registrar_acao_admin after insert or update or delete on public.%I for each row execute function public.registrar_acao_admin()', t);
  end loop;
end $do$;

-- 7. Funções que nada usa.
drop function if exists public.can_post_ad(uuid);
drop function if exists public.get_localized_auctions(text, text, text, integer);
drop function if exists public.get_popular_tags(text, integer);
comment on column public.profiles.is_blocked is 'SEM USO: o bloqueio fica em user_secrets.is_blocked.';

notify pgrst, 'reload schema';
commit;

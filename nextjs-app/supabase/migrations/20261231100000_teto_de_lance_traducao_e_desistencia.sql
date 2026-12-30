-- 1. Lance: teto por lance menor. 2. Anúncios: tradução para o espanhol (description_es).
-- 3. Termos: desistência em 7 dias pelo painel.
-- Reaplicável. Aplicar ANTES do código (a página do anúncio lê description_es).
begin;

-- 1 ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.place_lot_bid_atomic(p_lot_id uuid, p_amount numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id   uuid := auth.uid();
  v_lot       record;
  v_bid_id    uuid;
  v_min_valid numeric;
  v_max_valid numeric;
  v_referencia numeric;
  v_teto_unico numeric;
begin
  if v_user_id is null then
    return jsonb_build_object('success', false, 'error', 'Não autenticado');
  end if;

  if not exists (select 1 from auth.users where id = v_user_id and email_confirmed_at is not null) then
    return jsonb_build_object('success', false, 'error', 'Confirme seu e-mail antes de dar lances.');
  end if;

  if public.usuario_bloqueado() then
    return jsonb_build_object('success', false, 'error', 'Sua conta está bloqueada e não pode dar lances.');
  end if;

  -- O telefone é repassado à leiloeira se a pessoa ganhar (Termos de Uso).
  if not exists (select 1 from user_secrets where id = v_user_id and length(regexp_replace(coalesce(phone_whatsapp, ''), '\D', '', 'g')) >= 8) then
    return jsonb_build_object('success', false, 'error', 'Cadastre seu telefone em Painel > Meu perfil antes de dar lances.');
  end if;

  if not is_valid_bid_amount(p_amount) or p_amount <> round(p_amount, 2) or p_amount > 100000000 then
    return jsonb_build_object('success', false, 'error', 'Valor do lance inválido.');
  end if;

  select l.*, e.status as event_status, e.accepts_bids as event_accepts_bids, e.step as event_step, e.ends_at as event_ends_at
    into v_lot
    from auction_lots l
    join auction_events e on e.id = l.auction_id
   where l.id = p_lot_id
     for update of l
     for share of e;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Lote não encontrado');
  end if;

  if v_lot.event_status <> 'live' then
    return jsonb_build_object('success', false, 'error', 'Este leilão não está ao vivo');
  end if;

  -- O encerramento automático roda a cada 5 minutos: a hora marcada vale já aqui.
  if v_lot.event_ends_at is not null and v_lot.event_ends_at <= now() then
    return jsonb_build_object('success', false, 'error', 'Este leilão já terminou.');
  end if;

  if coalesce(v_lot.event_accepts_bids, true) = false then
    return jsonb_build_object('success', false, 'error', 'Este leilão não está aceitando lances no momento');
  end if;

  if v_lot.current_bid is not null and exists (
    select 1 from auction_lot_bids b
     where b.lot_id = p_lot_id and b.user_id = v_user_id and b.amount = v_lot.current_bid
  ) then
    return jsonb_build_object('success', false, 'error', 'Você já tem o maior lance neste lote.');
  end if;

  -- Mesma conta de lib/lance-minimo.ts.
  v_min_valid := case
    when coalesce(v_lot.current_bid, 0) > 0 then v_lot.current_bid + greatest(coalesce(v_lot.event_step, 0), 0.01)
    else greatest(coalesce(v_lot.min_bid, 0), 0.01)
  end;
  if p_amount < v_min_valid then
    return jsonb_build_object(
      'success', false,
      'error', format('Lance deve ser de pelo menos %s', v_min_valid),
      'min_valid', v_min_valid
    );
  end if;

  -- Mesma conta de lanceMaximo (lib/leiloes/lance-minimo.ts): até metade a mais que o valor
  -- do lote, ou 10 incrementos, ou R$ 1.000, para poucos lances não dispararem o preço.
  v_max_valid := greatest(coalesce(v_lot.current_bid, 0), coalesce(v_lot.min_bid, 0));
  v_max_valid := round(greatest(
    case when v_max_valid > 0
      then v_max_valid + greatest(v_max_valid / 2, 10 * coalesce(v_lot.event_step, 0), 1000)
      else greatest(10000, 10 * coalesce(v_lot.event_step, 0))
    end,
    v_min_valid
  ), 2);

  -- Vários lances seguidos: em 10 minutos o lote chega no máximo ao triplo do que valia (ou
  -- 20 incrementos, ou R$ 5.000 a mais). Dali em diante cada lance sobe até 5%, sem nunca
  -- recusar o lance mínimo: quem quer comprar continua podendo cobrir.
  select max(b.amount) into v_referencia from auction_lot_bids b
   where b.lot_id = p_lot_id and b.created_at <= now() - interval '10 minutes';
  v_teto_unico := v_max_valid;
  v_referencia := greatest(coalesce(v_referencia, 0), coalesce(v_lot.min_bid, 0));
  v_max_valid := round(least(v_max_valid, greatest(
    case when v_referencia > 0
      then v_referencia + greatest(2 * v_referencia, 20 * coalesce(v_lot.event_step, 0), 5000)
      else greatest(30000, 20 * coalesce(v_lot.event_step, 0))
    end,
    coalesce(v_lot.current_bid, 0) * 1.05,
    v_min_valid
  )), 2);
  if p_amount > v_max_valid then
    return jsonb_build_object(
      'success', false,
      'error', format(case when v_max_valid < v_teto_unico
        then 'O preço deste lote subiu muito em poucos minutos. Lance deve ser de no máximo %s'
        else 'Lance deve ser de no máximo %s' end, v_max_valid),
      'max_valid', v_max_valid
    );
  end if;

  insert into auction_lot_bids (lot_id, user_id, amount)
  values (p_lot_id, v_user_id, p_amount)
  returning id into v_bid_id;

  -- winner_id nao e gravado: a tabela e publica (20261226110000).
  update auction_lots set current_bid = p_amount where id = p_lot_id;

  return jsonb_build_object('success', true, 'bid_id', v_bid_id, 'amount', p_amount);
exception when others then
  raise warning 'place_lot_bid_atomic falhou para lote %: %', p_lot_id, sqlerrm;
  return jsonb_build_object('success', false, 'error', 'Erro ao processar o lance. Tente novamente.');
end;
$function$;

-- 2 ---------------------------------------------------------------------------
alter table public.ads add column if not exists description_es text;

-- A tradução só é gravada pelo servidor: se o vendedor pudesse, o texto em espanhol iria ao ar
-- sem moderação. Mudou o original, a tradução antiga sai (a página volta ao português).
create or replace function public.guard_ad_traducao()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if tg_op = 'INSERT' then
    if current_user in ('anon', 'authenticated') then
      new.title_es := null;
      new.description_es := null;
    end if;
    return new;
  end if;
  if current_user in ('anon', 'authenticated') then
    new.title_es := old.title_es;
    new.description_es := old.description_es;
  end if;
  if (new.title_pt is distinct from old.title_pt or new.description is distinct from old.description)
     and new.title_es is not distinct from old.title_es and new.description_es is not distinct from old.description_es then
    new.title_es := null;
    new.description_es := null;
  end if;
  return new;
end;
$function$;
revoke all on function public.guard_ad_traducao() from public, anon, authenticated;
drop trigger if exists aa_guard_ad_traducao on public.ads;
create trigger aa_guard_ad_traducao before insert or update on public.ads
  for each row execute function public.guard_ad_traducao();

-- Gravar a tradução não é o vendedor mudando o anúncio.
create or replace function public.marcar_alteracao_do_anuncio()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
declare
  fora constant text[] := array['updated_at','views_count','search_vector','fts','featured','title_es','description_es'];
begin
  if (to_jsonb(new) - fora) is distinct from (to_jsonb(old) - fora) then
    new.updated_at := clock_timestamp();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$function$;

-- Quem busca em espanhol encontra também pela descrição traduzida.
create or replace function public.ads_search_vector_update()
 returns trigger
 language plpgsql
 set search_path to 'public', 'extensions'
as $function$
begin
  new.search_vector :=
    setweight(to_tsvector('portuguese', extensions.unaccent(coalesce(new.title_pt, '') || ' ' || coalesce(new.title_es, ''))), 'A') ||
    setweight(to_tsvector('portuguese', extensions.unaccent(replace(coalesce(new.category_id, ''), 'cat-', ''))), 'A') ||
    setweight(to_tsvector('portuguese', extensions.unaccent(coalesce(new.description, '') || ' ' || coalesce(new.description_es, ''))), 'B') ||
    setweight(to_tsvector('portuguese', extensions.unaccent(coalesce(new.city, '') || ' ' || coalesce(new.state, '') || ' ' || coalesce(new.country, ''))), 'C');
  return new;
end;
$function$;

-- 3 ---------------------------------------------------------------------------
update public.institutional_pages set
  content = replace(content, 'Basta pedir pelo e-mail contato@tauzeclass.com.br.', 'Basta usar o botão de desistência no painel, aba Assinatura, ou pedir pelo e-mail contato@tauzeclass.com.br.'),
  content_es = replace(content_es, 'Alcanza con pedirlo a contato@tauzeclass.com.br.', 'Alcanza con usar el botón de desistimiento en el panel, pestaña Suscripción, o pedirlo a contato@tauzeclass.com.br.')
where id = 'termos';

-- O admin pode criar evento sem coordenadas (a tela já dizia isso, o banco recusava).
alter table public.eventos alter column lat drop not null, alter column lng drop not null;

commit;

notify pgrst, 'reload schema';

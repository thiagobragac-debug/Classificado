-- Correções da rodada 6 (2026-12-29). Reaplicável. Pode entrar antes ou depois do código.
begin;

-- 1. Teto do lance: 10x o maior valor do lote (com piso, para lote sem lance inicial).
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

  if not is_valid_bid_amount(p_amount) or p_amount <> round(p_amount, 2) or p_amount > 100000000 then
    return jsonb_build_object('success', false, 'error', 'Valor do lance inválido.');
  end if;

  select l.*, e.status as event_status, e.accepts_bids as event_accepts_bids, e.step as event_step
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

  -- Mesma conta de lanceMaximo (lib/leiloes/lance-minimo.ts): um zero a mais, ou um
  -- lance de má-fé, travava o lote porque ninguém conseguia cobrir.
  v_max_valid := greatest(
    10 * greatest(coalesce(v_lot.current_bid, 0), coalesce(v_lot.min_bid, 0)),
    100 * coalesce(v_lot.event_step, 0),
    10000,
    v_min_valid
  );
  if p_amount > v_max_valid then
    return jsonb_build_object(
      'success', false,
      'error', format('Lance deve ser de no máximo %s', v_max_valid),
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

-- 2. O admin anula um lance dado por engano ou má-fé. O lance sai da tabela (o
--    lote volta ao maior que sobrou) e fica registrado na auditoria.
create or replace function public.anular_lance(p_bid_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_lot_id uuid;
  v_bid    public.auction_lot_bids%rowtype;
  v_antes  numeric;
  v_atual  numeric;
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem anular lances.' using errcode = '42501';
  end if;

  select lot_id into v_lot_id from public.auction_lot_bids where id = p_bid_id;
  -- Mesma trava de place_lot_bid_atomic: nenhum lance entra no meio da conta.
  select current_bid into v_antes from public.auction_lots where id = v_lot_id for update;
  delete from public.auction_lot_bids where id = p_bid_id returning * into v_bid;
  if v_bid.id is null then
    return jsonb_build_object('success', false, 'error', 'Lance não encontrado. Atualize a página.');
  end if;

  select max(amount) into v_atual from public.auction_lot_bids where lot_id = v_lot_id;
  update public.auction_lots set current_bid = v_atual where id = v_lot_id;
  -- Quem voltou a liderar precisa ser avisado de novo se for superado.
  update public.auction_lot_bids set outbid_notified_at = null where lot_id = v_lot_id and amount = v_atual;

  perform public.log_admin_action('void_bid', 'auction_lot', v_lot_id::text, jsonb_build_object(
    'bid_id', v_bid.id, 'user_id', v_bid.user_id, 'amount', v_bid.amount, 'bid_at', v_bid.created_at,
    'winner_notified_at', v_bid.winner_notified_at, 'current_bid_before', v_antes, 'current_bid_after', v_atual));

  return jsonb_build_object('success', true, 'current_bid', v_atual);
end;
$function$;
revoke all on function public.anular_lance(uuid) from public, anon;
grant execute on function public.anular_lance(uuid) to authenticated;

-- 3. Anúncio já enviado não volta a rascunho.
CREATE OR REPLACE FUNCTION public.guard_ad_moderation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'active'::public.ad_status then
      raise exception
        'ads: apenas moderacao pode ativar um anuncio. Envie para pending.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- 2026-12-25: o dono nao escolhe a validade nem a data de criacao.
  if auth.uid() is not null then
    new.expires_at := old.expires_at;
    new.created_at := old.created_at;
  end if;

  if old.status = 'deleted'::public.ad_status and new.status is distinct from 'deleted'::public.ad_status then
    raise exception
      'ads: um anuncio excluido nao pode ser reativado.'
      using errcode = '42501';
  end if;

  -- 2026-12-29: rascunho e so o anuncio que nunca foi enviado. Uma aba antiga
  -- gravava por cima e tirava do ar um anuncio ja aprovado.
  if new.status = 'draft'::public.ad_status and old.status is distinct from 'draft'::public.ad_status then
    raise exception
      'ads: um anuncio ja enviado nao volta a ser rascunho.'
      using errcode = '42501';
  end if;

  -- BRECHA FECHADA (2026-12-24): so um anuncio ATIVO pode ser pausado: assim
  -- 'paused' sempre significa 'ja foi aprovado'.
  if new.status = 'paused'::public.ad_status
     and old.status is distinct from 'active'::public.ad_status
     and old.status is distinct from 'paused'::public.ad_status then
    raise exception
      'ads: so e possivel pausar um anuncio ativo.'
      using errcode = '42501';
  end if;

  -- 2026-12-25: pausar, ou regravar um anuncio pausado, nao pode alterar o
  -- conteudo -- senao a reativacao logo abaixo publicaria a edicao sem
  -- moderacao.
  if new.status = 'paused'::public.ad_status then
    if (to_jsonb(new) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
       is distinct from
       (to_jsonb(old) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
    then
      raise exception
        'ads: editar um anuncio ao pausar (ou pausado) requer nova moderacao. Envie o status para pending.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.status = 'active'::public.ad_status and old.status = 'paused'::public.ad_status then
    if (to_jsonb(new) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
       is distinct from
       (to_jsonb(old) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
    then
      raise exception
        'ads: reativar e editar ao mesmo tempo requer nova moderacao. Salve a edicao separadamente.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.status = 'active'::public.ad_status and old.status is distinct from 'active'::public.ad_status then
    raise exception
      'ads: apenas moderacao pode ativar um anuncio. Envie para pending.'
      using errcode = '42501';
  end if;

  if old.status = 'active'::public.ad_status and new.status = 'active'::public.ad_status then
    if (to_jsonb(new) - array['updated_at','views_count','search_vector','fts','featured','expires_at'])
       is distinct from
       (to_jsonb(old) - array['updated_at','views_count','search_vector','fts','featured','expires_at'])
    then
      raise exception
        'ads: editar anuncio ativo requer nova moderacao. Envie o status para pending.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$function$;

-- 4. O selo vale para o nome conferido: trocou o nome, o selo sai e a pessoa
--    pode pedir nova verificação. Maiúsculas, acentos e espaços não contam.
create or replace function public.retirar_selo_ao_trocar_nome()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  norm constant text := '\s+';
begin
  if auth.role() is null or auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;
  if (old.verified or old.kyc_status = 'approved') and (
       lower(extensions.unaccent(regexp_replace(trim(coalesce(new.name, '')), norm, ' ', 'g')))
         is distinct from lower(extensions.unaccent(regexp_replace(trim(coalesce(old.name, '')), norm, ' ', 'g')))
    or lower(extensions.unaccent(regexp_replace(trim(coalesce(new.display_name, '')), norm, ' ', 'g')))
         is distinct from lower(extensions.unaccent(regexp_replace(trim(coalesce(old.display_name, '')), norm, ' ', 'g')))
  ) then
    new.verified := false;
    new.kyc_status := 'none';
  end if;
  return new;
end;
$function$;
revoke all on function public.retirar_selo_ao_trocar_nome() from public, anon, authenticated;
-- "zz": roda depois das travas que devolvem verified/kyc_status ao valor antigo.
drop trigger if exists zz_retirar_selo_ao_trocar_nome on public.profiles;
create trigger zz_retirar_selo_ao_trocar_nome before update on public.profiles
  for each row execute function public.retirar_selo_ao_trocar_nome();

-- 5. Localização aproximada: 1 casa decimal (cerca de 11 km). A tabela é lida por
--    qualquer visitante, e o ponto exato podia ser a casa da pessoa.
create or replace function public.aproximar_localizacao()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  new.lat := round(new.lat::numeric, 1)::double precision;
  new.lng := round(new.lng::numeric, 1)::double precision;
  return new;
end;
$function$;
revoke all on function public.aproximar_localizacao() from public, anon, authenticated;
drop trigger if exists aa_aproximar_localizacao on public.ads;
create trigger aa_aproximar_localizacao before insert or update on public.ads
  for each row execute function public.aproximar_localizacao();

-- Os já gravados. Sem os gatilhos: não é edição do dono e não pede nova análise.
alter table public.ads disable trigger user;
update public.ads set lat = round(lat::numeric, 1)::double precision, lng = round(lng::numeric, 1)::double precision
 where lat is distinct from round(lat::numeric, 1)::double precision or lng is distinct from round(lng::numeric, 1)::double precision;
alter table public.ads enable trigger user;
update public.ads_archive set lat = round(lat::numeric, 1)::double precision, lng = round(lng::numeric, 1)::double precision
 where lat is not null or lng is not null;

commit;

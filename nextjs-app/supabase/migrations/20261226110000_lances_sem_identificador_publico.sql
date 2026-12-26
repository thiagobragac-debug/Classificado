-- Decisao do dono (2026-12-26): quem deu cada lance deixa de ser publico. As
-- tabelas de lances e auction_lots.winner_id podiam ser lidas por qualquer
-- visitante, e o uuid leva ao perfil do vendedor na propria plataforma.
--
-- O valor do lance continua publico (current_bid). O vencedor passa a ser
-- obtido do lance de maior valor em auction_lot_bids, que so o proprio
-- licitante e o admin enxergam. A coluna winner_id continua existindo, vazia,
-- porque o site publicado e o app Android a pedem pelo nome: remove-la ou
-- negar a leitura faria a consulta inteira de lotes falhar.
--
-- Pode ser aplicada antes ou depois do codigo: ate o codigo novo entrar, so o
-- selo "Voce esta vencendo" e o nome do vencedor no admin deixam de aparecer.

drop policy if exists "Lances de lote são públicos" on public.auction_lot_bids;
drop policy if exists "Licitante e admin leem lances de lote" on public.auction_lot_bids;
create policy "Licitante e admin leem lances de lote" on public.auction_lot_bids
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "Bids are public" on public.auction_bids;
drop policy if exists "Licitante e admin leem lances" on public.auction_bids;
create policy "Licitante e admin leem lances" on public.auction_bids
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Definicao de producao, com a gravacao de winner_id retirada.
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
begin
  if v_user_id is null then
    return jsonb_build_object('success', false, 'error', 'Não autenticado');
  end if;

  if not exists (select 1 from auth.users where id = v_user_id and email_confirmed_at is not null) then
    return jsonb_build_object('success', false, 'error', 'Confirme seu e-mail antes de dar lances.');
  end if;

  if not is_valid_bid_amount(p_amount) then
    return jsonb_build_object('success', false, 'error', 'Valor do lance inválido.');
  end if;

  select l.*, e.status as event_status, e.accepts_bids as event_accepts_bids, e.step as event_step
    into v_lot
    from auction_lots l
    join auction_events e on e.id = l.auction_id
   where l.id = p_lot_id
     for update of l;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Lote não encontrado');
  end if;

  if v_lot.event_status <> 'live' then
    return jsonb_build_object('success', false, 'error', 'Este leilão não está ao vivo');
  end if;

  if coalesce(v_lot.event_accepts_bids, true) = false then
    return jsonb_build_object('success', false, 'error', 'Este leilão não está aceitando lances no momento');
  end if;

  v_min_valid := coalesce(v_lot.current_bid, v_lot.min_bid, 0) + greatest(coalesce(v_lot.event_step, 0), 0.01);
  if p_amount < v_min_valid then
    return jsonb_build_object(
      'success', false,
      'error', format('Lance deve ser de pelo menos %s', v_min_valid),
      'min_valid', v_min_valid
    );
  end if;

  insert into auction_lot_bids (lot_id, user_id, amount)
  values (p_lot_id, v_user_id, p_amount)
  returning id into v_bid_id;

  -- 2026-12-26: winner_id nao e mais gravado (a tabela e publica).
  update auction_lots set current_bid = p_amount where id = p_lot_id;

  return jsonb_build_object('success', true, 'bid_id', v_bid_id, 'amount', p_amount);
exception when others then
  raise warning 'place_lot_bid_atomic falhou para lote %: %', p_lot_id, sqlerrm;
  return jsonb_build_object('success', false, 'error', 'Erro ao processar o lance. Tente novamente.');
end;
$function$;

update public.auction_lots set winner_id = null where winner_id is not null;
update public.auctions set winner_id = null where winner_id is not null;

comment on column public.auction_lots.winner_id is
  'Sem uso desde 2026-12-26: tabela publica. O vencedor e o maior lance em auction_lot_bids.';

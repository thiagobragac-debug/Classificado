-- Lances em leilao: correcoes de 2026-12-26.
-- APLICAR ANTES de publicar o codigo: a pagina passa a ler organizer e
-- organizer_contact. O site publicado continua funcionando com ela aplicada.

-- 1) Quem organiza o leilao. O Tauze Class so divulga e registra lances.
alter table public.auction_events add column if not exists organizer text;
alter table public.auction_events add column if not exists organizer_contact text;
comment on column public.auction_events.organizer is 'Leiloeira ou organizador responsavel pelo leilao (publico).';
comment on column public.auction_events.organizer_contact is 'Contato publico da leiloeira ou organizador.';

-- 2) Regras do lance:
--    - o primeiro lance pode ser igual ao lance inicial (antes exigia inicial + incremento);
--    - quem ja tem o maior lance nao cobre a si mesmo;
--    - no maximo 2 casas decimais e teto de R$ 100 milhoes (erro de digitacao);
--    - bloqueado recebe mensagem clara (o gatilho ja recusava);
--    - trava o evento em modo compartilhado: encerrar e dar lance ao mesmo
--      tempo nao deixa entrar lance depois do encerramento.
create or replace function public.place_lot_bid_atomic(p_lot_id uuid, p_amount numeric)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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

-- 3) Aviso "seu lance foi superado" (app): lia auction_lots.winner_id, que
--    deixou de ser gravado em 20261226110000, e por isso nunca mais disparava.
create or replace function public.trg_notify_new_bid()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_anterior uuid;
begin
  select b.user_id into v_anterior
    from public.auction_lot_bids b
   where b.lot_id = new.lot_id and b.id <> new.id
   order by b.amount desc, b.created_at
   limit 1;

  if v_anterior is not null and v_anterior <> new.user_id then
    perform public.notify_push_dispatch('outbid', jsonb_build_object(
      'lot_id', new.lot_id,
      'previous_bidder_id', v_anterior,
      'new_bidder_id', new.user_id,
      'new_amount', new.amount
    ));
  end if;
  return new;
end;
$function$;
revoke all on function public.trg_notify_new_bid() from public, anon, authenticated;

-- 4) Quem esta com a pagina aberta passa a ver o leilao iniciar e encerrar.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'auction_events')
  then
    alter publication supabase_realtime add table public.auction_events;
  end if;
end $$;

-- Itens da rodada 7 do teste independente (30/12/2026).
-- Aplicar ANTES de publicar o site: as páginas de leilão leem auction_events.ends_at.
-- Pode ser reaplicada.

-- ─── 1. Tamanho dos textos de anúncio e perfil ───
-- O formulário limita, mas o banco aceitava título de 200 mil letras vindo direto da API.
alter table public.ads drop constraint if exists ads_textos_tamanho;
alter table public.ads add constraint ads_textos_tamanho check (
  char_length(title_pt) <= 150
  and char_length(coalesce(title_es, '')) <= 150
  and char_length(coalesce(description, '')) <= 10000
  and char_length(coalesce(price_unit_pt, '')) <= 100
  and char_length(coalesce(price_unit_es, '')) <= 100
  and char_length(coalesce(state, '')) <= 100
  and char_length(coalesce(city, '')) <= 150
  and char_length(coalesce(location_text, '')) <= 300
  and char_length(coalesce(condition, '')) <= 100
  and char_length(coalesce(purpose, '')) <= 100
  and char_length(coalesce(video_url, '')) <= 1000
  and cardinality(images) <= 60
  and pg_column_size(tags_pt) <= 8000
  and (tags_es is null or pg_column_size(tags_es) <= 8000));
alter table public.profiles drop constraint if exists profiles_textos_tamanho;
alter table public.profiles add constraint profiles_textos_tamanho check (
  char_length(name) <= 200
  and char_length(coalesce(display_name, '')) <= 200
  and char_length(coalesce(bio, '')) <= 5000
  and char_length(coalesce(state, '')) <= 100
  and char_length(coalesce(city, '')) <= 150
  and char_length(coalesce(avatar_url, '')) <= 1000
  and char_length(coalesce(banner_url, '')) <= 1000);

-- ─── 2. Anúncios em análise e rascunhos por conta ───
-- O limite do plano só conta os ativos: uma conta podia encher a fila da moderação.
create or replace function public.limitar_anuncios_em_analise()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_max integer;
  v_qtd integer;
begin
  if auth.role() is null or auth.role() = 'service_role' or public.is_admin() then return new; end if;
  if new.status::text not in ('pending', 'draft') then return new; end if;
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then return new; end if;

  select p.max_ads into v_max from public.user_secrets us join public.plans p on p.id::text = us.plan_id where us.id = new.user_id;
  v_max := greatest(coalesce(v_max, 0), 10);

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ad_quota:' || new.user_id::text, 0));
  select count(*) into v_qtd from public.ads where user_id = new.user_id and status = new.status and id <> new.id;
  if v_qtd >= v_max then
    raise exception 'Limite de % anuncios em analise atingido. Aguarde a revisao dos que voce ja enviou.', v_max using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.limitar_anuncios_em_analise() from public, anon, authenticated;
drop trigger if exists limitar_anuncios_em_analise on public.ads;
create trigger limitar_anuncios_em_analise before insert or update of status on public.ads
  for each row execute function public.limitar_anuncios_em_analise();

-- ─── 3. Contato com o vendedor: registro e teto diário ───
create table if not exists public.contatos_vendedor (
  user_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, seller_id)
);
create index if not exists contatos_vendedor_user_data_idx on public.contatos_vendedor (user_id, created_at);
create index if not exists contatos_vendedor_seller_idx on public.contatos_vendedor (seller_id);
alter table public.contatos_vendedor enable row level security;
revoke all on public.contatos_vendedor from public, anon, authenticated;
grant select, insert, update, delete on public.contatos_vendedor to service_role;
comment on table public.contatos_vendedor is 'Quem abriu o WhatsApp de qual vendedor. Libera a avaliação e limita a coleta de telefones. Só o servidor lê.';

create or replace function public.get_seller_phone(p_ad_id uuid)
returns text language plpgsql security definer set search_path to 'public' as $$
declare
  v_user_id uuid := auth.uid();
  v_seller  uuid;
  v_phone   text;
begin
  if v_user_id is null then return null; end if;
  if not public.check_rate_limit('get_seller_phone_' || v_user_id::text, 20, 60) then return null; end if;

  select us.id, us.phone_whatsapp into v_seller, v_phone
    from ads ad join user_secrets us on us.id = ad.user_id
   where ad.id = p_ad_id and ad.status = 'active' and us.is_blocked is not true;
  if coalesce(v_phone, '') = '' or v_seller = v_user_id then return v_phone; end if;

  -- 40 vendedores diferentes por dia: sobra para comprar, e não dá para copiar a base.
  if not exists (select 1 from contatos_vendedor c where c.user_id = v_user_id and c.seller_id = v_seller and c.created_at > now() - interval '24 hours')
     and (select count(*) from contatos_vendedor c where c.user_id = v_user_id and c.created_at > now() - interval '24 hours') >= 40 then
    raise exception 'limite_diario_de_contatos' using errcode = 'P0001';
  end if;
  insert into contatos_vendedor (user_id, seller_id) values (v_user_id, v_seller)
    on conflict (user_id, seller_id) do update set created_at = now();
  return v_phone;
end $$;
revoke all on function public.get_seller_phone(uuid) from public, anon;
grant execute on function public.get_seller_phone(uuid) to authenticated, service_role;

-- ─── 4. Só avalia quem falou com o vendedor ───
create or replace function public.ja_falou_com(p_seller_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.messages m
                  where (m.sender_id = (select auth.uid()) and m.receiver_id = p_seller_id)
                     or (m.receiver_id = (select auth.uid()) and m.sender_id = p_seller_id))
      or exists (select 1 from public.contatos_vendedor c where c.user_id = (select auth.uid()) and c.seller_id = p_seller_id);
$$;
revoke all on function public.ja_falou_com(uuid) from public, anon;
grant execute on function public.ja_falou_com(uuid) to authenticated, service_role;
drop policy if exists "So avalia quem falou com o vendedor" on public.seller_reviews;
create policy "So avalia quem falou com o vendedor" on public.seller_reviews
  as restrictive for insert to public with check (public.ja_falou_com(seller_id));

-- ─── 5. CPF/CNPJ: vale para quem provou ───
-- O índice único deixava qualquer conta gravar o CPF de outra pessoa e impedir a dona
-- de usá-lo. Agora só a conta com identidade conferida reserva o documento.
drop index if exists public.user_secrets_document_number_unique;
create index if not exists user_secrets_document_number_idx on public.user_secrets
  (regexp_replace(document_number, '\D', '', 'g')) where document_number is not null and document_number <> '';

create or replace function public.documento_de_conta_verificada(p_documento text, p_exceto uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select length(regexp_replace(coalesce(p_documento, ''), '\D', '', 'g')) > 0 and exists (
    select 1 from public.user_secrets us join public.profiles p on p.id = us.id
     where us.id <> p_exceto and p.kyc_status = 'approved'
       and us.document_number is not null and us.document_number <> ''
       and regexp_replace(us.document_number, '\D', '', 'g') = regexp_replace(p_documento, '\D', '', 'g'));
$$;
revoke all on function public.documento_de_conta_verificada(text, uuid) from public, anon, authenticated;
grant execute on function public.documento_de_conta_verificada(text, uuid) to service_role;

create or replace function public.recusar_documento_verificado()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_doc text;
begin
  if tg_table_name = 'profiles' then
    if new.kyc_status is distinct from 'approved' or old.kyc_status is not distinct from new.kyc_status then return new; end if;
    select document_number into v_doc from public.user_secrets where id = new.id;
  else
    if tg_op = 'UPDATE' and new.document_number is not distinct from old.document_number then return new; end if;
    v_doc := new.document_number;
  end if;
  if public.documento_de_conta_verificada(v_doc, new.id) then
    raise exception 'documento ja verificado em outra conta' using errcode = '23505';
  end if;
  return new;
end $$;
revoke all on function public.recusar_documento_verificado() from public, anon, authenticated;
drop trigger if exists recusar_documento_verificado on public.user_secrets;
create trigger recusar_documento_verificado before insert or update of document_number on public.user_secrets
  for each row execute function public.recusar_documento_verificado();
drop trigger if exists recusar_documento_verificado on public.profiles;
create trigger recusar_documento_verificado before update of kyc_status on public.profiles
  for each row execute function public.recusar_documento_verificado();

-- ─── 6. Término do leilão e telefone de quem dá lance ───
alter table public.auction_events add column if not exists ends_at timestamptz;
alter table public.auction_events drop constraint if exists auction_events_termino_depois_do_inicio;
alter table public.auction_events add constraint auction_events_termino_depois_do_inicio check (ends_at is null or ends_at > date);
comment on column public.auction_events.ends_at is 'Término previsto. Vazio: encerra sozinho 48 h depois do início.';

create or replace function public.advance_scheduled_auctions()
returns void language plpgsql security definer set search_path to '' as $$
begin
  update public.auction_events set status = 'live'
   where status = 'scheduled' and date <= now() and coalesce(ends_at, date + interval '48 hours') > now();
  update public.auction_events set status = 'closed'
   where status in ('live', 'scheduled') and coalesce(ends_at, date + interval '48 hours') <= now();
end $$;
revoke all on function public.advance_scheduled_auctions() from public, anon, authenticated;
grant execute on function public.advance_scheduled_auctions() to service_role;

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
revoke all on function public.place_lot_bid_atomic(uuid, numeric) from public, anon;
grant execute on function public.place_lot_bid_atomic(uuid, numeric) to authenticated, service_role;

-- ─── 7. Exclusão de conta a pedido (LGPD) ───
-- Apaga os dados pessoais e mantém só o que a lei manda guardar (cobranças, 5 anos) e
-- o histórico de lances, sem nome. Os arquivos são apagados pela rota do site.
create or replace function public.anonimizar_conta(p_user_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_email text;
begin
  if exists (select 1 from public.user_secrets where id = p_user_id and is_admin) then
    raise exception 'conta_de_administrador' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then raise exception 'conta_nao_encontrada' using errcode = 'P0001'; end if;
  if exists (select 1 from public.subscriptions where user_id = p_user_id and status in ('active', 'past_due', 'pending')) then
    raise exception 'assinatura_em_curso' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.auction_lot_bids b
               join public.auction_lots l on l.id = b.lot_id and l.current_bid = b.amount
               join public.auction_events e on e.id = l.auction_id
              where b.user_id = p_user_id and e.status = 'live') then
    raise exception 'maior_lance_em_leilao_ao_vivo' using errcode = 'P0001';
  end if;

  select email into v_email from auth.users where id = p_user_id;

  update public.transactions set ad_id = null where ad_id in (select id from public.ads where user_id = p_user_id);
  delete from public.ads where user_id = p_user_id;
  delete from public.ads_archive where user_id = p_user_id;
  delete from public.favorites where user_id = p_user_id;
  delete from public.seller_reviews where reviewer_id = p_user_id or seller_id = p_user_id;
  delete from public.contatos_vendedor where user_id = p_user_id or seller_id = p_user_id;
  delete from public.verification_requests where user_id = p_user_id;
  delete from public.user_verifications where user_id = p_user_id;
  delete from public.profile_secrets where id = p_user_id;
  update public.messages set content = '[mensagem removida: conta excluída]' where sender_id = p_user_id;
  if coalesce(v_email, '') <> '' then
    update public.contact_messages set name = 'Conta excluída', email = 'removido', phone = null, message = '[removida]', admin_reply = null
     where lower(email) = lower(v_email);
  end if;

  update public.user_secrets set
    email = null, document_number = null, document_type = null, zip_code = null, street = null, number = null,
    complement = null, neighborhood = null, kyc_doc_url = null, kyc_selfie_url = null, account_type = null,
    phone_whatsapp = null, plan = 'free', plan_id = null, is_blocked = true
   where id = p_user_id;
  update public.profiles set
    name = 'Conta excluída', display_name = null, avatar_url = null, banner_url = null, bio = null, state = null,
    city = null, verified = false, email_verified = false, phone_verified = false, whatsapp_verified = false,
    kyc_status = 'none', subscription_status = 'cancelled', plan_expires_at = null, is_blocked = true,
    slug = 'conta-excluida-' || p_user_id::text
   where id = p_user_id;

  delete from auth.sessions where user_id = p_user_id;
  delete from auth.mfa_factors where user_id = p_user_id;
  delete from auth.identities where user_id = p_user_id;
  update auth.users set
    email = 'excluida-' || p_user_id::text || '@conta.invalid', phone = null, encrypted_password = '',
    raw_user_meta_data = '{}'::jsonb, banned_until = now() + interval '100 years'
   where id = p_user_id;
end $$;
revoke all on function public.anonimizar_conta(uuid) from public, anon, authenticated;
grant execute on function public.anonimizar_conta(uuid) to service_role;

-- ─── 8. Limpeza diária ───
-- ad_view_debounce só serve por 30 minutos e nunca era limpa (54 mil linhas).
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('limpar-visitas-repetidas', '45 3 * * *', $c$delete from public.ad_view_debounce where viewed_at < now() - interval '2 days'$c$);
  end if;
end $$;

-- A API do Supabase passa a conhecer a coluna e a tabela novas na hora.
notify pgrst, 'reload schema';

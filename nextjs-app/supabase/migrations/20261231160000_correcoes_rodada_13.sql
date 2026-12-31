-- Correções da rodada 13 do teste independente (31/12/2026).
-- Arquivos do Storage, prova de denúncia, exclusão de conta, leilões, auditoria e busca do admin.
-- Reaplicável. Não apaga dado nenhum.
begin;

-- ─── 1. Storage: ninguém leva arquivo para a pasta de outra pessoa ───
-- O envio direto já era barrado, mas "mover" (UPDATE do nome) não. O site só envia e apaga.
drop policy if exists "Users can update own kyc docs" on storage.objects;
drop policy if exists "Usuários podem atualizar próprios banners" on storage.objects;
drop policy if exists "Usuários podem atualizar próprios vídeos" on storage.objects;
alter policy "Usuário atualiza próprias imagens" on storage.objects
  with check (public.is_admin() or (owner = auth.uid() and bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text));
-- Caminho usado pelo site: <pasta>/<id da pessoa>/<arquivo>.
alter policy "Usuários autenticados podem enviar vídeos" on storage.objects
  with check (bucket_id = 'ad-videos' and auth.role() = 'authenticated' and owner = auth.uid()
    and (storage.foldername(name))[2] = auth.uid()::text
    and (public.is_admin() or exists (select 1 from public.user_secrets us join public.plans p on p.id::text = us.plan_id
                                       where us.id = auth.uid() and p.has_video)));

-- O teto conta o que a própria pessoa enviou (ou o servidor, em nome dela).
create or replace function public.conta_no_teto_de_arquivos(p_user uuid, p_bucket text)
returns boolean language sql stable security definer set search_path to '' as $$
  with plano as (
    select max(p.max_ads) as anuncios, max(p.max_photos) as fotos
      from public.user_secrets us join public.plans p on p.id::text = us.plan_id::text where us.id = p_user)
  select (select count(*) from storage.objects o
           where o.bucket_id = p_bucket and (o.owner = p_user or (o.owner is null and p_user::text = any (storage.foldername(o.name)))))
         >= (select case p_bucket
                      -- Cada foto são dois arquivos; anúncios vendidos guardam as fotos por 180 dias.
                      when 'ad-images' then least(12000, greatest(600, coalesce(anuncios * fotos, 0) * 6))
                      when 'ad-videos' then coalesce(anuncios, 0) * 2 + 10
                      else 60 end from plano);
$$;

-- Documento em análise não pode ser trocado: o selo ficaria ligado a um arquivo que ninguém viu.
drop policy if exists "Trava kyc-docs apos aprovacao (delete)" on storage.objects;
drop policy if exists "Trava kyc-docs em analise ou aprovado (delete)" on storage.objects;
create policy "Trava kyc-docs em analise ou aprovado (delete)" on storage.objects as restrictive for delete
  using (bucket_id <> 'kyc-docs' or public.is_admin() or not exists (
    select 1 from public.verification_requests vr where vr.user_id = auth.uid() and vr.status in ('pending', 'approved')));
drop policy if exists "Trava kyc-docs apos aprovacao (update)" on storage.objects;
drop policy if exists "Trava kyc-docs em analise ou aprovado (update)" on storage.objects;
create policy "Trava kyc-docs em analise ou aprovado (update)" on storage.objects as restrictive for update
  using (bucket_id <> 'kyc-docs' or public.is_admin() or not exists (
    select 1 from public.verification_requests vr where vr.user_id = auth.uid() and vr.status in ('pending', 'approved')));

-- ─── 2. Denúncia guarda como o anúncio estava ───
alter table public.reports add column if not exists ad_snapshot jsonb;
comment on column public.reports.ad_snapshot is 'Anúncio como estava na hora da denúncia: o vendedor pode editar antes da análise.';
create or replace function public.guardar_anuncio_denunciado()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  select jsonb_build_object('title_pt', a.title_pt, 'description', a.description, 'price', a.price, 'currency', a.currency,
                            'images', a.images, 'video_url', a.video_url, 'city', a.city, 'state', a.state, 'updated_at', a.updated_at)
    into new.ad_snapshot from public.ads a where a.id = new.ad_id;
  return new;
end $$;
revoke all on function public.guardar_anuncio_denunciado() from public, anon, authenticated;
drop trigger if exists zz_guardar_anuncio_denunciado on public.reports;
create trigger zz_guardar_anuncio_denunciado before insert on public.reports
  for each row execute function public.guardar_anuncio_denunciado();

create or replace function public.arquivo_de_denuncia(p_nome text)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.reports r where r.status = 'pending'
                  and position(p_nome in concat(r.ad_snapshot ->> 'images', ' ', r.ad_snapshot ->> 'video_url')) > 0);
$$;
revoke all on function public.arquivo_de_denuncia(text) from public, anon, authenticated;
grant execute on function public.arquivo_de_denuncia(text) to authenticated, service_role;
drop policy if exists "Foto denunciada fica ate a analise" on storage.objects;
create policy "Foto denunciada fica ate a analise" on storage.objects as restrictive for delete to authenticated
  using (bucket_id not in ('ad-images', 'ad-videos') or public.is_admin() or not public.arquivo_de_denuncia(name));

-- ─── 3. Leilões ───
create or replace function public.telefone_valido(p_fone text)
returns boolean language sql immutable set search_path to '' as $$
  select length(d) >= 8 and d !~ '^(\d)\1+$' from (select regexp_replace(coalesce(p_fone, ''), '\D', '', 'g') d) x;
$$;
revoke all on function public.telefone_valido(text) from public, anon, authenticated;
grant execute on function public.telefone_valido(text) to authenticated, service_role;

create or replace function public.compromisso_com_leilao(p_user_id uuid)
returns text language sql stable security definer set search_path to '' as $$
  select case
    when exists (select 1 from public.auction_lot_bids b
                   join public.auction_lots l on l.id = b.lot_id and l.current_bid = b.amount
                   join public.auction_events e on e.id = l.auction_id
                  where b.user_id = p_user_id and e.status = 'live') then 'maior_lance_em_leilao_ao_vivo'
    -- A leiloeira recebe o contato do vencedor: 7 dias depois do aviso, ou 30 do fim se não houve aviso.
    when exists (select 1 from public.auction_lot_bids b
                   join public.auction_lots l on l.id = b.lot_id and l.current_bid = b.amount
                   join public.auction_events e on e.id = l.auction_id
                  where b.user_id = p_user_id and e.status = 'closed'
                    and case when b.winner_notified_at is null then coalesce(e.ends_at, e.date + interval '48 hours') > now() - interval '30 days'
                             else b.winner_notified_at > now() - interval '7 days' end) then 'venceu_leilao_recente'
  end;
$$;
revoke all on function public.compromisso_com_leilao(uuid) from public, anon, authenticated;
grant execute on function public.compromisso_com_leilao(uuid) to service_role;

-- A leiloeira recebe o telefone de quem ganha: ele não pode sumir enquanto a pessoa está na frente.
create or replace function public.manter_telefone_de_quem_lidera()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.phone_whatsapp is distinct from old.phone_whatsapp and not public.telefone_valido(new.phone_whatsapp)
     and public.compromisso_com_leilao(new.id) is not null then
    raise exception 'telefone_preso_ao_lance' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.manter_telefone_de_quem_lidera() from public, anon, authenticated;
drop trigger if exists manter_telefone_de_quem_lidera on public.user_secrets;
create trigger manter_telefone_de_quem_lidera before update of phone_whatsapp on public.user_secrets
  for each row execute function public.manter_telefone_de_quem_lidera();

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
  if not exists (select 1 from user_secrets where id = v_user_id and telefone_valido(phone_whatsapp)) then
    return jsonb_build_object('success', false, 'error', 'Cadastre seu telefone em Painel > Meu perfil antes de dar lances.');
  end if;

  if not is_valid_bid_amount(p_amount) or p_amount <> round(p_amount, 2) or p_amount > 100000000 then
    return jsonb_build_object('success', false, 'error', 'Valor do lance inválido.');
  end if;

  select l.*, e.status as event_status, e.accepts_bids as event_accepts_bids, e.step as event_step, coalesce(e.ends_at, e.date + interval '48 hours') as event_ends_at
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

  -- O encerramento automático roda a cada 5 minutos: a hora marcada (ou 48 h do início) vale já aqui.
  if v_lot.event_ends_at <= now() then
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

-- Quem deu lance em leilão cancelado antes de hoje não recebe o aviso agora. Só na criação da coluna.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'auction_lot_bids' and column_name = 'cancel_notified_at') then
    alter table public.auction_lot_bids add column cancel_notified_at timestamptz;
    update public.auction_lot_bids b set cancel_notified_at = now()
      from public.auction_lots l join public.auction_events e on e.id = l.auction_id
     where l.id = b.lot_id and e.status = 'cancelled';
  end if;
end $$;
comment on column public.auction_lot_bids.cancel_notified_at is 'Quando a pessoa foi avisada de que o leilão foi cancelado.';

-- O vencedor é avisado assim que o leilão termina; a rotina diária repete o que falhar.
create or replace function public.advance_scheduled_auctions()
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_com_lance int;
  v_seg text;
begin
  update public.auction_events set status = 'live'
   where status = 'scheduled' and date <= now() and coalesce(ends_at, date + interval '48 hours') > now();
  with fechados as (
    update public.auction_events set status = 'closed'
     where status in ('live', 'scheduled') and coalesce(ends_at, date + interval '48 hours') <= now()
    returning id)
  select count(*) into v_com_lance from fechados f
   where exists (select 1 from public.auction_lots l join public.auction_lot_bids b on b.lot_id = l.id where l.auction_id = f.id);
  if v_com_lance > 0 then
    begin
      select decrypted_secret into v_seg from vault.decrypted_secrets where name = 'cron_secret' limit 1;
      if coalesce(v_seg, '') <> '' then
        perform net.http_get(
          url := 'https://tauze-class.onrender.com/api/internal/notify-auction-winners',
          headers := jsonb_build_object('Authorization', 'Bearer ' || v_seg),
          timeout_milliseconds := 120000);
      end if;
    exception when others then
      raise warning 'aviso aos vencedores fica para a rotina diária: %', sqlerrm;
    end;
  end if;
end $$;

-- ─── 4. Exclusão de conta ───
CREATE OR REPLACE FUNCTION public.impedimento_exclusao(p_user_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when exists (select 1 from public.subscriptions where user_id = p_user_id and status = 'pending'
                  and gateway_subscription_id is null and created_at > now() - interval '15 minutes') then 'compra_em_andamento'
    -- Sair antes da análise apagaria a denúncia, o anúncio e a conversa: a prova da vítima.
    when exists (select 1 from public.reports r join public.ads a on a.id = r.ad_id
                  where a.user_id = p_user_id and r.status = 'pending'
                    -- Anônimo segura uma vez; depois de analisado, denunciar de novo sem se identificar não prende a conta.
                    and (r.reporter_id is not null or not exists (
                      select 1 from public.reports r2 join public.ads a2 on a2.id = r2.ad_id
                       where a2.user_id = p_user_id and r2.reporter_id is null and r2.status <> 'pending'
                         and r2.created_at > now() - interval '90 days'))) then 'denuncia_em_analise'
    else public.compromisso_com_leilao(p_user_id)
  end;
$function$;

CREATE OR REPLACE FUNCTION public.anonimizar_conta(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email text;
  v_motivo text;
  v_coluna text;
  v_fone text;
  v_alvos text[];
begin
  if exists (select 1 from public.user_secrets where id = p_user_id and is_admin) then
    raise exception 'conta_de_administrador' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then raise exception 'conta_nao_encontrada' using errcode = 'P0001'; end if;
  v_motivo := public.impedimento_exclusao(p_user_id);
  if v_motivo is null and exists (select 1 from public.subscriptions where user_id = p_user_id
       and (status in ('active', 'past_due') or (status = 'pending' and gateway_subscription_id is not null))) then
    v_motivo := 'assinatura_em_curso';
  end if;
  if v_motivo is not null then raise exception '%', v_motivo using errcode = 'P0001'; end if;
  -- Compra abandonada antes de chegar ao meio de pagamento.
  update public.subscriptions set status = 'expired' where user_id = p_user_id and status = 'pending' and gateway_subscription_id is null;

  select email into v_email from auth.users where id = p_user_id;
  select regexp_replace(coalesce(phone_whatsapp, ''), '\D', '', 'g') into v_fone from public.user_secrets where id = p_user_id;
  -- O registro de ações guarda os textos antigos (título, descrição, nome): fica só quem fez o quê.
  select array_agg(t) into v_alvos from (
    select p_user_id::text t union all select id::text from public.ads where user_id = p_user_id
    union all select id::text from public.ads_archive where user_id = p_user_id
    union all select id::text from public.verification_requests where user_id = p_user_id
    union all select id::text from public.seller_reviews where reviewer_id = p_user_id or seller_id = p_user_id) a;
  update public.admin_audit_log set details = '{"removido": "conta excluída"}'::jsonb
   where target_id = any (v_alvos) and target_type in ('ads', 'profiles', 'verification_requests', 'seller_reviews');
  update public.reports set ad_snapshot = null where ad_id in (select id from public.ads where user_id = p_user_id);

  update public.transactions set ad_id = null where ad_id in (select id from public.ads where user_id = p_user_id);
  -- A conversa é também de quem escreveu, e a denúncia é de quem denunciou: o anúncio ligado a elas
  -- fica, sem nenhum dado, em vez de levá-las junto.
  delete from public.favorites where ad_id in (select id from public.ads where user_id = p_user_id);
  delete from public.ads a where a.user_id = p_user_id
     and not exists (select 1 from public.messages m where m.ad_id = a.id)
     and not exists (select 1 from public.reports r where r.ad_id = a.id);
  update public.ads set
    status = 'deleted', featured = false, title_pt = 'Anúncio removido', title_es = 'Anuncio eliminado', description = null,
    description_es = null, price = null, price_unit_pt = null, price_unit_es = null, state = null, city = null, location_text = null,
    lat = null, lng = null, images = '{}', video_url = null, tags_pt = '{}', tags_es = null, ficha_animal = null,
    condition = null, purpose = null, rejection_reason = null, slug = 'removido-' || id::text
   where user_id = p_user_id;
  delete from public.ads_archive where user_id = p_user_id;
  delete from public.favorites where user_id = p_user_id;
  delete from public.seller_reviews where reviewer_id = p_user_id or seller_id = p_user_id;
  delete from public.contatos_vendedor where user_id = p_user_id or seller_id = p_user_id;
  delete from public.verification_requests where user_id = p_user_id;
  delete from public.user_verifications where user_id = p_user_id;
  delete from public.profile_secrets where id = p_user_id;
  update public.messages set content = '[mensagem removida: conta excluída]' where sender_id = p_user_id;
  update public.contact_messages set name = 'Conta excluída', email = 'removido', phone = null, subject = '[removido]', message = '[removida]', admin_reply = null
   where length(v_fone) >= 10 and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = right(v_fone, 10);
  if coalesce(v_email, '') <> '' then
    update public.contact_messages set name = 'Conta excluída', email = 'removido', phone = null, subject = '[removido]', message = '[removida]', admin_reply = null
     where lower(email) = lower(v_email);
    update public.admin_audit_log set details = details || '{"email": "[removido]"}'::jsonb
     where jsonb_typeof(details) = 'object' and lower(details->>'email') = lower(v_email);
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

  -- Troca de e-mail começada e códigos ainda não usados também trazem o endereço.
  if to_regclass('auth.one_time_tokens') is not null then
    execute 'delete from auth.one_time_tokens where user_id = $1' using p_user_id;
  end if;
  for v_coluna in select column_name from information_schema.columns
                   where table_schema = 'auth' and table_name = 'users'
                     and column_name in ('email_change', 'email_change_token_new', 'email_change_token_current', 'phone_change',
                                         'phone_change_token', 'recovery_token', 'confirmation_token') loop
    execute format('update auth.users set %I = '''' where id = $1 and coalesce(%I, '''') <> ''''', v_coluna, v_coluna) using p_user_id;
  end loop;
  delete from auth.sessions where user_id = p_user_id;
  delete from auth.mfa_factors where user_id = p_user_id;
  delete from auth.identities where user_id = p_user_id;
  update auth.users set
    email = 'excluida-' || p_user_id::text || '@conta.invalid', phone = null, encrypted_password = '',
    raw_user_meta_data = '{}'::jsonb, banned_until = now() + interval '100 years'
   where id = p_user_id;
end $function$;

-- ─── 5. Administração ───
-- Conta de administrador bloqueada perde os poderes na hora.
CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (
       select 1 from public.user_secrets
       where id = auth.uid() and is_admin = true and is_blocked is not true
     );
end;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_acao_admin()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_antes jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  v_depois jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_mudou jsonb;
begin
  if auth.uid() is null then return null; end if;
  -- O administrador mexendo no próprio perfil é uso comum do site.
  if tg_table_name = 'profiles' and v_depois ->> 'id' = auth.uid()::text then return null; end if;
  -- Contadores e campos automáticos não são ação de ninguém. Segredos aparecem só como alterados.
  select jsonb_object_agg(c.k, case when c.k ~ '(hash|token|secret|cpf|document|selfie)' or tg_table_name in ('contact_messages', 'platform_settings') then '"***"'::jsonb
           else jsonb_build_array(left(v_antes ->> c.k, 200), left(v_depois ->> c.k, 200)) end)
    into v_mudou
    from (select jsonb_object_keys(v_antes || v_depois) k) c
   where v_antes -> c.k is distinct from v_depois -> c.k
     and coalesce(v_antes ->> c.k, v_depois ->> c.k) is not null
     and c.k <> all (array['id', 'created_at', 'updated_at', 'search_vector', 'views_count', 'current_bid', 'last_used_at']);
  if v_mudou is null or not public.is_admin() then return null; end if;
  insert into public.admin_audit_log (admin_id, action, target_type, target_id, details)
  values (auth.uid(), tg_table_name || '.' || lower(tg_op), tg_table_name, coalesce(v_depois ->> 'id', v_antes ->> 'id', v_depois ->> 'key', v_antes ->> 'key'), v_mudou);
  return null;
exception when others then
  raise warning 'registrar_acao_admin (%): %', tg_table_name, sqlerrm;
  return null;
end;
$function$;

do $do$
declare t text;
begin
  foreach t in array array['subscriptions', 'profiles', 'seller_reviews', 'verification_requests'] loop
    execute format('drop trigger if exists zz_registrar_acao_admin on public.%I', t);
    execute format('create trigger zz_registrar_acao_admin after insert or update or delete on public.%I for each row execute function public.registrar_acao_admin()', t);
  end loop;
end $do$;

CREATE OR REPLACE FUNCTION public.pendencias_admin(p_desde timestamp with time zone, p_cobranca boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with itens as (
    select 'cadastro' as tipo, concat_ws(', ', coalesce(nullif(p.display_name, ''), p.name, 'Sem nome'), nullif(p.city, ''), nullif(p.state, '')) as titulo,
           p.created_at as quando, false as pendente
      from public.profiles p where p.created_at > p_desde
    union all
    select 'anuncio', a.title_pt, greatest(a.created_at, a.updated_at), true from public.ads a where a.status = 'pending'
    union all
    select 'denuncia', r.reason, r.created_at, true from public.reports r where r.status = 'pending'
    union all
    select 'verificacao', coalesce(p.name, 'Sem nome'), v.created_at, true
      from public.verification_requests v left join public.profiles p on p.id = v.user_id where v.status = 'pending'
    union all
    select 'contato', concat_ws(': ', c.name, c.subject), case when c.subject = 'Divulgar leilão' then null else c.created_at end, true
      from public.contact_messages c where c.resolved_at is null and c.replied_at is null
    union all
    select 'assinatura', coalesce(p.name, 'Sem nome'), l.pedido_em, true
      from public.liberacoes_assinatura l left join public.profiles p on p.id = l.user_id where l.decisao is null
    union all
    select 'desistencia', coalesce(p.name, 'Sem nome'), w.created_at, false
      from public.webhook_failures w left join public.profiles p on p.id::text = w.details->>'userId'
     where w.reason = 'withdraw_repeated' and w.created_at > p_desde
    union all
    -- Falhas em que há dinheiro ou acesso de cliente para acertar à mão.
    select 'cobranca', concat_ws(': ', coalesce(p.name, 'Assinatura ' || left(w.details->>'subscriptionId', 8)), case w.reason
             when 'plan_difference_refunded' then 'diferença de plano devolvida ou contestada, plano maior ainda ativo'
             when 'price_mismatch' then 'preço diferente entre a operadora e o site'
             when 'gateway_id_not_saved' then 'compra feita sem gravar o código da operadora'
             when 'entitlement_update_failed' then 'pagamento feito, plano não liberado'
             when 'plan_difference_unconfirmed' then 'diferença de plano talvez cobrada sem a troca'
             when 'plan_difference_not_marked' then 'diferença de plano usada e não marcada'
             when 'plan_price_update_failed' then 'plano trocado, preço antigo na operadora'
             when 'cancel_not_saved' then 'cancelada na operadora e não aqui'
             when 'withdraw_close_failed' then 'valor devolvido, plano não encerrado'
             when 'withdraw_refund_failed' then 'devolução em 7 dias não confirmada'
             when 'payment_on_superseded_subscription' then 'assinatura antiga cobrada depois da troca, valor a devolver'
             when 'replaced_subscription_cancel_failed' then 'assinatura antiga ainda ativa na operadora'
             when 'refund_cancel_failed' then 'valor devolvido, cobrança ainda ativa na operadora'
             when 'plan_difference_excess' then 'diferença de plano cobrada a mais, sobra a devolver'
             when 'payment_after_cancel' then 'assinatura cancelada foi cobrada, ver se devolve'
             when 'chargeback_past_cycle' then 'cobrança antiga contestada no banco, assinatura ainda ativa'
             when 'plan_difference_to_refund' then 'mensalidade devolvida, ver se há diferença de plano a devolver'
             when 'webhook_recusado' then 'avisos de pagamento da ' || w.gateway || ' recusados, conferir a senha do webhook'
             when 'promo_reajuste_failed' then 'desconto do primeiro mês sem voltar ao preço cheio na operadora'
             when 'block_cancel_failed' then 'conta bloqueada ou em exclusão, cobrança não cancelada'
             else 'pagamento a devolver' end), w.created_at, false
      from public.webhook_failures w
      left join public.subscriptions s on s.id::text = w.details->>'subscriptionId'
      left join public.profiles p on p.id::text = coalesce(w.details->>'userId', s.user_id::text)
     where p_cobranca and w.created_at > p_desde
       -- Na desistência a diferença também volta, e aí não há o que conferir.
       and not (w.reason = 'plan_difference_refunded' and s.id is not null and s.status not in ('active', 'past_due'))
       and w.reason in ('plan_difference_refunded', 'price_mismatch', 'gateway_id_not_saved', 'entitlement_update_failed',
       'plan_difference_unconfirmed', 'plan_difference_not_marked', 'plan_price_update_failed', 'cancel_not_saved', 'withdraw_close_failed', 'withdraw_refund_failed',
       'blocked_purchase_to_refund', 'cancelled_purchase_to_refund', 'payment_on_superseded_subscription', 'replaced_subscription_cancel_failed',
       'refund_cancel_failed', 'plan_difference_excess', 'payment_after_cancel', 'chargeback_past_cycle', 'plan_difference_to_refund',
       'block_cancel_failed', 'promo_reajuste_failed', 'webhook_recusado')
  )
  select jsonb_build_object(
    'agora', now(),
    'novos', coalesce((select jsonb_agg(jsonb_build_object('tipo', n.tipo, 'titulo', left(n.titulo, 120)) order by n.quando desc)
                         from (select * from itens where quando > p_desde order by quando desc limit 30) n), '[]'::jsonb),
    'total_novos', (select count(*) from itens where quando > p_desde),
    'pendentes', coalesce((select jsonb_object_agg(t.tipo, t.n) from (select tipo, count(*) n from itens where pendente group by tipo) t), '{}'::jsonb)
  );
$function$;

-- Busca pelo nome que aparece no site, nome completo, e-mail ou telefone, sem ligar para acentos.
create or replace function public.sem_acentos(p text)
returns text language sql immutable set search_path to '' as $$
  select translate(lower(btrim(coalesce(p, ''))), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn');
$$;
revoke all on function public.sem_acentos(text) from public, anon, authenticated;
grant execute on function public.sem_acentos(text) to authenticated, service_role;

create or replace function public.admin_filtrar_usuarios(p_busca text, p_status text, p_pais text, p_plano text, p_limite integer, p_inicio integer)
returns table(id uuid, total bigint) language sql stable set search_path to '' as $$
  select p.id, count(*) over ()
    from public.profiles p
    left join public.user_secrets s on s.id = p.id
   where (coalesce(btrim(p_busca), '') = ''
          or position(public.sem_acentos(p_busca) in public.sem_acentos(p.name)) > 0
          or position(public.sem_acentos(p_busca) in public.sem_acentos(p.display_name)) > 0
          or position(public.sem_acentos(p_busca) in public.sem_acentos(s.email)) > 0
          or (p_busca ~ '^[0-9() +.-]+$' and length(regexp_replace(p_busca, '\D', '', 'g')) >= 4
              and position(regexp_replace(p_busca, '\D', '', 'g') in regexp_replace(coalesce(s.phone_whatsapp, ''), '\D', '', 'g')) > 0))
     and (coalesce(p_pais, '') = ''
          or position(public.sem_acentos(p_pais) in public.sem_acentos(p.country)) > 0
          or upper(btrim(coalesce(p.country, ''))) = case public.sem_acentos(p_pais)
               when 'brasil' then 'BR' when 'argentina' then 'AR' when 'uruguai' then 'UY' when 'paraguai' then 'PY' when 'bolivia' then 'BO' end)
     and (coalesce(p_status, '') = ''
          or (p_status = 'blocked' and s.is_blocked is true)
          or (p_status = 'active' and s.is_blocked is not true))
     and (coalesce(p_plano, '') = ''
          or (p_plano = 'free' and coalesce(s.plan, 'free') = 'free')
          or s.plan = p_plano)
   order by p.created_at desc, p.id
   limit least(greatest(p_limite, 1), 500) offset greatest(p_inicio, 0);
$$;

-- Chave nova com cara de segredo já nasce protegida, mesmo que ninguém a ponha na lista.
create or replace function public.is_secret_setting_key(k text)
returns boolean language sql immutable set search_path to 'public' as $$
  select k ~* '(secret|password|senha|token|private|api_key|access_key)';
$$;

-- ─── 6. Cupons ───
alter table public.coupons drop constraint if exists coupons_percentual_ate_100;
alter table public.coupons add constraint coupons_percentual_ate_100 check (discount_type <> 'percentage' or discount_value <= 100);
-- Apagar o uso é o que decide: chamar duas vezes não devolve a vaga duas vezes.
create or replace function public.revert_coupon_usage(p_coupon_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
begin
  delete from public.coupon_redemptions where coupon_id = p_coupon_id and user_id = p_user_id;
  if found then perform public.revert_coupon_usage(p_coupon_id); end if;
end $$;

-- ─── 7. Página inicial: vendedores em destaque com o nome público ───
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
    coalesce(nullif(btrim(p.display_name), ''), p.name),
    p.avatar_url,
    p.verified,
    count(a.id)::BIGINT AS active_ads
  FROM profiles p
  JOIN ads a ON a.user_id = p.id
  WHERE p.verified = true AND a.status = 'active'
  GROUP BY p.id, p.slug, p.name, p.display_name, p.avatar_url, p.verified, p.city, p.state, p.country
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

commit;

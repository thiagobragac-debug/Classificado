-- Correções da rodada 12. Pode ser aplicada mais de uma vez.
-- 1. Excluir a conta não apaga mais a prova: espera a denúncia ser analisada e preserva a conversa e a
--    denúncia de quem ficou. Também saem o assunto do contato, o e-mail do convite e o que sobrava no Auth.
create or replace function public.impedimento_exclusao(p_user_id uuid)
returns text language sql stable security definer set search_path to '' as $$
  select case
    when exists (select 1 from public.subscriptions where user_id = p_user_id and status = 'pending'
                  and gateway_subscription_id is null and created_at > now() - interval '15 minutes') then 'compra_em_andamento'
    -- Sair antes da análise apagaria a denúncia, o anúncio e a conversa: a prova da vítima.
    when exists (select 1 from public.reports r join public.ads a on a.id = r.ad_id
                  where a.user_id = p_user_id and r.status = 'pending') then 'denuncia_em_analise'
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
revoke all on function public.impedimento_exclusao(uuid) from public, anon, authenticated;
grant execute on function public.impedimento_exclusao(uuid) to service_role;

create or replace function public.anonimizar_conta(p_user_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_email text;
  v_motivo text;
  v_coluna text;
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
    condition = null, purpose = null, rejection_reason = null
   where user_id = p_user_id;
  delete from public.ads_archive where user_id = p_user_id;
  delete from public.favorites where user_id = p_user_id;
  delete from public.seller_reviews where reviewer_id = p_user_id or seller_id = p_user_id;
  delete from public.contatos_vendedor where user_id = p_user_id or seller_id = p_user_id;
  delete from public.verification_requests where user_id = p_user_id;
  delete from public.user_verifications where user_id = p_user_id;
  delete from public.profile_secrets where id = p_user_id;
  update public.messages set content = '[mensagem removida: conta excluída]' where sender_id = p_user_id;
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
end $$;
revoke all on function public.anonimizar_conta(uuid) from public, anon, authenticated;
grant execute on function public.anonimizar_conta(uuid) to service_role;

-- 2. Conta bloqueada ou excluída não recebe mensagem: quem escreve acha que chegou.
drop policy if exists "Conta fora do ar nao recebe mensagem" on public.messages;
create policy "Conta fora do ar nao recebe mensagem" on public.messages as restrictive for insert to authenticated
  with check (not public.vendedor_bloqueado(receiver_id));

-- 3. O acesso já emitido vale por até 1 hora depois da exclusão: não pode regravar os dados pessoais.
create or replace function public.conta_excluida(p_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.profiles where id = p_id and slug = 'conta-excluida-' || p_id::text);
$$;
revoke all on function public.conta_excluida(uuid) from public, anon;
grant execute on function public.conta_excluida(uuid) to authenticated, service_role;
drop policy if exists "Conta excluida nao e regravada" on public.profiles;
create policy "Conta excluida nao e regravada" on public.profiles as restrictive for update to authenticated
  using (not public.conta_excluida(id));
drop policy if exists "Conta excluida nao e regravada" on public.user_secrets;
create policy "Conta excluida nao e regravada" on public.user_secrets as restrictive for update to authenticated
  using (not public.conta_excluida(id));

-- 4. O e-mail de pendências traz mais quatro situações em que há dinheiro para acertar à mão.
CREATE OR REPLACE FUNCTION public.pendencias_admin(p_desde timestamp with time zone, p_cobranca boolean default false)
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
       'block_cancel_failed')
  )
  select jsonb_build_object(
    'agora', now(),
    'novos', coalesce((select jsonb_agg(jsonb_build_object('tipo', n.tipo, 'titulo', left(n.titulo, 120)) order by n.quando desc)
                         from (select * from itens where quando > p_desde order by quando desc limit 30) n), '[]'::jsonb),
    'total_novos', (select count(*) from itens where quando > p_desde),
    'pendentes', coalesce((select jsonb_object_agg(t.tipo, t.n) from (select tipo, count(*) n from itens where pendente group by tipo) t), '{}'::jsonb)
  );
$function$;
revoke all on function public.pendencias_admin(timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.pendencias_admin(timestamptz, boolean) to service_role;

-- 5. Histórico das tarefas automáticas: nunca era limpo.
do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('limpar-historico-tarefas', '50 3 * * *',
      $cron$delete from cron.job_run_details where end_time < now() - interval '14 days'$cron$);
  end if;
end $do$;

-- Rodada 10 (31/12/2026). Reaplicável. Aplicar ANTES de publicar o site: o site antigo funciona com ela.
begin;
-- Se alguma tabela estiver ocupada, desiste em 5 segundos em vez de deixar o site esperando.
set local lock_timeout = '5s';

-- 1. Tamanhos: campos gravados direto pelo navegador, sem limite, serviam para encher o banco.
alter table public.profiles drop constraint if exists profiles_pais_tamanho;
alter table public.profiles add constraint profiles_pais_tamanho check (char_length(coalesce(country, '')) <= 100 and char_length(coalesce(slug, '')) <= 200);
alter table public.ads drop constraint if exists ads_codigos_tamanho;
alter table public.ads add constraint ads_codigos_tamanho check (
  char_length(coalesce(currency, '')) <= 10 and char_length(coalesce(country, '')) <= 100
  and char_length(coalesce(category_id, '')) <= 100 and char_length(coalesce(subcategory_id, '')) <= 100);
-- Letras fora deste formato quebravam o mapa do site, que o Google lê.
alter table public.ads drop constraint if exists ads_slug_formato;
alter table public.ads add constraint ads_slug_formato check (slug is null or slug ~ '^[a-z0-9-]{1,200}$');
-- Até 20 palavras-chave de cerca de 60 letras.
alter table public.ads drop constraint if exists ads_tags_tamanho;
alter table public.ads add constraint ads_tags_tamanho check (
  coalesce(cardinality(tags_pt), 0) <= 20 and coalesce(char_length(tags_pt::text), 0) <= 2000
  and coalesce(cardinality(tags_es), 0) <= 20 and coalesce(char_length(tags_es::text), 0) <= 2000);
alter table public.verification_requests drop constraint if exists verificacao_tipo_tamanho;
alter table public.verification_requests add constraint verificacao_tipo_tamanho
  check (char_length(coalesce(type, '')) <= 30 and char_length(coalesce(reason, '')) <= 2000);
alter table public.profile_secrets drop constraint if exists profile_secrets_tamanho;
alter table public.profile_secrets add constraint profile_secrets_tamanho check (
  char_length(coalesce(document_type, '')) <= 30 and char_length(coalesce(document_number, '')) <= 40
  and char_length(coalesce(zip_code, '')) <= 20 and char_length(coalesce(street, '')) <= 200
  and char_length(coalesce(number, '')) <= 50 and char_length(coalesce(complement, '')) <= 200
  and char_length(coalesce(neighborhood, '')) <= 150 and char_length(coalesce(account_type, '')) <= 30
  and char_length(coalesce(kyc_doc_url, '')) <= 500 and char_length(coalesce(kyc_selfie_url, '')) <= 500);

-- 2. O endereço do anúncio não muda pela mão do dono: apontava para outro anúncio ou quebrava links.
create or replace function public.fixar_slug_do_anuncio()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is not null and auth.role() <> 'service_role' and not public.is_admin() then
    new.slug := old.slug;
  end if;
  return new;
end $function$;
revoke all on function public.fixar_slug_do_anuncio() from public, anon, authenticated;
drop trigger if exists aa_fixar_slug_do_anuncio on public.ads;
create trigger aa_fixar_slug_do_anuncio before update of slug on public.ads for each row execute function public.fixar_slug_do_anuncio();

-- 3. Página do vendedor: quem só tinha um anúncio no ar sumia (erro 404) enquanto a edição dele era
--    analisada. A data da primeira publicação diz se ele já esteve no ar.
alter table public.ads add column if not exists publicado_em timestamptz;
comment on column public.ads.publicado_em is 'Primeira vez no ar. Gravada pelo banco; ninguém mais altera.';
create or replace function public.marcar_publicacao_do_anuncio()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  new.publicado_em := case when tg_op = 'UPDATE' then old.publicado_em end;
  if new.publicado_em is null and new.status = 'active'::public.ad_status then new.publicado_em := now(); end if;
  return new;
end $function$;
revoke all on function public.marcar_publicacao_do_anuncio() from public, anon, authenticated;
drop trigger if exists zz_marcar_publicacao on public.ads;
-- Os que já estão no ar recebem a data da criação, sem contar como alteração do anúncio.
alter table public.ads disable trigger user;
update public.ads set publicado_em = created_at where publicado_em is null and status in ('active', 'paused', 'expired');
alter table public.ads enable trigger user;
create trigger zz_marcar_publicacao before insert or update on public.ads for each row execute function public.marcar_publicacao_do_anuncio();
create or replace function public.perfil_visivel(p_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select not public.vendedor_bloqueado(p_id) and (
    exists (select 1 from public.ads a where a.user_id = p_id
             and (a.status in ('active', 'paused', 'expired') or (a.status = 'pending' and a.publicado_em is not null)))
    or exists (select 1 from public.messages m where m.sender_id = p_id and m.receiver_id = auth.uid())
    or exists (select 1 from public.messages m where m.receiver_id = p_id and m.sender_id = auth.uid()));
$$;

-- 4. Documentos da verificação: só endereços simples, dentro da própria pasta.
CREATE OR REPLACE FUNCTION public.fixar_campos_do_servidor()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;
  new.created_at := now();
  if tg_table_name = 'messages' then
    new.status  := 'sent';
    new.read_at := null;
  elsif tg_table_name = 'reports' then
    new.status      := 'pending';
    -- Pelo motivo, e nunca pelo que o navegador mandar: golpe acende o alerta do admin.
    new.severity    := case new.reason
      when 'Golpe ou fraude' then 'high'
      when 'Produto inexistente ou falso' then 'high'
      when 'Preço enganoso' then 'medium'
      when 'Conteúdo inapropriado' then 'medium'
      else 'low' end;
    new.resolved_at := null;
    if new.reporter_id is not null and exists (
      select 1 from public.reports r where r.ad_id = new.ad_id and r.reporter_id = new.reporter_id and r.status = 'pending') then
      raise exception 'denuncia: ja existe uma em analise.' using errcode = '23505';
    end if;
  elsif tg_table_name = 'verification_requests' then
    new.status     := 'pending';
    new.reason     := null;
    new.updated_at := now();
    if exists (select 1 from public.verification_requests v where v.user_id = new.user_id and v.status = 'pending') then
      raise exception 'verificacao: ja existe um pedido em analise.' using errcode = '23505';
    end if;
    -- So arquivos da propria pasta: um endereco externo viraria link para o admin.
    if not coalesce(starts_with(new.document_front, new.user_id::text || '/'), false)
       or not coalesce(starts_with(new.document_back, new.user_id::text || '/'), false)
       or not coalesce(starts_with(new.selfie, new.user_id::text || '/'), false)
       -- "..", "%2e", "?" e "#" fariam o painel do admin assinar o arquivo de outra pessoa.
       or concat(new.document_front, new.document_back, new.selfie) !~ '^[A-Za-z0-9_./-]+$'
       or concat(new.document_front, new.document_back, new.selfie) like '%..%' then
      raise exception 'verificacao: envie os documentos pelo site.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;

-- 5. Quem está bloqueado não vê o telefone de ninguém.
CREATE OR REPLACE FUNCTION public.get_seller_phone(p_ad_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_seller  uuid;
  v_phone   text;
begin
  if v_user_id is null or public.usuario_bloqueado() then return null; end if;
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
end $function$;

-- 6. "Esta pessoa foi verificada?" só responde sobre a própria conta (ou ao admin).
create or replace function public.usuario_kyc_aprovado(p_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select (p_id = auth.uid() or public.is_admin() or auth.role() = 'service_role')
     and exists (select 1 from public.profiles p where p.id = p_id and p.kyc_status = 'approved');
$$;

-- 7. Limites por hora e por dia que valem também para pedidos simultâneos.
CREATE OR REPLACE FUNCTION public.check_message_rate_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  message_count int;
  receiver_count int;
begin
  -- Mensagens simultâneas contavam antes de as outras gravarem, e passavam do limite.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mensagens:' || new.sender_id::text, 0));
  select count(*)
    into message_count
    from messages
   where sender_id = new.sender_id
     and created_at >= now() - interval '1 hour';
  if message_count >= 20 then
    raise exception 'Rate limit exceeded: Você atingiu o limite de segurança de 20 mensagens por hora para evitar Spam. Aguarde para enviar novos contatos.';
  end if;

  select count(*)
    into receiver_count
    from messages
   where sender_id = new.sender_id
     and receiver_id = new.receiver_id
     and created_at >= now() - interval '1 hour';
  if receiver_count >= 8 then
    raise exception 'Rate limit exceeded: Você atingiu o limite de segurança de mensagens para este destinatário. Aguarde para enviar novas mensagens a ele(a).';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.check_report_rate_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_visitante text := public.visitante_anonimo();
  v_total int;
  v_limite int := 10;
begin
  -- Pedidos simultâneos contavam antes de os outros gravarem, e passavam do limite.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('denuncias:' || coalesce(new.reporter_id, new.ad_id)::text, 0));
  if new.reporter_id is not null then
    select count(*) into v_total from reports
     where reporter_id = new.reporter_id and created_at >= now() - interval '1 hour';
  else
    select count(*) into v_total from reports
     where ad_id = new.ad_id and reporter_id is null and created_at >= now() - interval '1 hour';
    if v_visitante is not null then
      v_limite := 100;
      if not public.check_rate_limit('report_hora_' || v_visitante, 10, 3600) then v_total := v_limite; end if;
    end if;
  end if;
  if v_total >= v_limite then
    raise exception 'Rate limit exceeded: limite de segurança de denúncias por hora atingido. Aguarde para denunciar novamente.';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.limitar_anuncios_em_analise()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- Criar, excluir e criar de novo burlava o limite acima e enchia o banco.
  if tg_op = 'INSERT' then
    select count(*) into v_qtd from public.ads where user_id = new.user_id and created_at > now() - interval '24 hours';
    if v_qtd >= v_max * 3 then
      raise exception 'Limite de % anuncios novos por dia atingido. Tente de novo amanha.', v_max * 3 using errcode = 'P0001';
    end if;
  end if;
  select count(*) into v_qtd from public.ads where user_id = new.user_id and status = new.status and id <> new.id;
  if v_qtd >= v_max then
    raise exception 'Limite de % anuncios em analise atingido. Aguarde a revisao dos que voce ja enviou.', v_max using errcode = 'P0001';
  end if;
  return new;
end $function$;

-- 8. Vencimento do plano não apaga o registro das desistências.
CREATE OR REPLACE FUNCTION public.enforce_plan_expiration(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan text;
  v_expires_at timestamp with time zone;
  v_max_ads integer;
begin
  select us.plan, p.plan_expires_at into v_plan, v_expires_at
  from public.profiles p
  join public.user_secrets us on us.id = p.id
  where p.id = p_user_id;

  if v_plan is not null and v_plan != 'free' and v_expires_at is not null and v_expires_at < now() then
    update public.profiles
    set plan_id = null,
        subscription_status = 'expired',
        plan_expires_at = null
    where id = p_user_id;

    update public.user_secrets
    set plan = 'free',
        plan_id = null
    where id = p_user_id;

    update public.subscriptions
    set status = 'expired',
        promo_first_cycle_pending = false,
        promo_full_price = null,
        updated_at = now()
    where user_id = p_user_id and (status in ('active', 'past_due')
       -- Encerrada na hora (desistência, estorno, troca) continua cancelada: é por ela que se
       -- contam as desistências dos últimos 12 meses.
       or (status = 'cancelled' and cancel_at_period_end is not false));

    select max_ads into v_max_ads
      from public.plans
     where is_active and price = 0
     order by sort_order
     limit 1;

    if v_max_ads is not null then
      perform public.schedule_ad_quota_enforcement(p_user_id, v_max_ads);
    end if;
  end if;
end;
$function$;

-- 9. O registro do que o admin faz cobre as mensagens de contato e as configurações. O conteúdo
--    delas não vai para o registro (dados de quem escreveu): só quais campos mudaram.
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
  -- Contadores e campos automáticos não são ação de ninguém. Segredos aparecem só como alterados.
  select jsonb_object_agg(c.k, case when c.k ~ '(hash|token|secret)' or tg_table_name in ('contact_messages', 'platform_settings') then '"***"'::jsonb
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
  foreach t in array array['contact_messages', 'platform_settings'] loop
    execute format('drop trigger if exists zz_registrar_acao_admin on public.%I', t);
    execute format('create trigger zz_registrar_acao_admin after insert or update or delete on public.%I for each row execute function public.registrar_acao_admin()', t);
  end loop;
end $do$;

-- 10. O e-mail de pendências passa a trazer as falhas de cobrança que alguém precisa resolver. Só para
--     quem pede (p_cobranca): o site antigo não conhece esse tipo e deixaria de enviar o e-mail.
drop function if exists public.pendencias_admin(timestamptz);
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
       'refund_cancel_failed', 'plan_difference_excess')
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
CREATE OR REPLACE FUNCTION public.avisar_admin()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ate timestamptz;
  v_p   jsonb;
  v_seg text;
begin
  select ate into v_ate from public.avisos_admin for update;
  v_p := public.pendencias_admin(v_ate, true);
  if (v_p->>'total_novos')::int = 0
     and (v_p->'pendentes' = '{}'::jsonb or v_ate > now() - interval '24 hours') then
    return;
  end if;
  select decrypted_secret into v_seg from vault.decrypted_secrets where name = 'cron_secret' limit 1;
  if coalesce(v_seg, '') = '' then
    raise exception 'aviso ao admin: grave o segredo cron_secret no Vault';
  end if;
  perform net.http_get(
    url := 'https://tauze-class.onrender.com/api/internal/notify-admin',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_seg),
    timeout_milliseconds := 120000);
  update public.avisos_admin set chamada_em = now();
end $function$;

-- 11. Leilão antigo (tabelas auctions e auction_bids), que o site não usa mais: só leitura.
--     Os leilões do site ficam em auction_events, auction_lots e auction_lot_bids.
revoke insert, update, delete on public.auctions, public.auction_bids from anon, authenticated;
drop function if exists public.place_bid_atomic(uuid, numeric);

-- 12. Funções que nada usa.
do $do$
declare f record;
begin
  for f in select p.oid::regprocedure as assinatura from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('get_platform_stats', 'search_ads', 'search_ads_ids_within_radius', 'increment_ad_views', 'get_sellers_ranked') loop
    execute format('drop function %s', f.assinatura);
  end loop;
end $do$;
comment on column public.ads.expires_at is 'Anúncio do site não vence: fica nulo. Só os antigos têm data, e expire_ads() tira do ar os vencidos.';

-- 13. Recuperação de senha: cada sessão só marca a si mesma. Antes, uma conta gravava linhas sem fim.
drop policy if exists "Marca so a propria sessao" on public.pending_password_recovery;
create policy "Marca so a propria sessao" on public.pending_password_recovery as restrictive for insert to anon, authenticated
  with check (session_id::text = ((select auth.jwt()) ->> 'session_id'));
drop policy if exists "Nao troca a sessao marcada" on public.pending_password_recovery;
create policy "Nao troca a sessao marcada" on public.pending_password_recovery as restrictive for update to anon, authenticated
  using (session_id::text = ((select auth.jwt()) ->> 'session_id'));

-- 14. Armazenamento: teto total por conta (o de envios por hora continua), com folga sobre o que o plano usa.
create or replace function public.conta_no_teto_de_arquivos(p_user uuid, p_bucket text)
returns boolean language sql stable security definer set search_path to '' as $function$
  with plano as (
    select max(p.max_ads) as anuncios, max(p.max_photos) as fotos
      from public.user_secrets us join public.plans p on p.id::text = us.plan_id::text where us.id = p_user)
  select (select count(*) from storage.objects o
           where o.bucket_id = p_bucket and (o.owner = p_user or p_user::text = any (storage.foldername(o.name))))
         >= (select case p_bucket
                      -- Cada foto são dois arquivos; anúncios vendidos guardam as fotos por 180 dias.
                      when 'ad-images' then least(12000, greatest(600, coalesce(anuncios * fotos, 0) * 6))
                      when 'ad-videos' then coalesce(anuncios, 0) * 2 + 10
                      else 60 end from plano);
$function$;
revoke all on function public.conta_no_teto_de_arquivos(uuid, text) from public, anon, authenticated;
grant execute on function public.conta_no_teto_de_arquivos(uuid, text) to service_role;
create or replace function public.envio_dentro_do_limite(p_bucket text)
returns boolean language sql stable security definer set search_path to '' as $function$
  select (select count(*) < case p_bucket when 'ad-images' then 200 else 20 end
            from storage.objects o
           where o.bucket_id = p_bucket and o.owner = auth.uid() and o.created_at > now() - interval '1 hour')
     and not public.conta_no_teto_de_arquivos(auth.uid(), p_bucket);
$function$;
-- O banner do perfil é do plano Premium: sem ele, o arquivo também não entra.
drop policy if exists "Banner so com plano" on storage.objects;
create policy "Banner so com plano" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'profile-banners' or public.is_admin() or exists (
    select 1 from public.user_secrets us join public.plans p on p.id::text = us.plan_id::text where us.id = auth.uid() and p.has_banner));

-- 15. Arquivos que nenhuma tela usa mais, para a rotina diária apagar. Só os enviados de 2027 em diante e
--     parados há 60 dias (um anúncio começado pode ser retomado). Olha todas as tabelas do site.
create or replace function public.arquivos_sem_uso(p_limite integer default 200)
returns table (balde text, nome text) language plpgsql security definer set search_path to '' as $function$
declare t record;
begin
  create temp table if not exists em_uso_tmp (caminho text primary key) on commit drop;
  truncate pg_temp.em_uso_tmp;
  for t in select c.oid::regclass as tabela from pg_catalog.pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') loop
    execute format($q$insert into pg_temp.em_uso_tmp
      select distinct m[1] from %s x, lateral regexp_matches(x::text, '(?:ad-images|ad-videos|avatars|profile-banners)/([A-Za-z0-9_./-]+)', 'g') m
      on conflict do nothing$q$, t.tabela);
  end loop;
  return query
    select o.bucket_id::text, o.name::text from storage.objects o
     where o.bucket_id in ('ad-images', 'ad-videos', 'avatars', 'profile-banners')
       and o.created_at >= '2027-01-01T03:00:00Z' and o.created_at < now() - interval '60 days'
       -- Só pasta de usuário: capas e banners do administrador ficam.
       and o.name ~ '(^|/)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
       and not exists (select 1 from pg_temp.em_uso_tmp u
                        where u.caminho in (o.name, replace(o.name, '.thumb.webp', '.webp'), replace(o.name, '.thumb.webp', '')))
     order by o.created_at limit least(p_limite, 500);
end $function$;
revoke all on function public.arquivos_sem_uso(integer) from public, anon, authenticated;
grant execute on function public.arquivos_sem_uso(integer) to service_role;

-- 16. Dois cliques ao mesmo tempo criavam dois pedidos iguais.
create unique index if not exists reports_uma_em_analise on public.reports (ad_id, reporter_id) where status = 'pending' and reporter_id is not null;
create unique index if not exists verificacao_uma_em_analise on public.verification_requests (user_id) where status = 'pending';

-- 17. Nome muito longo gerava um endereço acima do permitido e a conta não era criada.
create or replace function public.set_profiles_slug()
returns trigger language plpgsql set search_path to 'public' as $function$
begin
  if new.slug is null then
    new.slug := left(public.slugify(coalesce(nullif(trim(new.display_name), ''), nullif(trim(new.name), ''), 'vendedor')), 150)
      || '-' || substr(new.id::text, 1, 8);
  end if;
  return new;
end $function$;

notify pgrst, 'reload schema';
commit;

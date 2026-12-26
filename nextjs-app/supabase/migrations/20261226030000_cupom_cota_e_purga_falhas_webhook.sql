-- Terceira parte da revisao de 2026-12-25. Funcoes copiadas do catalogo de
-- producao (somente leitura), com o trecho novo marcado.

-- ── 1. Cupom: validade e situacao conferidas no consumo ────────────────────
-- A rota de checkout confere is_active/valid_until numa leitura fora do lock;
-- aqui, no consumo, so max_uses era conferido. Um cupom desativado ou vencido
-- entre as duas etapas ainda era aplicado, e um id inexistente devolvia true.
-- As tres chamadas da rota acontecem ANTES do gateway e ja tratam `false`
-- como "cupom indisponivel", sem cobrar.
create or replace function public.try_apply_coupon(p_coupon_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_max_uses int;
  v_usage_count int;
  v_is_active boolean;
  v_valid_until timestamptz;
begin
  select max_uses, usage_count, is_active, valid_until
    into v_max_uses, v_usage_count, v_is_active, v_valid_until
  from coupons
  where id = p_coupon_id
  for update;

  if not found then
    return false;
  end if;

  if v_is_active is not true then
    return false;
  end if;

  if v_valid_until is not null and v_valid_until < now() then
    return false;
  end if;

  -- 0 = sem limite, como a rota ja interpreta (!max_uses).
  if coalesce(v_max_uses, 0) > 0 and coalesce(v_usage_count, 0) >= v_max_uses then
    return false;
  end if;

  update coupons
     set usage_count = coalesce(usage_count, 0) + 1
   where id = p_coupon_id;

  return true;
end;
$function$;

revoke execute on function public.try_apply_coupon(uuid) from public, anon, authenticated;
grant execute on function public.try_apply_coupon(uuid) to service_role;

-- ── 2. Cota de anuncios: uma ativacao por vez por usuario ──────────────────
-- A contagem era feita sem trava: duas reativacoes simultaneas liam o mesmo
-- total e passavam as duas, estourando o limite do plano. A trava dura so ate
-- o fim da transacao e so atinge ativacoes do MESMO usuario.
create or replace function public.enforce_ad_quota()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_max   integer;
  v_count integer;
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.status::text is distinct from 'active' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status::text = 'active' then
      return new;
    end if;
  end if;

  select p.max_ads
    into v_max
    from public.user_secrets us
    left join public.plans p on p.id::text = us.plan_id
   where us.id = new.user_id;

  if v_max is null then
    select max_ads
      into v_max
      from public.plans
     where is_active and price = 0
     order by sort_order
     limit 1;
  end if;

  if v_max is null then
    return new;
  end if;

  -- NOVO (2026-12-26)
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ad_quota:' || new.user_id::text, 0));

  select count(*)
    into v_count
    from public.ads
   where user_id = new.user_id
     and status::text = 'active'
     and id <> new.id;

  if v_count >= v_max then
    raise exception
      'Limite de % anuncios ativos do seu plano atingido. Pause um anuncio ou faca upgrade.', v_max
      using errcode = 'P0001';
  end if;

  return new;
end;
$function$;

-- ── 3. webhook_failures: expurgo ───────────────────────────────────────────
-- A rota do webhook e publica e grava uma linha a cada falha de assinatura
-- (ate 120/min por IP); nada apagava essas linhas. O painel de monitoramento
-- so usa as recentes. Mesmo prazo e formato de purge_old_api_request_logs.
create or replace function public.purge_old_webhook_failures()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.webhook_failures
   where created_at < now() - interval '180 days';
end;
$$;

revoke execute on function public.purge_old_webhook_failures() from public, anon, authenticated;

do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('purge-old-webhook-failures', '30 3 * * *', 'select public.purge_old_webhook_failures()');
  end if;
end;
$do$;

-- Decisao do dono (2026-12-26): cada usuario usa um cupom uma unica vez.
-- A rota de checkout consome o cupom por try_apply_coupon(cupom, usuario,
-- assinatura) e devolve por revert_coupon_usage(cupom, usuario).
--
-- APLICAR ANTES de publicar o codigo que chama as versoes novas. As versoes
-- de um argumento continuam existindo para o codigo publicado hoje.

create table if not exists public.coupon_redemptions (
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- id da linha criada em subscriptions pelo checkout. Sem FK de proposito:
  -- a rota apaga essa linha quando o pagamento e recusado.
  subscription_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (coupon_id, user_id)
);
create index if not exists coupon_redemptions_user_id_idx on public.coupon_redemptions (user_id);

alter table public.coupon_redemptions enable row level security;
revoke all on public.coupon_redemptions from anon, authenticated;
grant all on public.coupon_redemptions to service_role;

-- O usuario ja gastou (ou esta gastando agora) este cupom? Uma tentativa que
-- nunca virou assinatura nao conta: linha apagada (recusada) ou encerrada sem
-- nenhum periodo pago. Pagamento em andamento ('pending') conta.
create or replace function public.coupon_used_by_user(p_coupon_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
      from public.coupon_redemptions r
      join public.subscriptions s on s.id = r.subscription_id
     where r.coupon_id = p_coupon_id
       and r.user_id = p_user_id
       and not (s.status in ('expired', 'cancelled') and s.current_period_end is null)
  );
$function$;

create or replace function public.try_apply_coupon(p_coupon_id uuid, p_user_id uuid, p_subscription_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  -- Trava a linha do cupom: duas tentativas simultaneas do mesmo usuario
  -- passam uma de cada vez pela conferencia abaixo.
  perform 1 from public.coupons where id = p_coupon_id for update;
  if not found then
    return false;
  end if;

  if public.coupon_used_by_user(p_coupon_id, p_user_id) then
    return false;
  end if;

  if not public.try_apply_coupon(p_coupon_id) then
    return false;
  end if;

  insert into public.coupon_redemptions (coupon_id, user_id, subscription_id)
  values (p_coupon_id, p_user_id, p_subscription_id)
  on conflict (coupon_id, user_id)
  do update set subscription_id = excluded.subscription_id, created_at = now();

  return true;
end;
$function$;

create or replace function public.revert_coupon_usage(p_coupon_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.revert_coupon_usage(p_coupon_id);
  delete from public.coupon_redemptions where coupon_id = p_coupon_id and user_id = p_user_id;
end;
$function$;

revoke execute on function public.coupon_used_by_user(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.try_apply_coupon(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.revert_coupon_usage(uuid, uuid) from public, anon, authenticated;
grant execute on function public.coupon_used_by_user(uuid, uuid) to service_role;
grant execute on function public.try_apply_coupon(uuid, uuid, uuid) to service_role;
grant execute on function public.revert_coupon_usage(uuid, uuid) to service_role;

-- Revisao de 26/12/2026 -- lote das areas logadas.
-- Aplicar ANTES do deploy: o painel passa a ler ads.rejection_reason.

-- 1) Motivo da recusa, escrito pelo admin e lido pelo vendedor no painel.
alter table public.ads add column if not exists rejection_reason text;
alter table public.ads drop constraint if exists ads_rejection_reason_tamanho;
alter table public.ads add constraint ads_rejection_reason_tamanho
  check (rejection_reason is null or char_length(rejection_reason) <= 500);

create or replace function public.guard_ad_rejection_reason()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  -- Fora de 'rejected' o motivo nao existe mais (e nunca aparece ao publico).
  if new.status is distinct from 'rejected'::public.ad_status then
    new.rejection_reason := null;
  elsif not (auth.role() = 'service_role' or public.is_admin()) then
    new.rejection_reason := case when tg_op = 'UPDATE' then old.rejection_reason end;
  end if;
  return new;
end;
$function$;
revoke all on function public.guard_ad_rejection_reason() from public, anon, authenticated;

drop trigger if exists aa_guard_ad_rejection_reason on public.ads;
create trigger aa_guard_ad_rejection_reason before insert or update on public.ads
  for each row execute function public.guard_ad_rejection_reason();

-- 2) Destaque preso: anuncio expirado, excluido ou recusado continuava marcado e
--    ocupava a vaga de destaque do plano. O gatilho roda depois de guard_ad_featured
--    (ordem alfabetica), que recusaria a mudanca feita pelo proprio dono.
create or replace function public.liberar_destaque_fora_do_ar()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.featured and new.status in
     ('expired'::public.ad_status, 'deleted'::public.ad_status, 'rejected'::public.ad_status) then
    new.featured := false;
  end if;
  return new;
end;
$function$;
revoke all on function public.liberar_destaque_fora_do_ar() from public, anon, authenticated;

drop trigger if exists zz_liberar_destaque on public.ads;
create trigger zz_liberar_destaque before update on public.ads
  for each row execute function public.liberar_destaque_fora_do_ar();

-- Os que ja estavam presos (8 em producao em 26/12/2026). O proprio gatilho desliga.
update public.ads set updated_at = updated_at
 where featured and status in ('expired', 'deleted', 'rejected');

-- 3) Prazo de cota: usava o limite gravado no dia do rebaixamento. Quem voltou a
--    um plano maior antes do prazo tinha anuncios pausados mesmo assim.
create or replace function public.enforce_ad_quota_deadlines()
returns integer language plpgsql security definer set search_path to ''
as $function$
declare
  v_row record;
  v_max integer;
  v_excess_ids uuid[];
  v_processed integer := 0;
begin
  for v_row in
    select user_id, max_ads from public.ad_quota_pending where deadline < now()
  loop
    v_max := null;
    select p.max_ads into v_max
      from public.user_secrets us
      join public.plans p on p.id::text = us.plan_id
     where us.id = v_row.user_id;
    if v_max is null then
      select max_ads into v_max
        from public.plans
       where is_active and price = 0
       order by sort_order
       limit 1;
    end if;
    v_max := coalesce(v_max, v_row.max_ads);

    -- Mantem ativos os mais recentes; pausa o excedente mais antigo.
    select array_agg(id) into v_excess_ids
      from (
        select id
          from public.ads
         where user_id = v_row.user_id
           and status = 'active'::public.ad_status
         order by created_at desc
         offset v_max
      ) excess;

    if v_excess_ids is not null then
      update public.ads
         set status = 'paused'::public.ad_status, updated_at = now()
       where id = any(v_excess_ids);
    end if;

    delete from public.ad_quota_pending where user_id = v_row.user_id;
    v_processed := v_processed + 1;
  end loop;

  return v_processed;
end;
$function$;

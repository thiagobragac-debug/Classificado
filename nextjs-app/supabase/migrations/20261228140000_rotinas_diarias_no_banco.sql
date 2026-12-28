-- A rotina diária dependia do agendamento do GitHub Actions, que parou de disparar em
-- 13/12/2026 sem nenhum aviso. Passa a ser disparada pelo próprio banco (pg_cron + pg_net).
--
-- Antes de valer, o dono grava o segredo UMA vez no SQL Editor (nunca neste arquivo; o
-- repositório é público), com o mesmo valor de CRON_SECRET do Render:
--   select vault.create_secret('VALOR', 'cron_secret');
--
-- Das 5h às 7h55 UTC, a cada 5 minutos, chama a próxima rota ainda não concluída no dia, uma
-- por vez e em ordem, com até 3 tentativas. Falha definitiva vai para webhook_failures, que
-- aparece em /admin/monitoramento. Rota nova: basta inserir uma linha em rotinas_diarias.
-- Reaplicável.
begin;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $do$;

create table if not exists public.rotinas_diarias (
  rota        text primary key check (rota ~ '^[a-z0-9-]+$'),
  ordem       int  not null,
  ativa       boolean not null default true,
  dia         date,
  tentativas  int  not null default 0,
  request_id  bigint,
  chamada_em  timestamptz,
  sucesso_em  timestamptz,
  ultimo_erro text
);
alter table public.rotinas_diarias enable row level security;
revoke all on public.rotinas_diarias from anon, authenticated;
grant select on public.rotinas_diarias to authenticated;
grant all on public.rotinas_diarias to service_role;
drop policy if exists "Admins leem as rotinas diárias" on public.rotinas_diarias;
create policy "Admins leem as rotinas diárias" on public.rotinas_diarias for select to authenticated
  using ((select public.is_admin()));

insert into public.rotinas_diarias (rota, ordem) values
  ('expire-stale-subscriptions', 10),
  ('enforce-ad-quota-deadlines', 20),
  ('reconcile-promo-pricing', 30),
  ('enforce-plan-expiration', 40),
  ('notify-upcoming-renewals', 50),
  ('archive-old-ads', 60),
  ('notify-auction-winners', 70)
on conflict (rota) do nothing;

create or replace function public.executar_rotinas_diarias()
returns void language plpgsql security definer set search_path to '' as $$
declare
  c_max   constant int  := 3;
  c_base  constant text := 'https://tauze-class.onrender.com/api/internal/';
  v_hoje  date := (now() at time zone 'utc')::date;
  v_seg   text;
  v_rota  public.rotinas_diarias%rowtype;
  v_resp  record;
  v_erro  text;
begin
  -- 1) Resultado da chamada anterior.
  for v_rota in select * from public.rotinas_diarias where request_id is not null for update loop
    select r.status_code, r.content, r.timed_out, r.error_msg into v_resp
      from net._http_response r where r.id = v_rota.request_id;
    if not found then
      continue when v_rota.chamada_em > now() - interval '10 minutes'; -- ainda em andamento
      v_erro := 'sem resposta';
    elsif v_resp.status_code between 200 and 299 then
      v_erro := null;
      -- Algumas rotas respondem 200 mesmo com itens que falharam: o corpo diz quantos.
      if v_resp.content ~ '"falhas"\s*:\s*[1-9]' or v_resp.content ~ '"ok"\s*:\s*false' then
        insert into public.webhook_failures (gateway, event_type, reason, details)
        values ('rotina-diaria', v_rota.rota, 'itens_com_falha', jsonb_build_object('resposta', left(v_resp.content, 500)));
      end if;
    else
      v_erro := coalesce('HTTP ' || v_resp.status_code, v_resp.error_msg, 'tempo esgotado');
    end if;

    update public.rotinas_diarias
       set request_id = null, ultimo_erro = v_erro,
           sucesso_em = case when v_erro is null then now() else sucesso_em end
     where rota = v_rota.rota;
    if v_erro is not null and v_rota.tentativas >= c_max then
      insert into public.webhook_failures (gateway, event_type, reason, details)
      values ('rotina-diaria', v_rota.rota, 'rotina_nao_concluida', jsonb_build_object('erro', v_erro, 'tentativas', v_rota.tentativas));
    end if;
  end loop;

  -- 2) Próxima rota do dia, só se nenhuma estiver em andamento.
  if exists (select 1 from public.rotinas_diarias where request_id is not null) then return; end if;

  select * into v_rota from public.rotinas_diarias
   where ativa
     and (dia is distinct from v_hoje or (ultimo_erro is not null and tentativas < c_max))
   order by ordem limit 1 for update;
  if not found then return; end if;

  select decrypted_secret into v_seg from vault.decrypted_secrets where name = 'cron_secret' limit 1;
  if coalesce(v_seg, '') = '' then
    raise exception 'rotinas diárias: grave o segredo cron_secret no Vault';
  end if;

  update public.rotinas_diarias
     set tentativas = case when dia is distinct from v_hoje then 1 else tentativas + 1 end,
         dia = v_hoje, chamada_em = now(), ultimo_erro = null,
         request_id = net.http_get(
           url := c_base || v_rota.rota,
           headers := jsonb_build_object('Authorization', 'Bearer ' || v_seg),
           timeout_milliseconds := 280000)
   where rota = v_rota.rota;
end $$;
revoke execute on function public.executar_rotinas_diarias() from public, anon, authenticated;

do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('rotinas-diarias', '*/5 5-7 * * *', 'select public.executar_rotinas_diarias()');
  end if;
end $do$;

commit;

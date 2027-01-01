-- Acessos dos usuários para Admin > Usuários: último acesso, visitas e histórico.
-- Visita nova = a pessoa conectada voltou depois de 30 minutos parada. Sem IP e sem páginas visitadas;
-- guardado por 180 dias. Sem esta migration o site funciona, só não mostra os acessos.
create table if not exists public.visitas_usuario (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  inicio timestamptz not null default now(),
  fim timestamptz not null default now(), -- última atividade da visita
  aparelho text not null check (aparelho in ('celular', 'computador'))
);
create index if not exists idx_visitas_usuario_quem on public.visitas_usuario (user_id, fim desc);
create index if not exists idx_visitas_usuario_fim on public.visitas_usuario (fim);
-- RLS ligada e sem policy: só o servidor lê; a própria pessoa só grava pela função abaixo.
alter table public.visitas_usuario enable row level security;
revoke all on public.visitas_usuario from public, anon, authenticated;
grant select on public.visitas_usuario to service_role;

create or replace function public.registrar_visita(p_aparelho text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id bigint; v_fim timestamptz;
begin
  if v_uid is null or public.usuario_bloqueado() then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('visita:' || v_uid::text, 0)); -- duas abas ao mesmo tempo
  select id, fim into v_id, v_fim from public.visitas_usuario where user_id = v_uid order by fim desc limit 1;
  if v_fim > now() - interval '30 minutes' then
    update public.visitas_usuario set fim = now() where id = v_id;
  else
    insert into public.visitas_usuario (user_id, aparelho)
    values (v_uid, case when p_aparelho = 'celular' then 'celular' else 'computador' end);
  end if;
end $$;
revoke all on function public.registrar_visita(text) from public, anon;
grant execute on function public.registrar_visita(text) to authenticated;

-- Antes de existir visita registrada, vale o último login ou a última renovação da sessão.
create or replace function public.ultimo_acesso(p_id uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select greatest(
    (select max(v.fim) from public.visitas_usuario v where v.user_id = p_id),
    (select u.last_sign_in_at from auth.users u where u.id = p_id),
    (select max(s.updated_at)::timestamptz from auth.sessions s where s.user_id = p_id));
$$;
revoke all on function public.ultimo_acesso(uuid) from public, anon, authenticated;
grant execute on function public.ultimo_acesso(uuid) to service_role;

create or replace function public.admin_acessos(p_ids uuid[])
returns table (id uuid, ultimo timestamptz, visitas bigint, dias bigint)
language sql stable security definer set search_path = '' as $$
  select i.id, public.ultimo_acesso(i.id), count(v.id), count(distinct (v.inicio at time zone 'America/Sao_Paulo')::date)
    from unnest(p_ids) as i(id)
    left join public.visitas_usuario v on v.user_id = i.id and v.inicio > now() - interval '30 days'
   group by i.id;
$$;
revoke all on function public.admin_acessos(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_acessos(uuid[]) to service_role;

-- Pessoas diferentes que usaram o site hoje (horário de Brasília), em 7 e em 30 dias.
create or replace function public.admin_acessos_resumo()
returns table (hoje bigint, sete bigint, trinta bigint)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where a.u >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'),
         count(*) filter (where a.u > now() - interval '7 days'),
         count(*) filter (where a.u > now() - interval '30 days')
    from (select public.ultimo_acesso(p.id) u from public.profiles p) a;
$$;
revoke all on function public.admin_acessos_resumo() from public, anon, authenticated;
grant execute on function public.admin_acessos_resumo() to service_role;

-- Admin > Acessos: todos os usuários juntos. O período são os últimos N dias do calendário de Brasília, contando hoje.
create or replace function public.inicio_do_periodo(p_dias integer)
returns timestamptz language sql stable set search_path = '' as $$
  select (date_trunc('day', now() at time zone 'America/Sao_Paulo') - make_interval(days => least(greatest(p_dias, 1), 180) - 1)) at time zone 'America/Sao_Paulo';
$$;
revoke all on function public.inicio_do_periodo(integer) from public, anon, authenticated;
grant execute on function public.inicio_do_periodo(integer) to service_role;

create or replace function public.admin_acessos_painel(p_dias integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with v as materialized (
    select user_id, aparelho, inicio at time zone 'America/Sao_Paulo' as quando
      from public.visitas_usuario where inicio >= public.inicio_do_periodo(p_dias)),
  dias as (
    select d::date as dia from generate_series(public.inicio_do_periodo(p_dias) at time zone 'America/Sao_Paulo',
                                               now() at time zone 'America/Sao_Paulo', interval '1 day') d)
  select jsonb_build_object(
    'visitas', (select count(*) from v),
    'pessoas', (select count(distinct user_id) from v),
    'celular', (select count(*) from v where aparelho = 'celular'),
    'por_dia', (select jsonb_agg(jsonb_build_object('dia', x.dia, 'visitas', x.n, 'pessoas', x.p) order by x.dia)
                  from (select dias.dia, count(v.user_id) n, count(distinct v.user_id) p
                          from dias left join v on v.quando::date = dias.dia group by dias.dia) x),
    'por_hora', (select jsonb_agg(x.n order by x.h)
                   from (select h, count(v.user_id) n from generate_series(0, 23) h
                           left join v on extract(hour from v.quando) = h group by h) x));
$$;
revoke all on function public.admin_acessos_painel(integer) from public, anon, authenticated;
grant execute on function public.admin_acessos_painel(integer) to service_role;

create or replace function public.admin_acessos_pessoas(p_dias integer, p_busca text, p_limite integer, p_inicio integer)
returns table (id uuid, nome text, email text, ultimo timestamptz, visitas bigint, dias bigint, celular bigint, total bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, s.email, max(v.fim), count(*), count(distinct (v.inicio at time zone 'America/Sao_Paulo')::date),
         count(*) filter (where v.aparelho = 'celular'), count(*) over ()
    from public.visitas_usuario v
    join public.profiles p on p.id = v.user_id
    left join public.user_secrets s on s.id = p.id
   where v.inicio >= public.inicio_do_periodo(p_dias)
     and (coalesce(btrim(p_busca), '') = ''
          or position(public.sem_acentos(p_busca) in public.sem_acentos(p.name)) > 0
          or position(public.sem_acentos(p_busca) in public.sem_acentos(s.email)) > 0)
   group by p.id, p.name, s.email
   order by count(*) desc, max(v.fim) desc, p.id
   limit least(greatest(p_limite, 1), 100) offset greatest(p_inicio, 0);
$$;
revoke all on function public.admin_acessos_pessoas(integer, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_acessos_pessoas(integer, text, integer, integer) to service_role;

create or replace function public.admin_acessos_visitas(p_dias integer, p_busca text, p_limite integer, p_inicio integer)
returns table (id bigint, user_id uuid, nome text, email text, inicio timestamptz, aparelho text, total bigint)
language sql stable security definer set search_path = '' as $$
  select v.id, p.id, p.name, s.email, v.inicio, v.aparelho, count(*) over ()
    from public.visitas_usuario v
    join public.profiles p on p.id = v.user_id
    left join public.user_secrets s on s.id = p.id
   where v.inicio >= public.inicio_do_periodo(p_dias)
     and (coalesce(btrim(p_busca), '') = ''
          or position(public.sem_acentos(p_busca) in public.sem_acentos(p.name)) > 0
          or position(public.sem_acentos(p_busca) in public.sem_acentos(s.email)) > 0)
   order by v.inicio desc, v.id desc
   limit least(greatest(p_limite, 1), 100) offset greatest(p_inicio, 0);
$$;
revoke all on function public.admin_acessos_visitas(integer, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_acessos_visitas(integer, text, integer, integer) to service_role;

-- Mesmo filtro de 20261231160000, agora também por acesso. Os que acessaram vêm do mais recente para o mais antigo.
create or replace function public.admin_filtrar_usuarios(
  p_busca text, p_status text, p_pais text, p_plano text, p_limite integer, p_inicio integer, p_acesso text)
returns table(id uuid, total bigint) language sql stable security definer set search_path to '' as $$
  select f.id, count(*) over ()
    from (
      select p.id, p.created_at, case when coalesce(p_acesso, '') <> '' then public.ultimo_acesso(p.id) end as acesso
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
              or s.plan = p_plano)) f
   where case coalesce(p_acesso, '')
           when '' then true
           when 'hoje' then f.acesso >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
           when '7d' then f.acesso > now() - interval '7 days'
           when '30d' then f.acesso > now() - interval '30 days'
           when 'parados' then f.acesso is null or f.acesso <= now() - interval '30 days'
           else false end
   order by f.acesso desc nulls last, f.created_at desc, f.id
   limit least(greatest(p_limite, 1), 500) offset greatest(p_inicio, 0);
$$;
revoke all on function public.admin_filtrar_usuarios(text, text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_filtrar_usuarios(text, text, text, text, integer, integer, text) to service_role;

-- Conta excluída continua em auth.users sem dados pessoais: o histórico de visitas dela sai junto.
do $do$
declare
  v_def text := pg_get_functiondef('public.anonimizar_conta(uuid)'::regprocedure);
  v_marca text := 'delete from auth.sessions where user_id = p_user_id;';
begin
  if position('visitas_usuario' in v_def) = 0 then
    if position(v_marca in v_def) = 0 then raise exception 'anonimizar_conta mudou: inclua a exclusao de visitas_usuario.'; end if;
    execute replace(v_def, v_marca, 'delete from public.visitas_usuario where user_id = p_user_id;' || chr(10) || '  ' || v_marca);
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('limpar-visitas-dos-usuarios', '55 3 * * *',
      $cron$delete from public.visitas_usuario where fim < now() - interval '180 days'$cron$);
  end if;
end $do$;

notify pgrst, 'reload schema';

-- Avisa o administrador por e-mail quando entra cadastro novo, anúncio para aprovar,
-- denúncia, verificação de identidade ou mensagem de contato. O banco confere a cada 10
-- minutos e só acorda o site quando há novidade; se algo continua pendente, lembra 1x por dia.
-- Depende de 20261228140000 (pg_net e segredo cron_secret). Reaplicável.
begin;

create table if not exists public.avisos_admin (
  id         boolean primary key default true check (id),
  ate        timestamptz not null,  -- tudo até aqui já foi avisado
  chamada_em timestamptz
);
alter table public.avisos_admin enable row level security;
revoke all on public.avisos_admin from anon, authenticated;
grant all on public.avisos_admin to service_role;
-- Começa atrasado de propósito: o 1º e-mail já traz o que está pendente hoje.
insert into public.avisos_admin (ate) values (now() - interval '25 hours') on conflict (id) do nothing;

create or replace function public.pendencias_admin(p_desde timestamptz)
returns jsonb language sql stable security definer set search_path to '' as $$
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
    select 'contato', concat_ws(': ', c.name, c.subject), c.created_at, true
      from public.contact_messages c where c.resolved_at is null and c.replied_at is null
  )
  select jsonb_build_object(
    'agora', now(),
    'novos', coalesce((select jsonb_agg(jsonb_build_object('tipo', n.tipo, 'titulo', left(n.titulo, 120)) order by n.quando desc)
                         from (select * from itens where quando > p_desde order by quando desc limit 30) n), '[]'::jsonb),
    'total_novos', (select count(*) from itens where quando > p_desde),
    'pendentes', coalesce((select jsonb_object_agg(t.tipo, t.n) from (select tipo, count(*) n from itens where pendente group by tipo) t), '{}'::jsonb)
  );
$$;
revoke execute on function public.pendencias_admin(timestamptz) from public, anon, authenticated;
grant execute on function public.pendencias_admin(timestamptz) to service_role;

create or replace function public.avisar_admin()
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_ate timestamptz;
  v_p   jsonb;
  v_seg text;
begin
  select ate into v_ate from public.avisos_admin for update;
  v_p := public.pendencias_admin(v_ate);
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
end $$;
revoke execute on function public.avisar_admin() from public, anon, authenticated;

do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('avisar-admin', '*/10 * * * *', 'select public.avisar_admin()');
  end if;
end $do$;

commit;

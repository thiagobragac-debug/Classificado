-- 1) Mensagens não lidas (2026-12-25): o cabeçalho não tinha como mostrar quantas
--    mensagens a pessoa ainda não viu. As que já existem entram como lidas, para
--    ninguém receber um contador de conversas antigas.
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'messages' and column_name = 'read_at') then
    alter table public.messages add column read_at timestamptz;
    update public.messages set read_at = created_at;
  end if;
end $$;
create index if not exists idx_messages_nao_lidas on public.messages (receiver_id) where read_at is null;

-- Não há UPDATE em messages para ninguém: só o destinatário marca, e só por aqui.
create or replace function public.marcar_conversa_lida(p_ad_id uuid, p_outro_id uuid)
returns integer
language sql security definer set search_path = ''
as $$
  with m as (
    update public.messages set read_at = now()
     where receiver_id = (select auth.uid())
       and sender_id = p_outro_id
       and ad_id = p_ad_id
       and read_at is null
    returning 1)
  select count(*)::integer from m;
$$;
revoke all on function public.marcar_conversa_lida(uuid, uuid) from public, anon;
grant execute on function public.marcar_conversa_lida(uuid, uuid) to authenticated;

-- 2) Filtros de Admin > Usuários resolvidos no banco (ver app/api/admin/users).
--    Só o servidor (service_role) executa: devolve ids de qualquer usuário.
create or replace function public.admin_filtrar_usuarios(
  p_busca text, p_status text, p_pais text, p_plano text, p_limite integer, p_inicio integer)
returns table(id uuid, total bigint)
language sql stable security invoker set search_path = ''
as $$
  select p.id, count(*) over ()
    from public.profiles p
    left join public.user_secrets s on s.id = p.id
   where (coalesce(p_busca, '') = ''
          or position(lower(p_busca) in lower(coalesce(p.name, ''))) > 0
          or position(lower(p_busca) in lower(coalesce(s.email, ''))) > 0)
     and (coalesce(p_pais, '') = '' or position(lower(p_pais) in lower(coalesce(p.country, ''))) > 0)
     and (coalesce(p_status, '') = ''
          or (p_status = 'blocked' and s.is_blocked is true)
          or (p_status = 'active' and s.is_blocked is not true))
     and (coalesce(p_plano, '') = ''
          or (p_plano = 'free' and coalesce(s.plan, 'free') = 'free')
          or s.plan = p_plano)
   order by p.created_at desc, p.id
   limit least(greatest(p_limite, 1), 500) offset greatest(p_inicio, 0);
$$;
revoke all on function public.admin_filtrar_usuarios(text, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_filtrar_usuarios(text, text, text, text, integer, integer) to service_role;

notify pgrst, 'reload schema';

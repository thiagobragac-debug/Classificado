-- Confirmação de entrega no chat. "Entregue" = o destinatário abriu o site já conectado depois do envio.
-- A leitura já existia (read_at); aqui só ganha a entrega junto. Sem ela o site funciona, só não mostra "Entregue".
alter table public.messages add column if not exists delivered_at timestamptz;

-- Só as lidas de verdade: as anteriores a 25/12/2026 receberam read_at = created_at em massa (20261225120000).
update public.messages set delivered_at = read_at where delivered_at is null and read_at > created_at;

create index if not exists idx_messages_nao_entregues on public.messages (receiver_id) where delivered_at is null;

-- Ninguém tem UPDATE em messages: só o destinatário marca as que recebeu, e só por aqui.
create or replace function public.marcar_mensagens_entregues()
returns integer
language sql security definer set search_path = ''
as $$
  with m as (
    update public.messages set delivered_at = now()
     where receiver_id = (select auth.uid())
       and delivered_at is null
    returning 1)
  select count(*)::integer from m;
$$;
revoke all on function public.marcar_mensagens_entregues() from public, anon;
grant execute on function public.marcar_mensagens_entregues() to authenticated;

create or replace function public.marcar_conversa_lida(p_ad_id uuid, p_outro_id uuid)
returns integer
language sql security definer set search_path = ''
as $$
  with m as (
    update public.messages set read_at = now(), delivered_at = coalesce(delivered_at, now())
     where receiver_id = (select auth.uid())
       and sender_id = p_outro_id
       and ad_id = p_ad_id
       and read_at is null
    returning 1)
  select count(*)::integer from m;
$$;
revoke all on function public.marcar_conversa_lida(uuid, uuid) from public, anon;
grant execute on function public.marcar_conversa_lida(uuid, uuid) to authenticated;

-- Quem envia não pode mandar a mensagem já "entregue" (mesma função de 20261226135000, com uma linha a mais).
create or replace function public.fixar_campos_do_servidor()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;
  new.created_at := now();
  if tg_table_name = 'messages' then
    new.status  := 'sent';
    new.read_at := null;
    new.delivered_at := null;
  elsif tg_table_name = 'reports' then
    new.status      := 'pending';
    new.severity    := 'low';
    new.resolved_at := null;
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
       or not coalesce(starts_with(new.selfie, new.user_id::text || '/'), false) then
      raise exception 'verificacao: envie os documentos pelo site.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.fixar_campos_do_servidor() from public, anon, authenticated;

notify pgrst, 'reload schema';

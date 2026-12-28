-- 1. Denúncia: gravidade pelo motivo e uma por pessoa e anúncio enquanto estiver em análise.
-- 2. Visitante deixa de ler servidor, usuário e remetente de e-mail em platform_settings.
-- 3. Aviso de pagamento de outro sistema (conta dividida) sai do alarme de falhas.
-- Reaplicável; create or replace mantém as permissões das funções.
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
       or not coalesce(starts_with(new.selfie, new.user_id::text || '/'), false) then
      raise exception 'verificacao: envie os documentos pelo site.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;

drop policy if exists "Configurações públicas são visíveis a qualquer um" on public.platform_settings;
create policy "Configurações públicas são visíveis a qualquer um" on public.platform_settings
  for select to public
  using (not public.is_secret_setting_key(key) and (public.is_admin() or key !~ '^(smtp_|s3_|email_)'));

CREATE OR REPLACE FUNCTION public.get_system_health_metrics()
 RETURNS TABLE(pg_connections_active integer, pg_connections_max integer, db_size_bytes bigint, webhook_failures_24h integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    (SELECT count(*)::INTEGER FROM pg_stat_activity),
    (SELECT setting::INTEGER FROM pg_settings WHERE name = 'max_connections'),
    pg_database_size(current_database()),
    (SELECT count(*)::INTEGER FROM public.webhook_failures WHERE created_at > now() - interval '24 hours' and reason <> 'sem_vinculo');
END;
$function$;

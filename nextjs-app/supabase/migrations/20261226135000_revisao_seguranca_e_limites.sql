-- Revisao de 26/12/2026 -- falhas de seguranca encontradas no teste refeito do zero.
-- Pode ser aplicada antes ou depois do deploy do codigo.

-- 1) ads: criar como 'paused' e depois ativar pulava a moderacao. O dono tambem
--    escolhia data de criacao, validade, visualizacoes e endereco (slug).
create or replace function public.guard_ad_insert()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.role() = 'service_role' or public.is_admin() or auth.uid() is null then
    return new;
  end if;

  if new.status is null or new.status not in ('pending'::public.ad_status, 'draft'::public.ad_status) then
    raise exception 'ads: um anuncio novo so pode ser rascunho ou ir para a moderacao.'
      using errcode = '42501';
  end if;

  new.created_at  := now();
  new.updated_at  := now();
  new.expires_at  := null;
  new.views_count := 0;
  new.slug        := null; -- gerado por ads_set_slug, que roda depois
  return new;
end;
$function$;
revoke all on function public.guard_ad_insert() from public, anon, authenticated;

-- Gatilhos BEFORE rodam em ordem alfabetica: 'aa_' garante que vem antes de ads_set_slug.
drop trigger if exists aa_guard_ad_insert on public.ads;
create trigger aa_guard_ad_insert before insert on public.ads
  for each row execute function public.guard_ad_insert();

-- 2) mensagens e denuncias: a data vinha de quem envia, e o limite por hora
--    conta por essa data. Data antiga = envio sem limite.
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

drop trigger if exists aa_fixar_campos_do_servidor on public.messages;
create trigger aa_fixar_campos_do_servidor before insert on public.messages
  for each row execute function public.fixar_campos_do_servidor();
drop trigger if exists aa_fixar_campos_do_servidor on public.reports;
create trigger aa_fixar_campos_do_servidor before insert on public.reports
  for each row execute function public.fixar_campos_do_servidor();
drop trigger if exists aa_fixar_campos_do_servidor on public.verification_requests;
create trigger aa_fixar_campos_do_servidor before insert on public.verification_requests
  for each row execute function public.fixar_campos_do_servidor();

-- 3) leilao antigo (tabela auctions): lance e vencedor nao podem nascer prontos.
create or replace function public.guard_auctions_insert()
returns trigger language plpgsql set search_path to ''
as $function$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') or public.is_admin() then
    return new;
  end if;
  if new.current_bid is not null or new.winner_id is not null then
    raise exception 'auctions: current_bid e winner_id so mudam pelo sistema de lances.'
      using errcode = '42501';
  end if;
  new.status := 'scheduled';
  new.created_at := now();
  return new;
end;
$function$;
drop trigger if exists guard_auctions_insert on public.auctions;
create trigger guard_auctions_insert before insert on public.auctions
  for each row execute function public.guard_auctions_insert();

-- 4) usuario bloqueado continuava gravando pela API ate a sessao expirar.
create or replace function public.usuario_bloqueado()
returns boolean language sql stable security definer set search_path to ''
as $function$
  select exists (select 1 from public.user_secrets us where us.id = auth.uid() and us.is_blocked = true);
$function$;
revoke all on function public.usuario_bloqueado() from public;
grant execute on function public.usuario_bloqueado() to anon, authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['ads','messages','reports','seller_reviews','auctions','verification_requests','auction_bids','auction_lot_bids'] loop
    execute format('drop policy if exists "Bloqueado nao insere" on public.%I', t);
    execute format('create policy "Bloqueado nao insere" on public.%I as restrictive for insert with check (not (select public.usuario_bloqueado()))', t);
  end loop;
  foreach t in array array['ads','seller_reviews','auctions'] loop
    execute format('drop policy if exists "Bloqueado nao altera" on public.%I', t);
    execute format('create policy "Bloqueado nao altera" on public.%I as restrictive for update using (not (select public.usuario_bloqueado()))', t);
  end loop;
end $$;

-- Lances entram por funcao SECURITY DEFINER (nao passam pelas policies): o
-- gatilho cobre esse caminho.
create or replace function public.recusar_lance_de_bloqueado()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if public.usuario_bloqueado() then
    raise exception 'Conta bloqueada.' using errcode = '42501';
  end if;
  return new;
end;
$function$;
revoke all on function public.recusar_lance_de_bloqueado() from public, anon, authenticated;
drop trigger if exists recusar_lance_de_bloqueado on public.auction_bids;
create trigger recusar_lance_de_bloqueado before insert on public.auction_bids
  for each row execute function public.recusar_lance_de_bloqueado();
drop trigger if exists recusar_lance_de_bloqueado on public.auction_lot_bids;
create trigger recusar_lance_de_bloqueado before insert on public.auction_lot_bids
  for each row execute function public.recusar_lance_de_bloqueado();

-- 5) visualizacoes: a versao com hash so pelo servidor do site; a de um
--    parametro (app Android) passa a contar uma vez por conexao a cada 30 min.
revoke execute on function public.increment_ad_view_safe(uuid, text) from public, anon, authenticated;
grant execute on function public.increment_ad_view_safe(uuid, text) to service_role;
revoke execute on function public.increment_ad_views(uuid) from public, anon, authenticated;

create or replace function public.increment_ad_view_safe(p_ad_id uuid)
returns void language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_origem text := coalesce(
    nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip',
    auth.uid()::text,
    'sem-origem');
begin
  if public.increment_ad_view_safe(p_ad_id, left(md5(v_origem || p_ad_id::text), 16)) then
    insert into ad_views_daily (ad_id, view_date, views_count)
    values (p_ad_id, current_date, 1)
    on conflict (ad_id, view_date)
    do update set views_count = ad_views_daily.views_count + 1;
  end if;
end;
$function$;

-- 6) dados de assinatura nao sao publicos (nenhuma tela le estas colunas pelo
--    navegador: painel e admin usam o servidor).
revoke select (plan_id, subscription_status, plan_expires_at) on public.profiles from anon, authenticated;

-- 7) Storage: teto de envios por hora direto do navegador/app. A rota do site
--    grava 2 arquivos por foto (principal e miniatura).
create or replace function public.envio_dentro_do_limite(p_bucket text)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select count(*) < case p_bucket when 'ad-images' then 200 else 20 end
    from storage.objects o
   where o.bucket_id = p_bucket
     and o.owner = auth.uid()
     and o.created_at > now() - interval '1 hour';
$function$;
revoke all on function public.envio_dentro_do_limite(text) from public;
grant execute on function public.envio_dentro_do_limite(text) to anon, authenticated, service_role;

drop policy if exists "Limite de envios por hora" on storage.objects;
create policy "Limite de envios por hora" on storage.objects
  as restrictive for insert to authenticated
  with check (public.is_admin() or (public.envio_dentro_do_limite(bucket_id) and not public.usuario_bloqueado()));

-- 8) Apagar fotos pelo usuario nunca funcionava: o Storage exige tambem a
--    permissao de leitura do proprio arquivo.
drop policy if exists "Usuario le os proprios arquivos" on storage.objects;
create policy "Usuario le os proprios arquivos" on storage.objects
  for select to authenticated
  using (bucket_id in ('ad-images', 'ad-videos', 'avatars', 'profile-banners') and owner = (select auth.uid()));

--    ...e, podendo ler, poderia TROCAR a foto de um anuncio ja aprovado.
--    Nenhuma tela substitui arquivo (todo envio usa nome novo).
drop policy if exists "Midia de anuncio nao e substituida" on storage.objects;
create policy "Midia de anuncio nao e substituida" on storage.objects
  as restrictive for update to authenticated
  using (bucket_id not in ('ad-images', 'ad-videos') or public.is_admin());

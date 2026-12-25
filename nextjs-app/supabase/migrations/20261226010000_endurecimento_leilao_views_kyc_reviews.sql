-- Revisao de seguranca de 2026-12-25/26, segunda leva. Cada bloco foi
-- conferido contra o catalogo real de producao (somente leitura) antes de
-- ser escrito, e os gatilhos foram exercitados num Postgres em memoria
-- (scripts/validacao/gatilhos-seguranca-pglite.mjs). Storage e policies nao
-- foram testados em banco de verdade.
--
-- Convencao dos gatilhos novos: SECURITY INVOKER + current_user, o mesmo
-- padrao de guard_user_secrets_privileged_columns. Uma gravacao direta pelo
-- REST roda como 'authenticated'/'anon'; rotas de servidor (service_role),
-- rotinas agendadas e funcoes SECURITY DEFINER (place_bid_atomic,
-- increment_ad_view_safe) rodam como o dono da funcao e passam direto.

-- ── 1. ads.views_count: so o contador do servidor altera ───────────────────
-- O dono conseguia PATCH ads {views_count: 999999} no proprio anuncio (o
-- guard_ad_moderation ignora a coluna de proposito, senao a contagem normal
-- exigiria moderacao). Valor antigo mantido em silencio.
create or replace function public.guard_ads_views_count()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;
  new.views_count := old.views_count;
  return new;
end;
$$;

revoke execute on function public.guard_ads_views_count() from public, anon, authenticated;

drop trigger if exists guard_ads_views_count on public.ads;
create trigger guard_ads_views_count
  before update of views_count on public.ads
  for each row execute function public.guard_ads_views_count();

-- ── 2. auctions (leilao legado): vendedor nao manipula leilao com lances ───
-- As policies liberam INSERT/UPDATE/DELETE ao dono do anuncio sem nenhuma
-- restricao de coluna: dava para alterar current_bid e winner_id, encurtar ou
-- esticar end_at com lances em andamento, ou apagar o leilao. Nenhuma tela do
-- site grava nessa tabela (so leitura e a RPC place_bid_atomic).
create or replace function public.guard_auctions_owner_write()
returns trigger
language plpgsql
set search_path to ''
as $$
declare
  v_tem_lance boolean;
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') or public.is_admin() then
    return coalesce(new, old);
  end if;

  select exists (select 1 from public.auction_bids b where b.auction_id = old.id) into v_tem_lance;

  if tg_op = 'DELETE' then
    if v_tem_lance then
      raise exception 'auctions: um leilao com lances nao pode ser apagado pelo vendedor.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  if new.current_bid is distinct from old.current_bid
  or new.winner_id   is distinct from old.winner_id then
    raise exception 'auctions: current_bid e winner_id so mudam pelo sistema de lances.'
      using errcode = '42501';
  end if;

  if v_tem_lance and (to_jsonb(new) is distinct from to_jsonb(old)) then
    raise exception 'auctions: um leilao com lances nao pode ser alterado pelo vendedor.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_auctions_owner_write() from public, anon, authenticated;

drop trigger if exists guard_auctions_owner_write on public.auctions;
create trigger guard_auctions_owner_write
  before update or delete on public.auctions
  for each row execute function public.guard_auctions_owner_write();

-- ── 3. user_secrets: documento travado depois do KYC aprovado ──────────────
-- Usuario aprovado trocava document_number/document_type e os caminhos dos
-- documentos mantendo o selo de verificado.
create or replace function public.usuario_kyc_aprovado(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (select 1 from public.profiles p where p.id = p_id and p.kyc_status = 'approved');
$$;

revoke execute on function public.usuario_kyc_aprovado(uuid) from public, anon;
grant execute on function public.usuario_kyc_aprovado(uuid) to authenticated, service_role;

create or replace function public.guard_user_secrets_kyc_lock()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') or public.is_admin() then
    return new;
  end if;

  if (new.document_number is distinct from old.document_number
   or new.document_type   is distinct from old.document_type
   or new.kyc_doc_url     is distinct from old.kyc_doc_url
   or new.kyc_selfie_url  is distinct from old.kyc_selfie_url)
  and public.usuario_kyc_aprovado(old.id) then
    raise exception 'user_secrets: documento nao pode ser alterado depois da verificacao aprovada.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_user_secrets_kyc_lock() from public, anon, authenticated;

drop trigger if exists guard_user_secrets_kyc_lock on public.user_secrets;
create trigger guard_user_secrets_kyc_lock
  before update of document_number, document_type, kyc_doc_url, kyc_selfie_url on public.user_secrets
  for each row execute function public.guard_user_secrets_kyc_lock();

-- ── 4. seller_reviews: avaliar exige e-mail confirmado ─────────────────────
-- Qualquer conta recem-criada, sem confirmar e-mail, avaliava qualquer
-- vendedor (so havia unicidade por par). Mesma exigencia ja aplicada a
-- anuncios e lances.
alter policy "Apenas usuários autenticados podem criar reviews" on public.seller_reviews
  with check (((select auth.uid()) = reviewer_id) and public.is_email_confirmed());

-- ── 5. get_localized_recent_ads (4 argumentos, SECURITY DEFINER) ───────────
-- Ignorava o filtro de vendedor bloqueado que a RLS de ads aplica e aceitava
-- qualquer p_limit. O site usa a versao de 5 argumentos (INVOKER); esta fica
-- por compatibilidade, agora com o mesmo filtro e teto de 50 linhas.
create or replace function public.get_localized_recent_ads(p_city text, p_state text, p_country text, p_limit integer)
 returns table(id uuid, title_pt text, price numeric, currency text, price_unit_pt text, location_text text, city text, state text, country text, images text[], featured boolean, negotiable boolean, category_id text, created_at timestamp with time zone, tags_pt text[], cat_name_pt text, cat_name_es text)
 language sql
 stable security definer
 set search_path to 'public', 'extensions'
as $function$
  select
    a.id, a.title_pt, a.price, a.currency,
    a.price_unit_pt, a.location_text, a.city, a.state, a.country,
    a.images, a.featured, a.negotiable,
    a.category_id, a.created_at, a.tags_pt,
    c.name_pt, c.name_es
  from ads a
  left join categories c on c.id = a.category_id
  where a.status = 'active'
    and not exists (select 1 from user_secrets us where us.id = a.user_id and us.is_blocked = true)
  order by
    case
      when p_city is not null and extensions.unaccent(lower(a.city)) = extensions.unaccent(lower(p_city)) then 3
      when p_state is not null and extensions.unaccent(lower(a.state)) = extensions.unaccent(lower(p_state)) then 2
      when p_country is not null and extensions.unaccent(lower(a.country)) = extensions.unaccent(lower(p_country)) then 1
      else 0
    end desc,
    a.created_at desc
  limit least(greatest(coalesce(p_limit, 12), 0), 50);
$function$;

-- ── 6. Sobras do fluxo antigo de pagamento/verificacao ─────────────────────
-- activate_subscription nao e chamada por nenhum codigo e estava executavel
-- por anon/authenticated. As tabelas transactions e user_verifications nao
-- sao gravadas por nenhuma tela do site nem do app (conferido no codigo);
-- as policies de INSERT pelo usuario saem. Leitura continua como estava.
revoke execute on function public.activate_subscription(uuid, text) from public, anon, authenticated;
drop policy if exists "Users can insert pending transactions" on public.transactions;
drop policy if exists "Usuários podem inserir verificações" on public.user_verifications;

-- ── 7. Storage: UPDATE do proprio objeto nao muda de bucket nem de pasta ───
-- A policy so exigia owner = auth.uid(), sem bucket nem pasta no WITH CHECK:
-- um "move" podia levar o proprio arquivo para site-assets ou para a pasta de
-- outro usuario. Todos os uploads do site gravam numa pasta com o proprio
-- uid (ad-videos: <pasta>/<uid>/...; os demais: <uid>/...).
alter policy "Usuário atualiza próprias imagens" on storage.objects
  with check (
    public.is_admin()
    or (
      owner = auth.uid()
      and bucket_id in ('ad-images', 'ad-videos', 'avatars', 'profile-banners', 'kyc-docs')
      and (auth.uid())::text = any (storage.foldername(name))
    )
  );

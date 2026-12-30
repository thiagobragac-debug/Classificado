-- Correções da rodada 8. Aplicar ANTES de publicar o site: o painel já pede a coluna nova.
-- Depois de publicar, aplicar também 20261231120000.
begin;

-- ─── 1. Pausa feita pela equipe só a equipe desfaz ───
-- "Pausar" do admin gravava o mesmo 'paused' do vendedor, que reativava com um clique.
alter table public.ads add column if not exists pausado_pela_equipe boolean not null default false;

create or replace function public.guard_ad_pausa_da_equipe()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_equipe boolean := public.is_admin() or auth.role() = 'service_role';
begin
  if tg_op = 'INSERT' then
    new.pausado_pela_equipe := false;
    return new;
  end if;
  new.pausado_pela_equipe := old.pausado_pela_equipe;

  -- Admin pausando o próprio anúncio age como vendedor. A pausa automática por limite do
  -- plano roda sem is_admin() e também não marca.
  if new.status = 'paused'::public.ad_status and old.status is distinct from 'paused'::public.ad_status
     and public.is_admin() and auth.uid() is distinct from new.user_id then
    new.pausado_pela_equipe := true;
  end if;

  if new.status = 'active'::public.ad_status and old.status is distinct from 'active'::public.ad_status then
    if old.pausado_pela_equipe and auth.uid() is not null and not v_equipe then
      raise exception 'ads: anuncio pausado pela equipe. Edite e envie para nova analise.' using errcode = '42501';
    end if;
    new.pausado_pela_equipe := false;
  end if;
  return new;
end $$;
revoke all on function public.guard_ad_pausa_da_equipe() from public, anon, authenticated;

-- O nome vem depois de guard_ad_moderation: ela compara a linha inteira e precisa ver a
-- coluna como o vendedor mandou, para recusar quem tentar mudá-la.
drop trigger if exists guard_ad_pausa_da_equipe on public.ads;
create trigger guard_ad_pausa_da_equipe before insert or update on public.ads
  for each row execute function public.guard_ad_pausa_da_equipe();

-- ─── 2. Avaliação: só nota e comentário mudam ───
-- O autor podia trocar seller_id e levar a avaliação para um vendedor com quem nunca falou.
revoke insert, update, delete, references on public.seller_reviews from anon;
revoke insert, update, references on public.seller_reviews from authenticated;
grant insert (seller_id, reviewer_id, rating, comment) on public.seller_reviews to authenticated;
grant update (rating, comment) on public.seller_reviews to authenticated;

-- ─── 3. Limite de tamanho no que a pessoa escreve ───
-- Sem NOT VALID de propósito: se já houver texto maior, a migration para e nada muda.
alter table public.seller_reviews drop constraint if exists seller_reviews_comment_tamanho;
alter table public.seller_reviews add constraint seller_reviews_comment_tamanho check (char_length(comment) <= 1000);
alter table public.reports drop constraint if exists reports_reason_tamanho;
alter table public.reports add constraint reports_reason_tamanho check (char_length(reason) <= 1000);
alter table public.user_secrets drop constraint if exists user_secrets_textos_tamanho;
alter table public.user_secrets add constraint user_secrets_textos_tamanho check (
  coalesce(char_length(phone_whatsapp), 0) <= 60 and coalesce(char_length(document_number), 0) <= 60
  and coalesce(char_length(document_type), 0) <= 60 and coalesce(char_length(account_type), 0) <= 60
  and coalesce(char_length(zip_code), 0) <= 60 and coalesce(char_length(number), 0) <= 60
  and coalesce(char_length(street), 0) <= 200 and coalesce(char_length(complement), 0) <= 200
  and coalesce(char_length(neighborhood), 0) <= 200
  and coalesce(char_length(kyc_doc_url), 0) <= 500 and coalesce(char_length(kyc_selfie_url), 0) <= 500);

-- ─── 4. Situação da verificação: cada um lê só a própria ───
create or replace function public.meu_kyc_status()
returns text language sql stable security definer set search_path to '' as $$
  select kyc_status from public.profiles where id = (select auth.uid());
$$;
revoke all on function public.meu_kyc_status() from public, anon;
grant execute on function public.meu_kyc_status() to authenticated;

-- ─── 5. Exclusão de conta: confere tudo antes de cancelar a cobrança ───
create or replace function public.impedimento_exclusao(p_user_id uuid)
returns text language sql stable security definer set search_path to '' as $$
  select case
    when exists (select 1 from public.subscriptions where user_id = p_user_id and status = 'pending'
                  and gateway_subscription_id is null and created_at > now() - interval '15 minutes') then 'compra_em_andamento'
    when exists (select 1 from public.auction_lot_bids b
                   join public.auction_lots l on l.id = b.lot_id and l.current_bid = b.amount
                   join public.auction_events e on e.id = l.auction_id
                  where b.user_id = p_user_id and e.status = 'live') then 'maior_lance_em_leilao_ao_vivo'
    -- A leiloeira recebe o contato do vencedor: 7 dias depois do aviso, ou 30 do fim se não houve aviso.
    when exists (select 1 from public.auction_lot_bids b
                   join public.auction_lots l on l.id = b.lot_id and l.current_bid = b.amount
                   join public.auction_events e on e.id = l.auction_id
                  where b.user_id = p_user_id and e.status = 'closed'
                    and case when b.winner_notified_at is null then coalesce(e.ends_at, e.date + interval '48 hours') > now() - interval '30 days'
                             else b.winner_notified_at > now() - interval '7 days' end) then 'venceu_leilao_recente'
  end;
$$;
revoke all on function public.impedimento_exclusao(uuid) from public, anon, authenticated;
grant execute on function public.impedimento_exclusao(uuid) to service_role;

create or replace function public.anonimizar_conta(p_user_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_email text;
  v_motivo text;
begin
  if exists (select 1 from public.user_secrets where id = p_user_id and is_admin) then
    raise exception 'conta_de_administrador' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then raise exception 'conta_nao_encontrada' using errcode = 'P0001'; end if;
  v_motivo := public.impedimento_exclusao(p_user_id);
  if v_motivo is null and exists (select 1 from public.subscriptions where user_id = p_user_id
       and (status in ('active', 'past_due') or (status = 'pending' and gateway_subscription_id is not null))) then
    v_motivo := 'assinatura_em_curso';
  end if;
  if v_motivo is not null then raise exception '%', v_motivo using errcode = 'P0001'; end if;
  -- Compra abandonada antes de chegar ao meio de pagamento.
  update public.subscriptions set status = 'expired' where user_id = p_user_id and status = 'pending' and gateway_subscription_id is null;

  select email into v_email from auth.users where id = p_user_id;

  update public.transactions set ad_id = null where ad_id in (select id from public.ads where user_id = p_user_id);
  delete from public.ads where user_id = p_user_id;
  delete from public.ads_archive where user_id = p_user_id;
  delete from public.favorites where user_id = p_user_id;
  delete from public.seller_reviews where reviewer_id = p_user_id or seller_id = p_user_id;
  delete from public.contatos_vendedor where user_id = p_user_id or seller_id = p_user_id;
  delete from public.verification_requests where user_id = p_user_id;
  delete from public.user_verifications where user_id = p_user_id;
  delete from public.profile_secrets where id = p_user_id;
  update public.messages set content = '[mensagem removida: conta excluída]' where sender_id = p_user_id;
  if coalesce(v_email, '') <> '' then
    update public.contact_messages set name = 'Conta excluída', email = 'removido', phone = null, message = '[removida]', admin_reply = null
     where lower(email) = lower(v_email);
  end if;

  update public.user_secrets set
    email = null, document_number = null, document_type = null, zip_code = null, street = null, number = null,
    complement = null, neighborhood = null, kyc_doc_url = null, kyc_selfie_url = null, account_type = null,
    phone_whatsapp = null, plan = 'free', plan_id = null, is_blocked = true
   where id = p_user_id;
  update public.profiles set
    name = 'Conta excluída', display_name = null, avatar_url = null, banner_url = null, bio = null, state = null,
    city = null, verified = false, email_verified = false, phone_verified = false, whatsapp_verified = false,
    kyc_status = 'none', subscription_status = 'cancelled', plan_expires_at = null, is_blocked = true,
    slug = 'conta-excluida-' || p_user_id::text
   where id = p_user_id;

  delete from auth.sessions where user_id = p_user_id;
  delete from auth.mfa_factors where user_id = p_user_id;
  delete from auth.identities where user_id = p_user_id;
  update auth.users set
    email = 'excluida-' || p_user_id::text || '@conta.invalid', phone = null, encrypted_password = '',
    raw_user_meta_data = '{}'::jsonb, banned_until = now() + interval '100 years'
   where id = p_user_id;
end $$;

-- ─── 6. O perfil não revela se um CPF tem conta verificada ───
-- Gravar o CPF de outra pessoa no perfil dava erro só quando ele já era verificado. A recusa
-- continua onde importa: na hora de aprovar a identidade (gatilho em profiles).
drop trigger if exists recusar_documento_verificado on public.user_secrets;

-- ─── 7. Fotos e vídeos de anúncio não mudam depois de aprovados ───
-- As fotos passam a ser gravadas pelo servidor, sem dono: a pessoa continua vendo e apagando as suas.
drop policy if exists "Usuario le as proprias fotos de anuncio" on storage.objects;
create policy "Usuario le as proprias fotos de anuncio" on storage.objects for select to authenticated
  using (bucket_id = 'ad-images' and (select auth.uid())::text = (storage.foldername(name))[1]);

-- Apagar o vídeo aprovado e enviar outro com o mesmo nome trocava o que está no ar.
create or replace function public.video_em_uso(p_nome text)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.ads where video_url is not null and right(video_url, length(p_nome) + 11) = '/ad-videos/' || p_nome);
$$;
revoke all on function public.video_em_uso(text) from public, anon;
grant execute on function public.video_em_uso(text) to authenticated, service_role;
drop policy if exists "Video em uso nao e reenviado" on storage.objects;
create policy "Video em uso nao e reenviado" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'ad-videos' or not public.video_em_uso(name));
-- O endereço tem de ser o do arquivo, sem parâmetros nem letras codificadas, para a regra valer.
alter table public.ads drop constraint if exists ads_video_endereco;
alter table public.ads add constraint ads_video_endereco
  check (coalesce(video_url, '') = '' or video_url ~ '/ad-videos/[A-Za-z0-9_-]+/[0-9a-f-]{36}/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$');

-- ─── 8. Busca por distância sem corte ───
-- A função antiga devolvia só os 300 ids mais próximos: numa região cheia, a contagem parava em 300
-- e os filtros procuravam só dentro deles. Esta devolve os anúncios (com as regras de acesso de quem
-- pede), e o site filtra, conta e pagina por cima. A antiga fica até a versão anterior sair do ar.
create or replace function public.ads_no_raio(p_lat double precision, p_lng double precision, p_raio_km double precision)
returns setof public.ads language sql stable set search_path to 'public', 'extensions' as $$
  select a.* from public.ads a
   where a.status = 'active' and a.lat is not null and a.lng is not null
     and p_raio_km > 0 and p_raio_km <= 5000
     and extensions.earth_box(extensions.ll_to_earth(p_lat, p_lng), p_raio_km * 1000) @> extensions.ll_to_earth(a.lat, a.lng)
     and extensions.earth_distance(extensions.ll_to_earth(p_lat, p_lng), extensions.ll_to_earth(a.lat, a.lng)) <= p_raio_km * 1000;
$$;
revoke all on function public.ads_no_raio(double precision, double precision, double precision) from public;
grant execute on function public.ads_no_raio(double precision, double precision, double precision) to anon, authenticated, service_role;

-- ─── 9. Quem desiste duas vezes em 12 meses espera a equipe para assinar de novo ───
create table if not exists public.liberacoes_assinatura (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  desistencias integer not null,
  pedido_em timestamptz not null default now(),
  decisao text check (decisao in ('liberada', 'recusada')),
  decidido_em timestamptz
);
-- Só o servidor lê e grava.
alter table public.liberacoes_assinatura enable row level security;
revoke all on public.liberacoes_assinatura from public, anon, authenticated;
grant all on public.liberacoes_assinatura to service_role;

-- O resumo ao admin passa a trazer os pedidos de liberação e as desistências repetidas.
CREATE OR REPLACE FUNCTION public.pendencias_admin(p_desde timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    select 'contato', concat_ws(': ', c.name, c.subject), case when c.subject = 'Divulgar leilão' then null else c.created_at end, true
      from public.contact_messages c where c.resolved_at is null and c.replied_at is null
    union all
    select 'assinatura', coalesce(p.name, 'Sem nome'), l.pedido_em, true
      from public.liberacoes_assinatura l left join public.profiles p on p.id = l.user_id where l.decisao is null
    union all
    select 'desistencia', coalesce(p.name, 'Sem nome'), w.created_at, false
      from public.webhook_failures w left join public.profiles p on p.id::text = w.details->>'userId'
     where w.reason = 'withdraw_repeated' and w.created_at > p_desde
  )
  select jsonb_build_object(
    'agora', now(),
    'novos', coalesce((select jsonb_agg(jsonb_build_object('tipo', n.tipo, 'titulo', left(n.titulo, 120)) order by n.quando desc)
                         from (select * from itens where quando > p_desde order by quando desc limit 30) n), '[]'::jsonb),
    'total_novos', (select count(*) from itens where quando > p_desde),
    'pendentes', coalesce((select jsonb_object_agg(t.tipo, t.n) from (select tipo, count(*) n from itens where pendente group by tipo) t), '{}'::jsonb)
  );
$function$;
revoke execute on function public.pendencias_admin(timestamptz) from public, anon, authenticated;
grant execute on function public.pendencias_admin(timestamptz) to service_role;

commit;
notify pgrst, 'reload schema';

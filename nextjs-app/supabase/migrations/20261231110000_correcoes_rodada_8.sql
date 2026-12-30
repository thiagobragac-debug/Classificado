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

commit;
notify pgrst, 'reload schema';

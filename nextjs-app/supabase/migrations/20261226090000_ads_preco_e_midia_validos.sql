-- Achados do teste de usuario tecnico (2026-12-26): pelo REST direto o dono
-- gravava preco negativo e fotos hospedadas em outro site (trocaveis depois de
-- aprovadas). A tela e a API v1 ja validavam; o banco nao.

-- NaN e Infinity sao numeric validos e passariam por "price >= 0".
alter table public.ads drop constraint if exists ads_price_valido;
alter table public.ads add constraint ads_price_valido
  check (price is null or (price >= 0 and price < 1000000000000));

create or replace function public.guard_ad_media_urls()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_base text;
  v_url text;
  v_ok boolean;
begin
  if auth.uid() is null or auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  -- Endereco do proprio projeto, tirado do emissor da sessao
  -- (https://<ref>.supabase.co/auth/v1): vale igual em producao e staging.
  v_base := regexp_replace(coalesce(auth.jwt() ->> 'iss', ''), '/auth/v1/?$', '') || '/storage/v1/object/public/';
  if v_base !~ '^https://' then
    raise exception 'ads: nao foi possivel validar as midias desta sessao.' using errcode = '42501';
  end if;

  -- O que ja estava gravado continua valendo ao editar (fotos antigas).
  foreach v_url in array coalesce(new.images, '{}'::text[]) loop
    v_ok := v_url is not null and starts_with(v_url, v_base || 'ad-images/') and v_url !~ '(\.\.|[[:space:]"''<>\\])';
    if not v_ok and tg_op = 'UPDATE' then
      v_ok := coalesce(v_url = any (old.images), false);
    end if;
    if not v_ok then
      raise exception 'ads: as fotos precisam ser enviadas pelo site.' using errcode = '42501';
    end if;
  end loop;

  if coalesce(new.video_url, '') <> ''
     and (tg_op = 'INSERT' or new.video_url is distinct from old.video_url)
     and (not starts_with(new.video_url, v_base || 'ad-videos/') or new.video_url ~ '(\.\.|[[:space:]"''<>\\])') then
    raise exception 'ads: o video precisa ser enviado pelo site.' using errcode = '42501';
  end if;

  return new;
end;
$function$;
revoke all on function public.guard_ad_media_urls() from public, anon, authenticated;

drop trigger if exists guard_ad_media_urls on public.ads;
create trigger guard_ad_media_urls
  before insert or update of images, video_url on public.ads
  for each row execute function public.guard_ad_media_urls();

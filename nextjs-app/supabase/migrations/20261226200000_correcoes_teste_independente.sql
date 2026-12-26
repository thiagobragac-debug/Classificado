-- Correções do teste independente de 26/12/2026. Reaplicável. O site funciona igual
-- antes de ela entrar; só as proteções abaixo passam a valer depois.
begin;

-- 1) "Manter estes anúncios" com a lista vazia pausava todos os anúncios da conta.
create or replace function public.apply_ad_quota_grace_selection(p_keep_ad_ids uuid[])
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_max_ads integer;
  v_keep_count integer;
  v_owned_count integer;
begin
  select max_ads into v_max_ads from public.ad_quota_pending where user_id = auth.uid();
  if v_max_ads is null then
    raise exception 'Nenhuma pendência de cota de anúncios para este usuário.' using errcode = 'P0001';
  end if;

  v_keep_count := coalesce(array_length(p_keep_ad_ids, 1), 0);
  if v_keep_count = 0 and v_max_ads > 0 then
    raise exception 'Escolha pelo menos um anúncio para manter no ar.' using errcode = 'P0001';
  end if;
  if v_keep_count > v_max_ads then
    raise exception 'Você selecionou % anúncios, mas seu plano permite apenas %.', v_keep_count, v_max_ads using errcode = 'P0001';
  end if;

  select count(*) into v_owned_count from public.ads
   where id = any(p_keep_ad_ids) and user_id = auth.uid() and status = 'active'::public.ad_status;
  if v_owned_count <> v_keep_count then
    raise exception 'Um ou mais anúncios selecionados não pertencem a você ou não estão ativos.' using errcode = 'P0001';
  end if;

  update public.ads set status = 'paused'::public.ad_status, updated_at = now()
   where user_id = auth.uid() and status = 'active'::public.ad_status
     and not (id = any(coalesce(p_keep_ad_ids, '{}'::uuid[])));
  delete from public.ad_quota_pending where user_id = auth.uid();
end $$;

-- 2) Telefone de vendedor bloqueado continuava sendo entregue.
create or replace function public.get_seller_phone(p_ad_id uuid)
returns text language plpgsql security definer set search_path to 'public' as $$
declare
  v_user_id uuid := auth.uid();
  v_phone   text;
begin
  if v_user_id is null then return null; end if;
  if not public.check_rate_limit('get_seller_phone_' || v_user_id::text, 20, 60) then return null; end if;

  select us.phone_whatsapp into v_phone
    from ads ad join user_secrets us on us.id = ad.user_id
   where ad.id = p_ad_id and ad.status = 'active' and us.is_blocked is not true;
  return v_phone;
end $$;

-- 3) O país está gravado ora por nome, ora por sigla: o filtro "Brasil" não achava "BR".
create or replace function public.admin_filtrar_usuarios(p_busca text, p_status text, p_pais text, p_plano text, p_limite integer, p_inicio integer)
returns table(id uuid, total bigint) language sql stable set search_path to '' as $$
  select p.id, count(*) over ()
    from public.profiles p
    left join public.user_secrets s on s.id = p.id
   where (coalesce(p_busca, '') = ''
          or position(lower(p_busca) in lower(coalesce(p.name, ''))) > 0
          or position(lower(p_busca) in lower(coalesce(s.email, ''))) > 0)
     and (coalesce(p_pais, '') = ''
          or position(lower(p_pais) in lower(coalesce(p.country, ''))) > 0
          or upper(btrim(coalesce(p.country, ''))) = case lower(btrim(p_pais))
               when 'brasil' then 'BR' when 'argentina' then 'AR' when 'uruguai' then 'UY' when 'paraguai' then 'PY' end)
     and (coalesce(p_status, '') = ''
          or (p_status = 'blocked' and s.is_blocked is true)
          or (p_status = 'active' and s.is_blocked is not true))
     and (coalesce(p_plano, '') = ''
          or (p_plano = 'free' and coalesce(s.plan, 'free') = 'free')
          or s.plan = p_plano)
   order by p.created_at desc, p.id
   limit least(greatest(p_limite, 1), 500) offset greatest(p_inicio, 0);
$$;

-- 4) Denúncia sem login: o limite era por anúncio, dividido entre todos os visitantes,
-- então uma pessoa bastava para impedir as outras de denunciar. Passa a ser por
-- visitante (cf-connecting-ip é posto pela Cloudflare, o cliente não escolhe), com um
-- teto por anúncio. Sem esse cabeçalho, segue o limite antigo.
create or replace function public.visitante_anonimo()
returns text language plpgsql stable set search_path to '' as $$
begin
  return md5(nullif(nullif(current_setting('request.headers', true), '')::jsonb ->> 'cf-connecting-ip', ''));
exception when others then return null;
end $$;
revoke all on function public.visitante_anonimo() from public, anon, authenticated;

create or replace function public.check_report_rate_limit()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_visitante text := public.visitante_anonimo();
  v_total int;
  v_limite int := 10;
begin
  if new.reporter_id is not null then
    select count(*) into v_total from reports
     where reporter_id = new.reporter_id and created_at >= now() - interval '1 hour';
  else
    select count(*) into v_total from reports
     where ad_id = new.ad_id and reporter_id is null and created_at >= now() - interval '1 hour';
    if v_visitante is not null then
      v_limite := 100;
      if not public.check_rate_limit('report_hora_' || v_visitante, 10, 3600) then v_total := v_limite; end if;
    end if;
  end if;
  if v_total >= v_limite then
    raise exception 'Rate limit exceeded: limite de segurança de denúncias por hora atingido. Aguarde para denunciar novamente.';
  end if;
  return new;
end $$;

create or replace function public.rpc_check_report_rate_limit(p_ad_id uuid)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare
  v_user_id uuid := auth.uid();
  v_visitante text := public.visitante_anonimo();
begin
  return public.check_rate_limit(case
    when v_user_id is not null then 'report_user_' || v_user_id::text
    when v_visitante is not null then 'report_visitante_' || v_visitante
    else 'report_ad_' || p_ad_id::text end, 5, 60);
end $$;

-- 5) Só informa: quais vendedores passam do limite do plano se o admin aprovar estes
-- anúncios (a trava de cota não se aplica ao admin).
create or replace function public.admin_anuncios_acima_do_limite(p_ad_ids uuid[])
returns table(nome text, ativos bigint, aprovando bigint, maximo integer)
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query
  with alvo as (
    select a.user_id, count(*) n from public.ads a
     where a.id = any(p_ad_ids) and a.status::text <> 'active' group by a.user_id)
  select p.name::text,
         (select count(*) from public.ads x where x.user_id = alvo.user_id and x.status::text = 'active'),
         alvo.n, l.maximo
    from alvo
    left join public.profiles p on p.id = alvo.user_id
    left join public.user_secrets us on us.id = alvo.user_id
    left join public.plans pl on pl.id::text = us.plan_id::text
    cross join lateral (select coalesce(pl.max_ads,
      (select g.max_ads from public.plans g where g.is_active and g.price = 0 order by g.sort_order limit 1)) maximo) l
   where l.maximo is not null
     and (select count(*) from public.ads x where x.user_id = alvo.user_id and x.status::text = 'active') + alvo.n > l.maximo;
end $$;
revoke all on function public.admin_anuncios_acima_do_limite(uuid[]) from public, anon;
grant execute on function public.admin_anuncios_acima_do_limite(uuid[]) to authenticated, service_role;

commit;

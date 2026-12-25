-- BRECHA DE MODERACAO (achada e reproduzida em producao, 2026-12-24): um
-- vendedor publicava um anuncio SEM aprovacao pausando e reativando um
-- anuncio pendente (pending -> paused -> active). A funcao abaixo e a
-- definicao que estava em producao, com um unico bloco novo (marcado
-- "BRECHA FECHADA"). A tela (MyAdsTab) tambem passou a mostrar o botao de
-- pausar/reativar so para anuncio ativo ou pausado.

CREATE OR REPLACE FUNCTION public.guard_ad_moderation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'active'::public.ad_status then
      raise exception
        'ads: apenas moderacao pode ativar um anuncio. Envie para pending.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if old.status = 'deleted'::public.ad_status and new.status is distinct from 'deleted'::public.ad_status then
    raise exception
      'ads: um anuncio excluido nao pode ser reativado.'
      using errcode = '42501';
  end if;

  -- BRECHA FECHADA (2026-12-24): o ramo abaixo deixa o vendedor reativar um
  -- anuncio pausado sem nova moderacao. Mas 'paused' podia ser alcancado a
  -- partir de QUALQUER status (pending, draft, expired...), entao pausar e
  -- reativar um anuncio nunca aprovado o publicava sem passar pela moderacao
  -- (reproduzido em producao). So um anuncio ATIVO pode ser pausado: assim
  -- 'paused' sempre significa 'ja foi aprovado'.
  if new.status = 'paused'::public.ad_status
     and old.status is distinct from 'active'::public.ad_status
     and old.status is distinct from 'paused'::public.ad_status then
    raise exception
      'ads: so e possivel pausar um anuncio ativo.'
      using errcode = '42501';
  end if;

  if new.status = 'active'::public.ad_status and old.status = 'paused'::public.ad_status then
    if (to_jsonb(new) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
       is distinct from
       (to_jsonb(old) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
    then
      raise exception
        'ads: reativar e editar ao mesmo tempo requer nova moderacao. Salve a edicao separadamente.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.status = 'active'::public.ad_status and old.status is distinct from 'active'::public.ad_status then
    raise exception
      'ads: apenas moderacao pode ativar um anuncio. Envie para pending.'
      using errcode = '42501';
  end if;

  if old.status = 'active'::public.ad_status and new.status = 'active'::public.ad_status then
    if (to_jsonb(new) - array['updated_at','views_count','search_vector','fts','featured','expires_at'])
       is distinct from
       (to_jsonb(old) - array['updated_at','views_count','search_vector','fts','featured','expires_at'])
    then
      raise exception
        'ads: editar anuncio ativo requer nova moderacao. Envie o status para pending.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$function$
;

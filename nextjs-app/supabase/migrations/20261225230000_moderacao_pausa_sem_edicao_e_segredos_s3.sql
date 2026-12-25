-- BRECHA DE MODERACAO (achada na revisao de seguranca de 2026-12-25, lendo o
-- gatilho; nao reproduzida em producao): o dono conseguia publicar conteudo
-- sem moderacao em dois passos pelo REST direto:
--   1) PATCH ads {status:'paused', title_pt:'...', images:[...], price:...}
--      num anuncio ATIVO -- a transicao active->paused (e paused->paused) nao
--      comparava nenhuma coluna;
--   2) PATCH ads {status:'active'} -- a comparacao de paused->active passava,
--      porque OLD ja continha a edicao do passo 1.
-- Agora pausar (ou mexer num anuncio ja pausado mantendo-o pausado) exige que
-- o conteudo fique identico, igual ao que ja valia para active->active. Editar
-- continua possivel pelo caminho normal: enviar o status para 'pending'.
--
-- Mesma leva: para o proprio usuario (sessao com auth.uid(), nao admin),
-- expires_at e created_at deixam de ser alteraveis em UPDATE. expires_at
-- anulava a expiracao automatica; created_at levava o anuncio ao topo da
-- listagem. O valor antigo e mantido em silencio (sem erro) para nao quebrar
-- uma gravacao legitima que reenvie a linha inteira. Rotinas agendadas e
-- service_role nao sao afetadas (nao tem auth.uid()).
--
-- A funcao abaixo e a definicao de 20261224230000 com os dois blocos novos
-- (marcados "2026-12-25").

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

  -- 2026-12-25: o dono nao escolhe a validade nem a data de criacao.
  if auth.uid() is not null then
    new.expires_at := old.expires_at;
    new.created_at := old.created_at;
  end if;

  if old.status = 'deleted'::public.ad_status and new.status is distinct from 'deleted'::public.ad_status then
    raise exception
      'ads: um anuncio excluido nao pode ser reativado.'
      using errcode = '42501';
  end if;

  -- BRECHA FECHADA (2026-12-24): so um anuncio ATIVO pode ser pausado: assim
  -- 'paused' sempre significa 'ja foi aprovado'.
  if new.status = 'paused'::public.ad_status
     and old.status is distinct from 'active'::public.ad_status
     and old.status is distinct from 'paused'::public.ad_status then
    raise exception
      'ads: so e possivel pausar um anuncio ativo.'
      using errcode = '42501';
  end if;

  -- 2026-12-25: pausar, ou regravar um anuncio pausado, nao pode alterar o
  -- conteudo -- senao a reativacao logo abaixo publicaria a edicao sem
  -- moderacao.
  if new.status = 'paused'::public.ad_status then
    if (to_jsonb(new) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
       is distinct from
       (to_jsonb(old) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
    then
      raise exception
        'ads: editar um anuncio ao pausar (ou pausado) requer nova moderacao. Envie o status para pending.'
        using errcode = '42501';
    end if;
    return new;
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

-- SEGREDOS S3: a tela Admin > Configuracoes grava s3_access_key e
-- s3_secret_key em platform_settings, mas as duas nao estavam na lista de
-- chaves secretas -- se preenchidas, qualquer visitante as leria com a chave
-- publica (policy "Configuracoes publicas sao visiveis a qualquer um"). Hoje
-- estao vazias em producao (conferido em 2026-12-25). Mesma lista de
-- lib/secret-settings.ts (SECRET_SETTING_KEYS).
create or replace function public.is_secret_setting_key(k text)
returns boolean
language sql
immutable
set search_path to 'public'
as $$
  select k = any (array[
    'stripe_secret_key', 'stripe_webhook_secret',
    'mp_access_token', 'mp_webhook_secret',
    'pagarme_api_key', 'pagarme_webhook_secret',
    'asaas_api_key', 'asaas_webhook_token',
    'resend_api_key', 'smtp_password',
    's3_access_key', 's3_secret_key'
  ]);
$$;

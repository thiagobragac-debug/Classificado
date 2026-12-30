-- Promoção de 50%: uma vez por CPF/CNPJ, mesmo em outra conta (decisão do dono, 30/12/2026).
-- Guarda só uma impressão (HMAC) do documento de quem paga, nunca o número. O segredo nasce
-- aqui, no banco, entra na lista de chaves sensíveis e só o servidor do site o lê.
-- Aplicar ANTES de publicar o código.

alter table public.subscriptions add column if not exists payer_doc_hash text;
create index if not exists subscriptions_payer_doc_hash_idx on public.subscriptions (payer_doc_hash) where payer_doc_hash is not null;

create or replace function public.is_secret_setting_key(k text)
returns boolean language sql immutable set search_path to 'public' as $$
  select k = any (array[
    'stripe_secret_key', 'stripe_webhook_secret',
    'mp_access_token', 'mp_webhook_secret',
    'pagarme_api_key', 'pagarme_webhook_secret',
    'asaas_api_key', 'asaas_webhook_token',
    'resend_api_key', 'smtp_password',
    's3_access_key', 's3_secret_key',
    'promo_documento_secret'
  ]);
$$;

insert into public.platform_settings (key, value)
values ('promo_documento_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

do $$ begin
  if not public.is_secret_setting_key('promo_documento_secret') then
    raise exception 'promo_documento_secret ficaria visivel ao publico';
  end if;
end $$;

notify pgrst, 'reload schema';

-- Decisao do dono (2026-12-26): quem troca de plano, ou cancela e assina de
-- novo, nao perde os dias ja pagos. Eles viram dias do plano novo e a primeira
-- cobranca so acontece quando acabam. Regras em lib/gateways/credito.ts.
--
-- APLICAR ANTES de publicar o codigo: o checkout grava e le estas colunas.
alter table public.subscriptions
  -- valor cobrado no ciclo atual (price e o da PROXIMA cobranca: muda antes, com a promocao)
  add column if not exists paid_price numeric,
  -- assinatura de onde vieram os dias. Sem FK: o historico nao depende dela.
  add column if not exists credit_from uuid,
  add column if not exists credit_days integer,
  -- quanto valem, em dinheiro, os dias trazidos: serve para uma nova troca
  add column if not exists credit_value numeric,
  -- fim dos dias trazidos = data da primeira cobranca
  add column if not exists credit_until timestamptz;

-- Os dias de uma assinatura so podem ser usados uma vez, mesmo com duas compras
-- simultaneas.
create unique index if not exists subscriptions_credit_from_key
  on public.subscriptions (credit_from) where credit_from is not null;

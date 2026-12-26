-- O job data-retention-job grava em ads_archive a linha inteira de ads. Sete
-- colunas criadas depois em ads nunca foram criadas no arquivo (conferido no
-- catalogo de producao em 2026-12-25): todo INSERT falharia por coluna
-- inexistente e nenhum anuncio antigo seria arquivado. Tabela vazia hoje.
-- Ao criar coluna nova em ads, criar tambem aqui.
alter table public.ads_archive
  add column if not exists price_unit_es text,
  add column if not exists tags_es text[],
  add column if not exists subcategory_id text,
  add column if not exists purpose text,
  add column if not exists slug text,
  add column if not exists lat double precision,
  add column if not exists lng double precision;

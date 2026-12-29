-- Site da leiloeira, opcional: aparece no leilao e nos lotes e vai nos dados
-- estruturados de evento (Google). Reaplicavel.
-- Aplicar ANTES de publicar o site: as consultas ja pedem a coluna.
alter table public.auction_events add column if not exists organizer_site text;
comment on column public.auction_events.organizer_site is 'Site publico da leiloeira, com http:// ou https://.';
alter table public.auction_events drop constraint if exists auction_events_organizer_site_valido;
alter table public.auction_events add constraint auction_events_organizer_site_valido
  check (organizer_site is null or (organizer_site ~* '^https?://[^[:space:]]+$' and char_length(organizer_site) <= 200));
